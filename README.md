# YelpCamp

[![CI](https://github.com/Ethan-Barton/YelpCamp/actions/workflows/ci.yml/badge.svg)](https://github.com/Ethan-Barton/YelpCamp/actions/workflows/ci.yml)

YelpCamp is a full-stack web app for discovering, reviewing and sharing campgrounds. It's built with Node.js, Express, EJS and MongoDB, styled with Bootstrap 5, and hosted on Firebase.

**Features:** accounts with sign-up, log in and password reset · add, edit and delete campgrounds with photos · star ratings and reviews · comments · user profiles · search and pagination · responsive on mobile.

![YelpCamp landing page](docs/screenshots/landing.png)

## Screenshots

**Browse campgrounds**: search, ratings and prices at a glance.

![Campground list](docs/screenshots/campgrounds.png)

**Campground page**: photo, details, reviews and comments.

![Campground detail page](docs/screenshots/campground.png)

**On mobile**

<p align="center"><img src="docs/screenshots/mobile.png" alt="YelpCamp on a phone" width="640"></p>

## Run it locally

You need Node.js 22 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

If no `DBURL` is set, the app starts a temporary in-memory MongoDB and fills it with sample campgrounds. The first run downloads the MongoDB binary (about 500 MB). The terminal prints a `demo` login for that run. The data is reset every time the server restarts.

To use a real database or turn on optional features, copy `.env.example` to `.env.local` and fill it in. `.env.local` is never committed or deployed.

| Variable | Needed for |
| --- | --- |
| `DBURL` | Your MongoDB connection string, e.g. from [MongoDB Atlas](https://www.mongodb.com/atlas) (free tier works) |
| `SESSION_SECRET` | Signing login cookies. Any long random string |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Optional. Photo uploads. Without them, campgrounds use a pasted image URL |
| `SMTP_SERVICE` (or `SMTP_HOST` + `SMTP_PORT`), `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Optional. Password reset emails. Locally, without these, the reset link is printed in the terminal |
| `BASE_URL` | Optional. Your site's URL for links in emails, e.g. `https://your-project.web.app` |
| `ADMINCODE` | Optional. Entering this code at sign-up makes the account an admin |

## Tests

```bash
npm test
```

The tests use Node's built-in test runner and [supertest](https://github.com/ladjs/supertest). They drive the real app against a temporary in-memory MongoDB, so no setup is needed. They cover sign-up and login, adding, editing and deleting campgrounds, permission checks, reviews and ratings, comments, password reset, and image upload parsing in both local and Cloud Functions mode. GitHub Actions runs them on every push to `main` and on every pull request ([workflow](.github/workflows/ci.yml)). [Dependabot](.github/dependabot.yml) opens weekly pull requests for dependency updates, so each one is tested before it is merged.

## Deploy to Firebase

Firebase Hosting serves `public/` (CSS, images, scripts) from its CDN. Every other request goes to the Express app, which runs as a Cloud Function (2nd gen).

The database stays on MongoDB Atlas and photos stay on Cloudinary. Cloud Functions requires the Firebase **Blaze (pay-as-you-go)** plan. A portfolio site's traffic normally fits in the free monthly allowance. See [Cost safety](#cost-safety) for how this project limits spending.

1. **Set up the database.** Create a free cluster on MongoDB Atlas, or reuse your old one. Copy its connection string. Under *Network Access*, allow `0.0.0.0/0`, because Cloud Functions has no fixed IP address.
2. **Install the Firebase CLI and log in.**
   ```bash
   npm install -g firebase-tools
   firebase login
   ```
3. **Create a Firebase project** in the [Firebase console](https://console.firebase.google.com), upgrade it to Blaze, then link this folder to it:
   ```bash
   firebase use --add
   ```
4. **Store the secrets** in Google Secret Manager. Each command asks you to paste the value:
   ```bash
   firebase functions:secrets:set DBURL
   firebase functions:secrets:set SESSION_SECRET
   ```
5. **Optional settings.** To turn on Cloudinary uploads, reset emails or the admin code, create a file named `.env` in the project root with those variables. Firebase uploads it with the function. Do not put `DBURL`, `SESSION_SECRET` or `PORT` in `.env`: the first two are already secrets, and Firebase reserves `PORT`.
6. **Deploy.**
   ```bash
   npm run deploy
   ```
   The site will be live at `https://<project-id>.web.app`.

## Cost safety

The Blaze plan has no built-in spending cap, so this project limits cost in layers:

- **Instance cap.** The `app` function runs at most 3 instances (`maxInstances` in [index.js](index.js)) and none when idle, so a traffic flood can't scale it up indefinitely.
- **Budget alert.** In the Google Cloud console, open **Billing → Budgets & alerts** and create a budget for this project (for example $5) with email alerts at 50%, 90% and 100%.
- **Kill switch.** The `billingKillSwitch` function ([lib/killSwitch.js](lib/killSwitch.js)) turns off billing for the project when the budget is exceeded. Setup is below.
- **Old images.** Each deploy stores a container image in Artifact Registry. When `firebase deploy` offers to set a cleanup policy for old images, accept it.

### What the kill switch does

Cloud Billing posts spending updates for your budget to a Pub/Sub topic several times a day. When an update shows spending above the budget, the function unlinks the billing account from the project. Google then stops all paid services, so charges stop growing.

- **The site goes offline** until you turn billing back on. Every page is served by the `app` function, which needs billing.
- **Your data is safe.** Campgrounds, users and reviews are in MongoDB Atlas and photos are on Cloudinary, both outside Google. Firebase resources such as the deployed functions and secrets could be deleted if billing stays off, so re-enable it soon.
- **It isn't instant.** Spending data lags by a few hours, so set the budget below the most you'd be willing to pay.

### Setting up the kill switch

1. **Deploy** with `npm run deploy`. This deploys `billingKillSwitch` along with the site and creates the `budget-alerts` Pub/Sub topic.
2. **Enable the Cloud Billing API** for the project: [console.cloud.google.com/apis/library/cloudbilling.googleapis.com](https://console.cloud.google.com/apis/library/cloudbilling.googleapis.com).
3. **Let the function change billing.** In **IAM & Admin → IAM**, find the *Compute Engine default service account* (`PROJECT_NUMBER-compute@developer.gserviceaccount.com`), which the functions run as, and give it the **Project Billing Manager** role.
4. **Connect the budget to the topic.** Edit your budget, and under **Manage notifications** choose **Connect a Pub/Sub topic to this budget**, then pick this project and the `budget-alerts` topic.
5. **Test it in dry-run mode.** Add `BILLING_KILL_SWITCH_DRY_RUN=true` to `.env` and run `npm run deploy`. In the Cloud console, open **Pub/Sub → Topics → budget-alerts → Messages → Publish message** and publish:
   ```json
   { "costAmount": 10, "budgetAmount": 5, "currencyCode": "USD" }
   ```
   Then run `firebase functions:log --only billingKillSwitch`. You should see *"Kill switch (dry run): ... Would disable billing"*. A permission error means step 2 or 3 isn't done yet.
6. **Arm it.** Remove the `BILLING_KILL_SWITCH_DRY_RUN` line from `.env` and deploy again.

> **Don't publish that test message after step 6.** Without dry-run mode it really does turn off billing.

**If it fires:** open **Billing → Account management** in the Cloud console, link the project to your billing account again, then run `npm run deploy` to bring the site back.

## Project layout

```
app.js            Express app (routes, sessions, passport)
index.js          Firebase Cloud Function entry point
server.js         Local development server
firebase.json     Hosting + Functions configuration
lib/              Helpers: uploads (busboy + Cloudinary), email, formatting
middleware/       Login and ownership checks
models/           Mongoose models: Campground, Comment, Review, User
routes/           Route handlers
views/            EJS templates
public/           Static files served by Firebase Hosting
seeds.jsSample data for local development
test/             Unit and integration tests
.github/          CI workflow and Dependabot config
docs/             README screenshots
```
