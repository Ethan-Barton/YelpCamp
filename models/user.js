const mongoose = require("mongoose");
const passportLocalMongoose = require("passport-local-mongoose").default;

const DEFAULT_AVATAR = "/images/avatar.svg";

const UserSchema = new mongoose.Schema({
    username: { type: String, unique: true, required: true, trim: true },
    avatar: { type: String, default: DEFAULT_AVATAR },
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    email: { type: String, unique: true, required: true, trim: true },
    resetPasswordToken: String,
    resetPasswordExpires: Date,
    isAdmin: { type: Boolean, default: false },
});

// Old accounts still point at a hot-linked image that no longer loads.
UserSchema.virtual("avatarUrl").get(function () {
    if (!this.avatar || this.avatar.includes("images.macrumors.com")) return DEFAULT_AVATAR;
    return this.avatar;
});

UserSchema.plugin(passportLocalMongoose);

module.exports = mongoose.model("User", UserSchema);
