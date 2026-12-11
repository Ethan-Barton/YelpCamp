const express = require("express");
const router = express.Router({ mergeParams: true });
const Campground = require("../models/campground");
const Review = require("../models/review");
const middleware = require("../middleware");
const { wrap, back } = require("../lib/helpers");

function reviewFields(body) {
    const input = (body && body.review) || {};
    return {
        rating: parseInt(input.rating, 10),
        text: typeof input.text === "string" ? input.text.trim() : "",
    };
}

// Recomputes and stores the campground's average rating.
async function refreshRating(campgroundId) {
    const campground = await Campground.findById(campgroundId).populate("reviews");
    if (!campground) return null;
    const ratings = campground.reviews.map((review) => review.rating);
    campground.rating = ratings.length ? ratings.reduce((sum, r) => sum + r, 0) / ratings.length : 0;
    await campground.save();
    return campground;
}

// INDEX - all reviews for a campground
router.get(
    "/",
    wrap(async (req, res) => {
        const campground = await Campground.findById(req.params.id).populate({ path: "reviews", options: { sort: { createdAt: -1 } } });
        if (!campground) {
            req.flash("error", "Campground not found.");
            return res.redirect("/campgrounds");
        }
        const hasReviewed = Boolean(
            req.user && campground.reviews.some((review) => review.author.id && review.author.id.equals(req.user._id))
        );
        res.render("reviews/index", { title: `Reviews · ${campground.name}`, campground, hasReviewed });
    })
);

// NEW
router.get("/new", middleware.checkReviewExistence, (req, res) => {
    res.render("reviews/new", { title: `Review ${req.campground.name}`, campground: req.campground });
});

// CREATE
router.post(
    "/",
    middleware.checkReviewExistence,
    wrap(async (req, res) => {
        const campground = req.campground;
        try {
            const review = await Review.create({
                ...reviewFields(req.body),
                author: { id: req.user._id, username: req.user.username },
                campground: campground._id,
            });
            campground.reviews.push(review);
            await campground.save();
            await refreshRating(campground._id);
            req.flash("success", "Thanks! Your review was posted.");
            res.redirect(`/campgrounds/${campground._id}#reviews`);
        } catch (err) {
            req.flash("error", err.name === "ValidationError" ? "Pick a rating from 1 to 5 stars." : err.message);
            res.redirect(back(req));
        }
    })
);

// EDIT
router.get(
    "/:review_id/edit",
    middleware.checkReviewOwnership,
    wrap(async (req, res) => {
        const campground = await Campground.findById(req.params.id);
        res.render("reviews/edit", {
            title: "Edit review",
            campground_id: req.params.id,
            campground,
            review: req.review,
        });
    })
);

// UPDATE
router.put(
    "/:review_id",
    middleware.checkReviewOwnership,
    wrap(async (req, res) => {
        try {
            Object.assign(req.review, reviewFields(req.body));
            await req.review.save();
        } catch (err) {
            req.flash("error", err.name === "ValidationError" ? "Pick a rating from 1 to 5 stars." : err.message);
            return res.redirect(back(req));
        }
        await refreshRating(req.params.id);
        req.flash("success", "Review updated.");
        res.redirect(`/campgrounds/${req.params.id}#reviews`);
    })
);

// DESTROY
router.delete(
    "/:review_id",
    middleware.checkReviewOwnership,
    wrap(async (req, res) => {
        await req.review.deleteOne();
        await Campground.updateOne({ _id: req.params.id }, { $pull: { reviews: req.review._id } });
        await refreshRating(req.params.id);
        req.flash("success", "Review deleted.");
        res.redirect(`/campgrounds/${req.params.id}#reviews`);
    })
);

module.exports = router;
