const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const passport = require("passport");
const User = require("../models/user");
const Campground = require("../models/campground");
const middleware = require("../middleware");
const { wrap, escapeRegex, isHttpUrl } = require("../lib/helpers");
const { sendMail, mailEnabled } = require("../lib/mailer");

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

function profileFields(body = {}) {
    const pick = (key) => (typeof body[key] === "string" ? body[key].trim() : "");
    return {
        username: pick("username"),
        firstName: pick("firstName"),
        lastName: pick("lastName"),
        email: pick("email"),
        avatar: pick("avatar"),
    };
}

function isAdminCode(code) {
    return Boolean(process.env.ADMINCODE) && code === process.env.ADMINCODE;
}

function friendlyAuthError(err) {
    if (err && err.code === 11000) {
        if (err.keyPattern && err.keyPattern.email) return "An account with that email already exists.";
        return "That username is taken.";
    }
    return (err && err.message) || "Something went wrong.";
}

// Promise versions of passport's callback APIs.
const logIn = (req, user) => new Promise((resolve, reject) => req.login(user, { keepSessionInfo: true }, (err) => (err ? reject(err) : resolve())));
const logOut = (req) => new Promise((resolve, reject) => req.logout((err) => (err ? reject(err) : resolve())));

// Base URL for links in emails. Behind Firebase Hosting the Host header is the
// function's own host, so prefer BASE_URL, then the forwarded host.
function baseUrl(req) {
    if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, "");
    const host = req.get("x-forwarded-host") || req.get("host");
    return `${req.protocol}://${host}`;
}

// LANDING
router.get(
    "/",
    wrap(async (req, res) => {
        const [featured, count] = await Promise.all([
            Campground.find({}).sort({ rating: -1, createdAt: -1 }).limit(3),
            Campground.countDocuments(),
        ]);
        res.render("landing", { title: "YelpCamp: find your next campsite", featured, count, page: "home" });
    })
);

// ===============
// AUTH
// ===============

router.get("/register", (req, res) => {
    if (req.isAuthenticated()) return res.redirect("/campgrounds");
    res.render("register", { title: "Create an account", form: {}, page: "register" });
});

router.post(
    "/register",
    wrap(async (req, res) => {
        const fields = profileFields(req.body);
        const password = typeof req.body.password === "string" ? req.body.password : "";
        const renderError = (message) =>
            res.status(400).render("register", { title: "Create an account", form: fields, page: "register", error: [message] });

        if (password.length < 8) return renderError("Use a password with at least 8 characters.");
        if (fields.avatar && !isHttpUrl(fields.avatar)) return renderError("The avatar must be an image URL starting with http:// or https://.");

        const user = new User({ ...fields, avatar: fields.avatar || undefined });
        if (isAdminCode(req.body.adminCode)) user.isAdmin = true;

        let registered;
        try {
            registered = await User.register(user, password);
        } catch (err) {
            return renderError(friendlyAuthError(err));
        }
        await logIn(req, registered);
        req.flash("success", `Welcome to YelpCamp, ${registered.username}!`);
        res.redirect("/campgrounds");
    })
);

router.get("/login", (req, res) => {
    if (req.isAuthenticated()) return res.redirect("/campgrounds");
    res.render("login", { title: "Log in", page: "login" });
});

