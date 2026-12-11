const mongoose = require("mongoose");

const reviewSchema = new mongoose.Schema(
    {
        rating: {
            type: Number,
            required: "Please provide a rating (1-5 stars).",
            min: 1,
            max: 5,
            validate: { validator: Number.isInteger, message: "{VALUE} is not an integer value" },
        },
        text: { type: String, trim: true },
        author: {
            id: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
            username: String,
        },
        campground: { type: mongoose.Schema.Types.ObjectId, ref: "Campground" },
    },
    // adds createdAt and updatedAt
    { timestamps: true }
);

module.exports = mongoose.model("Review", reviewSchema);
