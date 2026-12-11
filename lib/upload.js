// Multipart form parsing + Cloudinary image storage.
//
// Cloud Functions (which Firebase Hosting rewrites to) reads the whole request
// body before our code runs and leaves it on req.rawBody, so stream-based
// parsers like multer never see any data there. This middleware feeds busboy
// from req.rawBody when it exists and from the request stream otherwise, so the
// same code works locally and on Firebase.
const Busboy = require("busboy");
const { v2: cloudinary } = require("cloudinary");

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = /^image\/(jpeg|png|gif|webp|avif)$/;

// Supports flat names ("name") and one level of nesting ("campground[name]").
function setField(target, name, value) {
    const match = /^([^[\]]+)\[([^[\]]+)\]$/.exec(name);
    if (!match) {
        target[name] = value;
        return;
    }
    const [, outer, inner] = match;
    if (typeof target[outer] !== "object" || target[outer] === null) target[outer] = {};
    target[outer][inner] = value;
}

function parseMultipart(req, res, next) {
    if (!req.is("multipart/form-data")) return next();

    let bb;
    try {
        bb = Busboy({ headers: req.headers, limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 50 } });
    } catch (err) {
        return next(err);
    }

    const fields = {};
    let file = null;
    let uploadError = null;

    bb.on("field", (name, value) => setField(fields, name, value));

    bb.on("file", (name, stream, info) => {
        // An empty <input type="file"> still sends a part with no filename.
        if (!info.filename) return stream.resume();
        if (!IMAGE_TYPES.test(info.mimeType)) {
            uploadError = "Only JPG, PNG, GIF, WebP or AVIF images can be uploaded.";
            return stream.resume();
        }
        const chunks = [];
        stream.on("data", (chunk) => chunks.push(chunk));
        stream.on("limit", () => {
            uploadError = "Images must be 8 MB or smaller.";
        });
        stream.on("end", () => {
            if (!uploadError) {
                file = { fieldname: name, originalname: info.filename, mimetype: info.mimeType, buffer: Buffer.concat(chunks) };
            }
        });
    });

    bb.on("error", next);
    bb.on("close", () => {
        req.body = fields;
        req.file = file;
        req.uploadError = uploadError;
        next();
    });

    if (req.rawBody) bb.end(req.rawBody);
    else req.pipe(bb);
}

let configured = null;
function cloudinaryEnabled() {
    if (configured !== null) return configured;
    if (process.env.CLOUDINARY_URL) {
        configured = true; // the SDK reads CLOUDINARY_URL itself
    } else if (process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
        cloudinary.config({
            cloud_name: process.env.CLOUDINARY_CLOUD_NAME || "itzbige",
            api_key: process.env.CLOUDINARY_API_KEY,
            api_secret: process.env.CLOUDINARY_API_SECRET,
            secure: true,
        });
        configured = true;
    } else {
        configured = false;
    }
    return configured;
}

function uploadImage(file) {
    return new Promise((resolve, reject) => {
        cloudinary.uploader
            .upload_stream({ folder: "yelpcamp", resource_type: "image" }, (err, result) => (err ? reject(err) : resolve(result)))
            .end(file.buffer);
    });
}

async function destroyImage(imageId) {
    if (!imageId || !cloudinaryEnabled()) return;
    try {
        await cloudinary.uploader.destroy(imageId);
    } catch (err) {
        console.warn("Could not delete Cloudinary image", imageId, err.message);
    }
}

module.exports = { parseMultipart, cloudinaryEnabled, uploadImage, destroyImage };
