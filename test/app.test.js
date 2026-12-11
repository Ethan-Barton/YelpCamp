// End-to-end tests of the Express app against a real (in-memory) MongoDB.
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { PASSWORD, startApp, resetDb, signUp, newUserAgent, createCampground } = require("./support");

let app;
let stop;
let Campground, Comment, Review, User;

before(async () => {
    ({ app, stop } = await startApp());
    Campground = require("../models/campground");
    Comment = require("../models/comment");
    Review = require("../models/review");
    User = require("../models/user");
});

after(async () => {
    await stop();
});

beforeEach(async () => {
    delete process.env.ADMINCODE;
    await resetDb();
});

// Follows a redirect with the same agent and returns the page it lands on.
async function follow(agent, res) {
    assert.equal(res.status, 302, `expected a redirect, got ${res.status}`);
    return agent.get(res.headers.location);
}

const countCards = (html) => (html.match(/class="cg-card h-100"/g) || []).length;

function sampleCampground(i) {
    return {
        name: `Camp ${String(i).padStart(2, "0")}`,
        price: "10",
        image: "https://example.com/x.jpg",
        createdAt: new Date(Date.now() - i * 1000),
    };
}

describe("public pages", () => {
    it("renders the landing page", async () => {
        const res = await request(app).get("/").expect(200);
        assert.match(res.text, /Find your next/);
    });

    it("shows an empty state when there are no campgrounds", async () => {
        const res = await request(app).get("/campgrounds").expect(200);
        assert.match(res.text, /No campgrounds yet/);
    });

    it("keeps Firebase Hosting's CDN from caching pages", async () => {
        const res = await request(app).get("/campgrounds").expect(200);
        assert.equal(res.headers["cache-control"], "private, no-store");
    });

    it("returns 404 for unknown pages and malformed ids", async () => {
        const res = await request(app).get("/no-such-page").expect(404);
        assert.match(res.text, /Trail not found/);
        await request(app).get("/campgrounds/not-an-id").expect(404);
    });

    it("redirects to the list for a campground that doesn't exist", async () => {
        await request(app).get("/campgrounds/0123456789abcdef01234567").expect(302).expect("Location", "/campgrounds");
    });

    it("paginates 12 campgrounds per page", async () => {
        await Campground.insertMany(Array.from({ length: 13 }, (_, i) => sampleCampground(i)));
        const page1 = await request(app).get("/campgrounds").expect(200);
        const page2 = await request(app).get("/campgrounds?page=2").expect(200);
        assert.equal(countCards(page1.text), 12);
        assert.equal(countCards(page2.text), 1);
        assert.match(page2.text, /Camp 12/);
    });

    it("searches by name, case-insensitively", async () => {
        await Campground.insertMany([
            { ...sampleCampground(1), name: "Lakeside Pines" },
            { ...sampleCampground(2), name: "Desert Mesa" },
        ]);
        const res = await request(app).get("/campgrounds?search=LAKE").expect(200);
        assert.equal(countCards(res.text), 1);
        assert.match(res.text, /Lakeside Pines/);
    });

    it("treats regex characters in a search as plain text", async () => {
        const res = await request(app).get("/campgrounds?search=" + encodeURIComponent("(.*[")).expect(200);
        assert.match(res.text, /No campgrounds match/);
    });
});

