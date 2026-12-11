// Builds the Express app. Used by server.js (local) and index.js (Firebase).
const path = require("path");
const express = require("express");
const mongoose = require("mongoose");
const session = require("express-session");
const { MongoStore } = require("connect-mongo");
const flash = require("connect-flash");
const passport = require("passport");
const methodOverride = require("method-override");
const User = require("./models/user");
const { timeAgo, formatDate, formatPrice, canEdit } = require("./lib/helpers");

const campgroundRoutes = require("./routes/campgrounds");
const commentRoutes = require("./routes/comments");
const reviewRoutes = require("./routes/reviews");
const indexRoutes = require("./routes/index");

function createApp() {
    const { DBURL, SESSION_SECRET, NODE_ENV } = process.env;
    if (!DBURL) throw new Error("DBURL is not set. Add your MongoDB connection string (see README).");
    if (!SESSION_SECRET && NODE_ENV === "production") throw new Error("SESSION_SECRET is not set.");

    const connection = mongoose.connect(DBURL).then((m) => {
        console.log("Connected to MongoDB");
        return m;
    });
    connection.catch((err) => console.error("MongoDB connection error:", err.message));

    const app = express();
    app.set("view engine", "ejs");
    app.set("views", path.join(__dirname, "views"));
    // Firebase Hosting / Cloud Run sit in front of the app and set X-Forwarded-*.
    app.set("trust proxy", true);
    app.disable("x-powered-by");

    app.use(express.static(path.join(__dirname, "public"), { maxAge: NODE_ENV === "production" ? "1d" : 0 }));
    app.use(express.urlencoded({ extended: true }));
    app.use(methodOverride("_method"));

    app.use(
        session({
            // Firebase Hosting strips every cookie except one named __session
            // before forwarding a request to Cloud Functions.
            name: "__session",
            secret: SESSION_SECRET || "local-dev-only-secret",
            resave: false,
            saveUninitialized: false,
            store: MongoStore.create({
                clientPromise: connection.then((m) => m.connection.getClient()),
                touchAfter: 24 * 3600,
            }),
            cookie: {
                httpOnly: true,
                sameSite: "lax",
                secure: "auto",
                maxAge: 1000 * 60 * 60 * 24 * 14,
            },
        })
    );
    app.use(flash());

    app.use(passport.initialize());
    app.use(passport.session());
    passport.use(User.createStrategy());
    passport.serializeUser(User.serializeUser());
    passport.deserializeUser(User.deserializeUser());

    // Defaults so every view renders even if a request fails early.
    Object.assign(app.locals, { currentUser: null, error: [], success: [], page: "", title: "" });
    app.locals.timeAgo = timeAgo;
    app.locals.formatDate = formatDate;
    app.locals.formatPrice = formatPrice;
    app.locals.canEdit = canEdit;

    app.use((req, res, next) => {
        res.locals.currentUser = req.user;
        res.locals.error = req.flash("error");
        res.locals.success = req.flash("success");
        res.locals.page = "";
        res.locals.title = "";
        // Pages are per-user; keep Firebase Hosting's CDN from caching them.
        res.set("Cache-Control", "private, no-store");
        next();
    });

    app.use("/", indexRoutes);
    app.use("/campgrounds", campgroundRoutes);
    app.use("/campgrounds/:id/comments", commentRoutes);
    app.use("/campgrounds/:id/reviews", reviewRoutes);

    app.use((req, res) => {
        res.status(404).render("error", { title: "Not found", status: 404, message: "We couldn't find that page." });
    });

    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
        // A malformed id in the URL is just a missing page.
        if (err.name === "CastError") {
            return res.status(404).render("error", { title: "Not found", status: 404, message: "We couldn't find that page." });
        }
        console.error(err);
        res.status(500).render("error", { title: "Something went wrong", status: 500, message: "Something went wrong on our end. Please try again." });
    });

    return app;
}

module.exports = { createApp };
