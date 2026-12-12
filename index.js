// Firebase entry point. Firebase Hosting rewrites every request that isn't a
// static file in /public to the `app` Cloud Function (see firebase.json).
const { onRequest } = require("firebase-functions/https");
const { onMessagePublished } = require("firebase-functions/pubsub");
const { defineSecret } = require("firebase-functions/params");

// Set these once with:  firebase functions:secrets:set DBURL
const DBURL = defineSecret("DBURL");
const SESSION_SECRET = defineSecret("SESSION_SECRET");

let app;

exports.app = onRequest(
    {
        region: "us-central1",
        memory: "512MiB",
        timeoutSeconds: 60,
        maxInstances: 3,
        secrets: [DBURL, SESSION_SECRET],
    },
    (req, res) => {
        // Created on the first request: secrets are only readable at runtime.
        if (!app) {
            process.env.NODE_ENV = process.env.NODE_ENV || "production";
            app = require("./app").createApp();
        }
        return app(req, res);
    }
);

// Billing kill switch (see lib/killSwitch.js and the README's "Cost safety"
// section). Runs when the budget connected to this Pub/Sub topic reports
// spending; disables billing for the project once spending passes the budget.
// Set BILLING_KILL_SWITCH_DRY_RUN=true in .env to log instead of acting.
exports.billingKillSwitch = onMessagePublished(
    {
        topic: "budget-alerts",
        region: "us-central1",
        memory: "256MiB",
        maxInstances: 1,
        retry: false,
    },
    async (event) => {
        const { handleBudgetNotification } = require("./lib/killSwitch");
        await handleBudgetNotification(event.data.message.json, {
            projectId: process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT,
            dryRun: process.env.BILLING_KILL_SWITCH_DRY_RUN === "true",
        });
    }
);