describe("accounts", () => {
    it("signs up, logs the user in and uses the __session cookie Firebase requires", async () => {
        const agent = request.agent(app);
        const res = await signUp(agent, "alice");
        assert.equal(res.headers.location, "/campgrounds");
        assert.ok(res.headers["set-cookie"].some((c) => c.startsWith("__session=")));
        const page = await agent.get("/campgrounds").expect(200);
        assert.match(page.text, /Welcome to YelpCamp, alice!/);
    });

    it("does not make new users admins when no admin code is configured", async () => {
        await newUserAgent(app, "mallory");
        const user = await User.findOne({ username: "mallory" });
        assert.equal(user.isAdmin, false);
    });

    it("makes a user an admin only with the right admin code", async () => {
        process.env.ADMINCODE = "let-me-in";
        await newUserAgent(app, "wrongcode", { adminCode: "guess" });
        await newUserAgent(app, "rightcode", { adminCode: "let-me-in" });
        assert.equal((await User.findOne({ username: "wrongcode" })).isAdmin, false);
        assert.equal((await User.findOne({ username: "rightcode" })).isAdmin, true);
    });

    it("rejects a taken username, a taken email and a short password", async () => {
        await newUserAgent(app, "alice");
        const base = { firstName: "A", lastName: "B", password: PASSWORD };

        const sameName = await request(app).post("/register").type("form").send({ ...base, username: "alice", email: "other@example.test" });
        assert.equal(sameName.status, 400);
        assert.match(sameName.text, /already registered/);

        const sameEmail = await request(app).post("/register").type("form").send({ ...base, username: "alice2", email: "alice@example.test" });
        assert.equal(sameEmail.status, 400);
        assert.match(sameEmail.text, /An account with that email already exists/);

        const shortPw = await request(app).post("/register").type("form").send({ ...base, username: "bob", email: "bob@example.test", password: "short" });
        assert.equal(shortPw.status, 400);
        assert.equal(await User.countDocuments(), 1);
    });

    it("rejects a wrong password", async () => {
        await newUserAgent(app, "alice");
        const agent = request.agent(app);
        const res = await agent.post("/login").type("form").send({ username: "alice", password: "wrong-password" });
        assert.equal(res.headers.location, "/login");
        const page = await follow(agent, res);
        assert.match(page.text, /Incorrect username or password/);
    });

    it("returns to the page you wanted after logging in", async () => {
        await newUserAgent(app, "alice");
        const agent = request.agent(app);
        await agent.get("/campgrounds/new").expect(302).expect("Location", "/login");
        const res = await agent.post("/login").type("form").send({ username: "alice", password: PASSWORD });
        assert.equal(res.headers.location, "/campgrounds/new");
        await agent.get("/campgrounds/new").expect(200);
    });

    it("logs out", async () => {
        const agent = await newUserAgent(app, "alice");
        await agent.post("/logout").expect(302);
        await agent.get("/campgrounds/new").expect(302).expect("Location", "/login");
    });
});

