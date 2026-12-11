const Campground = require("../models/campground");
const Comment = require("../models/comment");
const Review = require("../models/review");
const { wrap, back, canEdit } = require("../lib/helpers");

function requireLogin(req, res) {
    if (req.isAuthenticated()) return true;
    if (req.method === "GET") req.session.returnTo = req.originalUrl;
    req.flash("error", "Please log in first.");
    res.redirect("/login");
    return false;
}

const middleware = {};

middleware.isLoggedIn = function (req, res, next) {
    if (requireLogin(req, res)) next();
};

// Loads req.campground and checks the user may change it.
middleware.checkCampgroundOwnership = wrap(async (req, res, next) => {
    if (!requireLogin(req, res)) return;
    const campground = await Campground.findById(req.params.id);
    if (!campground) {
        req.flash("error", "Campground not found.");
        return res.redirect("/campgrounds");
    }
    if (!canEdit(req.user, campground.author.id)) {
        req.flash("error", "You don't have permission to do that.");
        return res.redirect(`/campgrounds/${campground._id}`);
    }
    req.campground = campground;
    next();
});

middleware.checkCommentOwnership = wrap(async (req, res, next) => {
    if (!requireLogin(req, res)) return;
    const comment = await Comment.findById(req.params.comment_id);
    if (!comment) {
        req.flash("error", "Comment not found.");
        return res.redirect(back(req));
    }
    if (!canEdit(req.user, comment.author.id)) {
        req.flash("error", "You don't have permission to do that.");
        return res.redirect(back(req));
    }
    req.comment = comment;
    next();
});

middleware.checkReviewOwnership = wrap(async (req, res, next) => {
    if (!requireLogin(req, res)) return;
    const review = await Review.findById(req.params.review_id);
    if (!review) {
        req.flash("error", "Review not found.");
        return res.redirect(back(req));
    }
    if (!canEdit(req.user, review.author.id)) {
        req.flash("error", "You don't have permission to do that.");
        return res.redirect(back(req));
    }
    req.review = review;
    next();
});

// One review per user per campground.
middleware.checkReviewExistence = wrap(async (req, res, next) => {
    if (!requireLogin(req, res)) return;
    const campground = await Campground.findById(req.params.id).populate("reviews");
    if (!campground) {
        req.flash("error", "Campground not found.");
        return res.redirect("/campgrounds");
    }
    const alreadyReviewed = campground.reviews.some((review) => review.author.id && review.author.id.equals(req.user._id));
    if (alreadyReviewed) {
        req.flash("error", "You already wrote a review for this campground.");
        return res.redirect(`/campgrounds/${campground._id}`);
    }
    req.campground = campground;
    next();
});

middleware.checkUserProfileOwnership = function (req, res, next) {
    if (!requireLogin(req, res)) return;
    if (!req.user._id.equals(req.params.id)) {
        req.flash("error", "You don't have permission to do that.");
        return res.redirect("/campgrounds");
    }
    next();
};

module.exports = middleware;