router.post(
    "/login",
    passport.authenticate("local", {
        failureRedirect: "/login",
        failureFlash: "Incorrect username or password.",
        keepSessionInfo: true,
    }),
    (req, res) => {
        const returnTo = req.session.returnTo;
        delete req.session.returnTo;
        req.flash("success", `Welcome back, ${req.user.username}!`);
        res.redirect(returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/campgrounds");
    }
);

router.post(
    "/logout",
    wrap(async (req, res) => {
        await logOut(req);
        req.flash("success", "You're logged out. See you on the trail!");
        res.redirect("/campgrounds");
    })
);

// ===============
// PASSWORD RESET
// ===============

router.get("/forgot", (req, res) => {
    res.render("forgot", { title: "Reset your password" });
});

router.post(
    "/forgot",
    wrap(async (req, res) => {
        const email = typeof req.body.email === "string" ? req.body.email.trim() : "";
        const generic = "If an account uses that email, a reset link is on its way.";

        if (!mailEnabled() && process.env.NODE_ENV === "production") {
            req.flash("error", "Password reset email isn't set up on this site yet.");
            return res.redirect("/forgot");
        }

        const user = email ? await User.findOne({ email: new RegExp(`^${escapeRegex(email)}$`, "i") }) : null;
        if (user) {
            const token = crypto.randomBytes(20).toString("hex");
            user.resetPasswordToken = token;
            user.resetPasswordExpires = Date.now() + RESET_TOKEN_TTL_MS;
            await user.save();
            try {
                await sendMail({
                    to: user.email,
                    subject: "YelpCamp password reset",
                    text:
                        "You are receiving this because you (or someone else) asked to reset the password for your YelpCamp account.\n\n" +
                        "Open this link within the next hour to choose a new password:\n\n" +
                        `${baseUrl(req)}/reset/${token}\n\n` +
                        "If you didn't ask for this, ignore this email and your password will stay the same.\n",
                });
            } catch (err) {
                console.error("Password reset email failed:", err);
                req.flash("error", "We couldn't send the email. Please try again later.");
                return res.redirect("/forgot");
            }
        }
        req.flash("success", generic);
        res.redirect("/forgot");
    })
);

async function findUserByResetToken(token) {
    return User.findOne({ resetPasswordToken: String(token), resetPasswordExpires: { $gt: Date.now() } });
}

router.get(
    "/reset/:token",
    wrap(async (req, res) => {
        const user = await findUserByResetToken(req.params.token);
        if (!user) {
            req.flash("error", "That reset link is invalid or has expired.");
            return res.redirect("/forgot");
        }
        res.render("reset", { title: "Choose a new password", token: req.params.token });
    })
);

router.post(
    "/reset/:token",
    wrap(async (req, res) => {
        const user = await findUserByResetToken(req.params.token);
        if (!user) {
            req.flash("error", "That reset link is invalid or has expired.");
            return res.redirect("/forgot");
        }
        const { password, confirm } = req.body;
        if (typeof password !== "string" || password.length < 8) {
            req.flash("error", "Use a password with at least 8 characters.");
            return res.redirect(`/reset/${req.params.token}`);
        }
        if (password !== confirm) {
            req.flash("error", "Passwords don't match.");
            return res.redirect(`/reset/${req.params.token}`);
        }
        await user.setPassword(password);
        user.resetPasswordToken = undefined;
        user.resetPasswordExpires = undefined;
        await user.save();
        await logIn(req, user);

        sendMail({
            to: user.email,
            subject: "Your YelpCamp password was changed",
            text: `Hello,\n\nThis confirms that the password for your YelpCamp account (${user.email}) was just changed.\n`,
        }).catch((err) => console.error("Password change confirmation email failed:", err));

        req.flash("success", "Your password has been changed.");
        res.redirect("/campgrounds");
    })
);

// ===============
// USER PROFILES
// ===============

router.get(
    "/users/:id",
    wrap(async (req, res) => {
        const user = await User.findById(req.params.id);
        if (!user) {
            req.flash("error", "That user doesn't exist.");
            return res.redirect("/campgrounds");
        }
        const campgrounds = await Campground.find({ "author.id": user._id }).sort({ createdAt: -1 });
        res.render("users/show", { title: user.username, user, campgrounds, page: "profile" });
    })
);

router.get(
    "/users/:id/edit",
    middleware.checkUserProfileOwnership,
    wrap(async (req, res) => {
        res.render("users/edit", { title: "Edit profile", user: req.user });
    })
);

router.put(
    "/users/:id",
    middleware.checkUserProfileOwnership,
    wrap(async (req, res) => {
        const user = await User.findById(req.params.id);
        const fields = profileFields(req.body);
        const renderError = (message) => res.status(400).render("users/edit", { title: "Edit profile", user: { ...user.toObject(), ...fields }, error: [message] });

        if (!fields.username || !fields.firstName || !fields.lastName || !fields.email) return renderError("Fill in every field except the avatar.");
        if (fields.avatar && !isHttpUrl(fields.avatar)) return renderError("The avatar must be an image URL starting with http:// or https://.");

        Object.assign(user, fields, { avatar: fields.avatar || undefined });
        if (isAdminCode(req.body.adminCode)) user.isAdmin = true;
        try {
            await user.save();
        } catch (err) {
            return renderError(friendlyAuthError(err));
        }
        // The session stores the username, so log in again in case it changed.
        await logIn(req, user);
        req.flash("success", "Profile updated.");
        res.redirect(`/users/${user._id}`);
    })
);

router.delete(
    "/users/:id",
    middleware.checkUserProfileOwnership,
    wrap(async (req, res) => {
        await User.deleteOne({ _id: req.user._id });
        await logOut(req);
        req.flash("success", "Your account was deleted.");
        res.redirect("/campgrounds");
    })
);

module.exports = router;
