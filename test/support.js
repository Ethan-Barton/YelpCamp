// Shared setup for integration tests: a fresh in-memory MongoDB and the real
// Express app, plus helpers for common steps.
const mongoose = require("mongoose");
const request = require("supertest");
const { startMemoryMongo } = require("../lib/memoryMongo");

const PASSWORD = "correct-horse-battery";

async function startApp() {
    const { mongod, uri } = await startMemoryMongo("yelpcamp-test");

    process.env.NODE_ENV = "test";
    process.env.DBURL = uri;
    process.env.SESSION_SECRET = "test-session-secret";
    for (const key of ["CLOUDINARY_URL", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET", "SMTP_SERVICE", "SMTP_HOST", "ADMINCODE", "BASE_URL"]) {
        delete process.env[key];
    }

    const { createApp } = require("../app");
    const app = createApp();
    await mongoose.connection.asPromise();

    return {
        app,
        async stop() {
            await mongoose.disconnect();
            await mongod.stop();
        },
    };
}

// Removes every document so each test starts from an empty database.
async function resetDb() {
    const { collections } = mongoose.connection;
    await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
}

async function signUp(agent, username, extra = {}) {
    const res = await agent
        .post("/register")
        .type("form")
        .send({ firstName: "Test", lastName: "Camper", email: `${username}@example.test`, username, password: PASSWORD, ...extra });
    if (res.status !== 302) throw new Error(`sign-up for ${username} failed with ${res.status}`);
    return res;
}

async function newUserAgent(app, username, extra) {
    const agent = request.agent(app);
    await signUp(agent, username, extra);
    return agent;
}

// Creates a campground through the real multipart form and returns its id.
async function createCampground(agent, fields = {}) {
    const data = {
        name: "Pine Flat",
        price: "20",
        description: "Quiet sites by the river.",
        imageUrl: "https://example.com/pine-flat.jpg",
        ...fields,
    };
    let req = agent.post("/campgrounds");
    for (const [key, value] of Object.entries(data)) req = req.field(`campground[${key}]`, value);
    const res = await req;
    const match = /^\/campgrounds\/([a-f0-9]{24})$/.exec(res.headers.location || "");
    if (res.status !== 302 || !match) throw new Error(`creating campground failed with ${res.status}: ${res.text.slice(0, 200)}`);
    return match[1];
}

module.exports = { PASSWORD, startApp, resetDb, signUp, newUserAgent, createCampground };
