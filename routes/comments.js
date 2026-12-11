const express = require("express");
const router = express.Router({ mergeParams: true });
const Campground = require("../models/campground");
const Comment = require("../models/comment");
const middleware = require("../middleware");
const { wrap } = require("../lib/helpers");

function commentText(body) {
    const text = body && body.comment && body.comment.text;
    return typeof text === "string" ? text.trim() : "";
}

// NEW - standalone comment form (the campground page also has one inline)
router.get(
    "/new",
    middleware.isLoggedIn,
    wrap(async (req, res) => {
        const campground = await Campground.findById(req.params.id);
        if (!campground) {
            req.flash("error", "Campground not found.");
            return res.redirect("/campgrounds");
        }
        res.render("comments/new", { title: `Comment on ${campground.name}`, campground });
    })
);

// CREATE
router.post(
    "/",
    middleware.isLoggedIn,
    wrap(async (req, res) => {
        const campground = await Campground.findById(req.params.id);
        if (!campground) {
            req.flash("error", "Campground not found.");
            return res.redirect("/campgrounds");
        }
        const text = commentText(req.body);
        if (!text) {
            req.flash("error", "Write something before posting.");
            return res.redirect(`/campgrounds/${campground._id}#comments`);
        }
        const comment = await Comment.create({ text, author: { id: req.user._id, username: req.user.username } });
        campground.comments.push(comment);
        await campground.save();
        req.flash("success", "Comment posted.");
        res.redirect(`/campgrounds/${campground._id}#comments`);
    })
);

// EDIT
router.get("/:comment_id/edit", middleware.checkCommentOwnership, (req, res) => {
    res.render("comments/edit", { title: "Edit comment", campground_id: req.params.id, comment: req.comment });
});

// UPDATE
router.put(
    "/:comment_id",
    middleware.checkCommentOwnership,
    wrap(async (req, res) => {
        const text = commentText(req.body);
        if (!text) {
            req.flash("error", "A comment can't be empty.");
            return res.redirect(`/campgrounds/${req.params.id}#comments`);
        }
        req.comment.text = text;
        await req.comment.save();
        req.flash("success", "Comment updated.");
        res.redirect(`/campgrounds/${req.params.id}#comments`);
    })
);

// DESTROY
router.delete(
    "/:comment_id",
    middleware.checkCommentOwnership,
    wrap(async (req, res) => {
        await req.comment.deleteOne();
        await Campground.updateOne({ _id: req.params.id }, { $pull: { comments: req.comment._id } });
        req.flash("success", "Comment deleted.");
        res.redirect(`/campgrounds/${req.params.id}#comments`);
    })
);

module.exports = router;
