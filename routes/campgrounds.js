const express = require("express");
const router = express.Router();
const Campground = require("../models/campground");
const Comment = require("../models/comment");
const Review = require("../models/review");
const middleware = require("../middleware");
const { wrap, escapeRegex, isHttpUrl } = require("../lib/helpers");
const { parseMultipart, cloudinaryEnabled, uploadImage, destroyImage } = require("../lib/upload");

const PER_PAGE = 12;

// Copies the editable fields from the form, trimming whitespace.
function campgroundFields(body = {}) {
    const input = body.campground || {};
    const pick = (key) => (typeof input[key] === "string" ? input[key].trim() : "");
    return {
        name: pick("name"),
        price: pick("price"),
        description: pick("description"),
        address: pick("address"),
        contactNumber: pick("contactNumber"),
        contactEmail: pick("contactEmail"),
        imageUrl: pick("imageUrl"),
    };
}

// Works out the image for a create/update. Returns {image, imageId} or null
// to keep the current image; throws Error with a user-facing message.
async function resolveImage(req, fields, { required }) {
    if (req.uploadError) throw new Error(req.uploadError);
    if (req.file) {
        if (!cloudinaryEnabled()) throw new Error("Image uploads aren't set up on this server. Paste an image URL instead.");
        const result = await uploadImage(req.file);
        return { image: result.secure_url, imageId: result.public_id };
    }
    if (fields.imageUrl) {
        if (!isHttpUrl(fields.imageUrl)) throw new Error("The image URL must start with http:// or https://.");
        return { image: fields.imageUrl, imageId: undefined };
    }
    if (required) throw new Error("Add a photo: upload one or paste an image URL.");
    return null;
}

// INDEX - list campgrounds, with search and pagination
router.get(
    "/",
    wrap(async (req, res) => {
        const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const filter = search ? { name: new RegExp(escapeRegex(search), "i") } : {};

        const [campgrounds, count] = await Promise.all([
            Campground.find(filter)
                .sort({ createdAt: -1 })
                .skip((page - 1) * PER_PAGE)
                .limit(PER_PAGE),
            Campground.countDocuments(filter),
        ]);

        res.render("campgrounds/index", {
            title: search ? `“${search}” · Campgrounds` : "Campgrounds",
            campgrounds,
            count,
            current: page,
            pages: Math.ceil(count / PER_PAGE),
            search,
            page: "campgrounds",
        });
    })
);

// NEW - form to create a campground
router.get("/new", middleware.isLoggedIn, (req, res) => {
    res.render("campgrounds/new", { title: "Add a campground", campground: {}, uploadsEnabled: cloudinaryEnabled() });
});

// CREATE - add a campground
router.post(
    "/",
    middleware.isLoggedIn,
    parseMultipart,
    wrap(async (req, res) => {
        const fields = campgroundFields(req.body);
        try {
            if (!fields.name) throw new Error("Give the campground a name.");
            const image = await resolveImage(req, fields, { required: true });
            const { imageUrl, ...data } = fields;
            const campground = await Campground.create({
                ...data,
                ...image,
                author: { id: req.user._id, username: req.user.username },
            });
            req.flash("success", `${campground.name} was added.`);
            res.redirect(`/campgrounds/${campground._id}`);
        } catch (err) {
            res.status(400).render("campgrounds/new", {
                title: "Add a campground",
                campground: fields,
                uploadsEnabled: cloudinaryEnabled(),
                error: [err.message],
            });
        }
    })
);

// SHOW - one campground
router.get(
    "/:id",
    wrap(async (req, res) => {
        const campground = await Campground.findById(req.params.id)
            .populate({ path: "comments", options: { sort: { createdAt: 1 } } })
            .populate({ path: "reviews", options: { sort: { createdAt: -1 } } });
        if (!campground) {
            req.flash("error", "Campground not found.");
            return res.redirect("/campgrounds");
        }
        const hasReviewed = Boolean(
            req.user && campground.reviews.some((review) => review.author.id && review.author.id.equals(req.user._id))
        );
        res.render("campgrounds/show", { title: campground.name, campground, hasReviewed });
    })
);

// EDIT - form to change a campground
router.get("/:id/edit", middleware.checkCampgroundOwnership, (req, res) => {
    res.render("campgrounds/edit", {
        title: `Edit ${req.campground.name}`,
        campground: req.campground,
        uploadsEnabled: cloudinaryEnabled(),
    });
});

// UPDATE - save changes
router.put(
    "/:id",
    middleware.checkCampgroundOwnership,
    parseMultipart,
    wrap(async (req, res) => {
        const campground = req.campground;
        const fields = campgroundFields(req.body);
        try {
            if (!fields.name) throw new Error("Give the campground a name.");
            const image = await resolveImage(req, fields, { required: false });
            if (image) {
                await destroyImage(campground.imageId);
                campground.image = image.image;
                campground.imageId = image.imageId;
            }
            const { imageUrl, ...data } = fields;
            Object.assign(campground, data);
            await campground.save();
            req.flash("success", "Campground updated.");
            res.redirect(`/campgrounds/${campground._id}`);
        } catch (err) {
            res.status(400).render("campgrounds/edit", {
                title: `Edit ${campground.name}`,
                campground: Object.assign(campground, { ...fields, image: campground.image }),
                uploadsEnabled: cloudinaryEnabled(),
                error: [err.message],
            });
        }
    })
);

// DESTROY - delete a campground and everything attached to it
router.delete(
    "/:id",
    middleware.checkCampgroundOwnership,
    wrap(async (req, res) => {
        const campground = req.campground;
        await Promise.all([
            destroyImage(campground.imageId),
            Comment.deleteMany({ _id: { $in: campground.comments } }),
            Review.deleteMany({ _id: { $in: campground.reviews } }),
        ]);
        await campground.deleteOne();
        req.flash("success", `${campground.name} was deleted.`);
        res.redirect("/campgrounds");
    })
);

module.exports = router;