describe("campgrounds", () => {
    it("requires login to add a campground", async () => {
        const res = await request(app).post("/campgrounds").field("campground[name]", "Sneaky");
        assert.equal(res.headers.location, "/login");
        assert.equal(await Campground.countDocuments(), 0);
    });

    it("creates a campground from the multipart form", async () => {
        const agent = await newUserAgent(app, "alice");
        const id = await createCampground(agent, { name: "Pine Flat", price: "21.5", address: "Bend, OR" });

        const saved = await Campground.findById(id);
        assert.equal(saved.author.username, "alice");
        assert.equal(saved.image, "https://example.com/pine-flat.jpg");

        const page = await agent.get(`/campgrounds/${id}`).expect(200);
        assert.match(page.text, /Pine Flat/);
        assert.match(page.text, /\$21\.50/);
        assert.match(page.text, /Bend, OR/);
    });

    it("explains what's wrong with a bad submission", async () => {
        const agent = await newUserAgent(app, "alice");

        const noImage = await agent.post("/campgrounds").field("campground[name]", "No Photo").field("campground[price]", "5");
        assert.equal(noImage.status, 400);
        assert.match(noImage.text, /Add a photo/);

        const badUrl = await agent.post("/campgrounds").field("campground[name]", "Bad URL").field("campground[imageUrl]", "javascript:alert(1)");
        assert.equal(badUrl.status, 400);
        assert.match(badUrl.text, /must start with http/);

        // Cloudinary isn't configured in tests, so file uploads are refused politely.
        const upload = await agent
            .post("/campgrounds")
            .field("campground[name]", "Upload")
            .attach("image", Buffer.alloc(1024, 1), { filename: "photo.png", contentType: "image/png" });
        assert.equal(upload.status, 400);
        assert.match(upload.text, /Image uploads aren/);

        assert.equal(await Campground.countDocuments(), 0);
    });

    it("lets the author edit it and keeps the photo when none is given", async () => {
        const agent = await newUserAgent(app, "alice");
        const id = await createCampground(agent);
        await agent
            .post(`/campgrounds/${id}?_method=PUT`)
            .field("campground[name]", "Pine Flat North")
            .field("campground[price]", "30")
            .field("campground[description]", "Updated.")
            .expect(302)
            .expect("Location", `/campgrounds/${id}`);
        const saved = await Campground.findById(id);
        assert.equal(saved.name, "Pine Flat North");
        assert.equal(saved.price, "30");
        assert.equal(saved.image, "https://example.com/pine-flat.jpg");
    });

    it("stops other users from editing or deleting it", async () => {
        const alice = await newUserAgent(app, "alice");
        const bob = await newUserAgent(app, "bob");
        const id = await createCampground(alice);

        await bob.get(`/campgrounds/${id}/edit`).expect(302).expect("Location", `/campgrounds/${id}`);
        await bob.post(`/campgrounds/${id}?_method=PUT`).field("campground[name]", "Hijacked").expect(302);
        await bob.post(`/campgrounds/${id}?_method=DELETE`).expect(302);

        const saved = await Campground.findById(id);
        assert.equal(saved.name, "Pine Flat");
    });

    it("lets an admin edit anyone's campground", async () => {
        process.env.ADMINCODE = "let-me-in";
        const alice = await newUserAgent(app, "alice");
        const admin = await newUserAgent(app, "ranger", { adminCode: "let-me-in" });
        const id = await createCampground(alice);
        await admin.post(`/campgrounds/${id}?_method=PUT`).field("campground[name]", "Renamed by ranger").expect(302);
        assert.equal((await Campground.findById(id)).name, "Renamed by ranger");
    });

    it("deletes its comments and reviews along with it", async () => {
        const alice = await newUserAgent(app, "alice");
        const bob = await newUserAgent(app, "bob");
        const id = await createCampground(alice);
        await bob.post(`/campgrounds/${id}/comments`).type("form").send({ comment: { text: "Nice!" } }).expect(302);
        await bob.post(`/campgrounds/${id}/reviews`).type("form").send({ review: { rating: "4", text: "Good" } }).expect(302);
        assert.equal(await Comment.countDocuments(), 1);
        assert.equal(await Review.countDocuments(), 1);

        await alice.post(`/campgrounds/${id}?_method=DELETE`).expect(302).expect("Location", "/campgrounds");
        assert.equal(await Campground.countDocuments(), 0);
        assert.equal(await Comment.countDocuments(), 0);
        assert.equal(await Review.countDocuments(), 0);
    });
});

