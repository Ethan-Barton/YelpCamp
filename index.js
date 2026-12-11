// Firebase entry point. Firebase Hosting rewrites every request that isn't a
// static file in /public to this Cloud Function (see firebase.json).
const { onRequest } = require("firebase-functions/https");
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
