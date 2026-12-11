const mongoose = require("mongoose");

const campgroundSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },
    price: String,
    address: String,
    contactEmail: String,
    contactNumber: String,
    image: String,
    imageId: String,
    description: String,
    createdAt: { type: Date, default: Date.now },
    author: {
        id: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        username: String,
    },
    comments: [{ type: mongoose.Schema.Types.ObjectId, ref: "Comment" }],
    reviews: [{ type: mongoose.Schema.Types.ObjectId, ref: "Review" }],
    rating: { type: Number, default: 0 },
});

module.exports = mongoose.model("Campground", campgroundSchema);