describe("reviews", () => {
    const review = (rating, text = "") => ({ review: { rating: String(rating), text } });

    it("keeps the campground's average rating up to date", async () => {
        const alice = await newUserAgent(app, "alice");
        const bob = await newUserAgent(app, "bob");
        const carol = await newUserAgent(app, "carol");
        const id = await createCampground(alice);

        await bob.post(`/campgrounds/${id}/reviews`).type("form").send(review(5, "Loved it")).expect(302);
        await carol.post(`/campgrounds/${id}/reviews`).type("form").send(review(2)).expect(302);
        assert.equal((await Campground.findById(id)).rating, 3.5);

        const bobsReview = await Review.findOne({ "author.username": "bob" });
        await bob.post(`/campgrounds/${id}/reviews/${bobsReview._id}?_method=PUT`).type("form").send(review(4, "Still good")).expect(302);
        assert.equal((await Campground.findById(id)).rating, 3);

        await bob.post(`/campgrounds/${id}/reviews/${bobsReview._id}?_method=DELETE`).expect(302);
        const after = await Campground.findById(id);
        assert.equal(after.rating, 2);
        assert.equal(after.reviews.length, 1);
    });

    it("allows one review per user", async () => {
        const alice = await newUserAgent(app, "alice");
        const bob = await newUserAgent(app, "bob");
        const id = await createCampground(alice);
        await bob.post(`/campgrounds/${id}/reviews`).type("form").send(review(5)).expect(302);
        const second = await bob.post(`/campgrounds/${id}/reviews`).type("form").send(review(1));
        const page = await follow(bob, second);
        assert.match(page.text, /You already wrote a review/);
        assert.equal(await Review.countDocuments(), 1);
        await bob.get(`/campgrounds/${id}/reviews/new`).expect(302);
    });

    it("rejects ratings outside 1 to 5", async () => {
        const alice = await newUserAgent(app, "alice");
        const bob = await newUserAgent(app, "bob");
        const id = await createCampground(alice);
        await bob.post(`/campgrounds/${id}/reviews`).type("form").send(review(7)).expect(302);
        assert.equal(await Review.countDocuments(), 0);
        assert.equal((await Campground.findById(id)).reviews.length, 0);
    });

    it("stops other users from deleting a review", async () => {
        const alice = await newUserAgent(app, "alice");
        const bob = await newUserAgent(app, "bob");
        const id = await createCampground(alice);
        await bob.post(`/campgrounds/${id}/reviews`).type("form").send(review(5)).expect(302);
        const bobsReview = await Review.findOne();
        await alice.post(`/campgrounds/${id}/reviews/${bobsReview._id}?_method=DELETE`).expect(302);
        assert.equal(await Review.countDocuments(), 1);
    });
});

describe("comments", () => {
    it("posts, edits and deletes a comment", async () => {
        const alice = await newUserAgent(app, "alice");
        const id = await createCampground(alice);

        await alice.post(`/campgrounds/${id}/comments`).type("form").send({ comment: { text: "Any water?" } }).expect(302);
        const comment = await Comment.findOne();
        assert.equal(comment.text, "Any water?");
        assert.match((await alice.get(`/campgrounds/${id}`)).text, /Any water\?/);

        await alice.post(`/campgrounds/${id}/comments/${comment._id}?_method=PUT`).type("form").send({ comment: { text: "Is there water?" } }).expect(302);
        assert.equal((await Comment.findById(comment._id)).text, "Is there water?");

        await alice.post(`/campgrounds/${id}/comments/${comment._id}?_method=DELETE`).expect(302);
        assert.equal(await Comment.countDocuments(), 0);
        assert.equal((await Campground.findById(id)).comments.length, 0);
    });

    it("rejects empty comments and visitors", async () => {
        const alice = await newUserAgent(app, "alice");
        const id = await createCampground(alice);
        await alice.post(`/campgrounds/${id}/comments`).type("form").send({ comment: { text: "   " } }).expect(302);
        await request(app).post(`/campgrounds/${id}/comments`).type("form").send({ comment: { text: "hi" } }).expect(302).expect("Location", "/login");
        assert.equal(await Comment.countDocuments(), 0);
    });

    it("stops other users from editing a comment", async () => {
        const alice = await newUserAgent(app, "alice");
        const bob = await newUserAgent(app, "bob");
        const id = await createCampground(alice);
        await alice.post(`/campgrounds/${id}/comments`).type("form").send({ comment: { text: "Mine" } }).expect(302);
        const comment = await Comment.findOne();
        await bob.post(`/campgrounds/${id}/comments/${comment._id}?_method=PUT`).type("form").send({ comment: { text: "Changed" } }).expect(302);
        await bob.post(`/campgrounds/${id}/comments/${comment._id}?_method=DELETE`).expect(302);
        assert.equal((await Comment.findById(comment._id)).text, "Mine");
    });
});

describe("password reset", () => {
    it("gives the same answer whether or not the email exists", async () => {
        const agent = request.agent(app);
        const res = await agent.post("/forgot").type("form").send({ email: "nobody@example.test" });
        assert.match((await follow(agent, res)).text, /a reset link is on its way/);
    });

    it("resets the password with a valid link", async () => {
        await newUserAgent(app, "alice");
        const agent = request.agent(app);
        await agent.post("/forgot").type("form").send({ email: "ALICE@example.test" }).expect(302);
        const { resetPasswordToken: token } = await User.findOne({ username: "alice" });
        assert.ok(token, "a reset token should be stored");

        await agent.get(`/reset/${token}`).expect(200);
        await agent.post(`/reset/${token}`).type("form").send({ password: "new-password-1", confirm: "different-1" }).expect(302).expect("Location", `/reset/${token}`);
        await agent.post(`/reset/${token}`).type("form").send({ password: "new-password-1", confirm: "new-password-1" }).expect(302).expect("Location", "/campgrounds");
        await agent.get("/campgrounds/new").expect(200); // logged in

        assert.equal((await User.findOne({ username: "alice" })).resetPasswordToken, undefined);
        const oldLogin = await request(app).post("/login").type("form").send({ username: "alice", password: PASSWORD });
        assert.equal(oldLogin.headers.location, "/login");
        const newLogin = await request(app).post("/login").type("form").send({ username: "alice", password: "new-password-1" });
        assert.equal(newLogin.headers.location, "/campgrounds");
    });

    it("rejects expired and unknown links", async () => {
        await newUserAgent(app, "alice");
        await User.updateOne({ username: "alice" }, { resetPasswordToken: "expired-token", resetPasswordExpires: new Date(Date.now() - 1000) });
        await request(app).get("/reset/expired-token").expect(302).expect("Location", "/forgot");
        await request(app).post("/reset/unknown").type("form").send({ password: "whatever-123", confirm: "whatever-123" }).expect(302).expect("Location", "/forgot");
    });
});

describe("profiles", () => {
    it("shows a user's campgrounds", async () => {
        const alice = await newUserAgent(app, "alice");
        await createCampground(alice, { name: "Alice's Spot" });
        const user = await User.findOne({ username: "alice" });
        const res = await request(app).get(`/users/${user._id}`).expect(200);
        assert.match(res.text, /Alice&#39;s Spot/);
    });

    it("updates your own profile and stays logged in after a username change", async () => {
        const alice = await newUserAgent(app, "alice");
        const user = await User.findOne({ username: "alice" });
        await alice
            .post(`/users/${user._id}?_method=PUT`)
            .type("form")
            .send({ username: "alice_w", firstName: "Alice", lastName: "Walker", email: "alice@example.test", avatar: "" })
            .expect(302);
        const saved = await User.findById(user._id);
        assert.equal(saved.username, "alice_w");
        assert.equal(saved.lastName, "Walker");
        await alice.get("/campgrounds/new").expect(200);
    });

    it("stops you from editing someone else's profile", async () => {
        await newUserAgent(app, "alice");
        const bob = await newUserAgent(app, "bob");
        const alice = await User.findOne({ username: "alice" });
        await bob.get(`/users/${alice._id}/edit`).expect(302).expect("Location", "/campgrounds");
        await bob
            .post(`/users/${alice._id}?_method=PUT`)
            .type("form")
            .send({ username: "pwned", firstName: "x", lastName: "y", email: "x@example.test" })
            .expect(302);
        assert.equal((await User.findById(alice._id)).username, "alice");
    });

    it("deletes your account and logs you out", async () => {
        const alice = await newUserAgent(app, "alice");
        const user = await User.findOne({ username: "alice" });
        await alice.post(`/users/${user._id}?_method=DELETE`).expect(302);
        assert.equal(await User.countDocuments(), 0);
        await alice.get("/campgrounds/new").expect(302).expect("Location", "/login");
    });
});
