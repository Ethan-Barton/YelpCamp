// The multipart parser must work both locally (request stream) and on Cloud
// Functions, where the body has already been read into req.rawBody.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");
const { parseMultipart } = require("../lib/upload");

function echoApp({ cloudFunctions }) {
    const app = express();
    if (cloudFunctions) {
        // Same as the Functions Framework: read the whole body up front.
        app.use(express.raw({ type: "*/*", limit: "32mb", verify: (req, _res, buf) => (req.rawBody = buf) }));
    }
    app.post("/", parseMultipart, (req, res) => {
        res.json({
            body: req.body,
            file: req.file && { name: req.file.originalname, type: req.file.mimetype, bytes: req.file.buffer.length },
            error: req.uploadError,
        });
    });
    return app;
}

for (const cloudFunctions of [false, true]) {
    describe(`parseMultipart (${cloudFunctions ? "Cloud Functions rawBody" : "streamed request"})`, () => {
        const app = echoApp({ cloudFunctions });

        it("parses nested fields and an image", async () => {
            const res = await request(app)
                .post("/")
                .field("campground[name]", "Pine Flat")
                .field("campground[price]", "12")
                .field("plain", "value")
                .attach("image", Buffer.alloc(2048, 1), { filename: "photo.png", contentType: "image/png" })
                .expect(200);
            assert.deepEqual(res.body.body, { campground: { name: "Pine Flat", price: "12" }, plain: "value" });
            assert.deepEqual(res.body.file, { name: "photo.png", type: "image/png", bytes: 2048 });
            assert.equal(res.body.error, null);
        });

        it("rejects files that aren't images", async () => {
            const res = await request(app)
                .post("/")
                .attach("image", Buffer.from("hello"), { filename: "notes.txt", contentType: "text/plain" })
                .expect(200);
            assert.equal(res.body.file, null);
            assert.match(res.body.error, /Only JPG, PNG/);
        });

        it("rejects images over 8 MB", async () => {
            const res = await request(app)
                .post("/")
                .attach("image", Buffer.alloc(8 * 1024 * 1024 + 1), { filename: "huge.jpg", contentType: "image/jpeg" })
                .expect(200);
            assert.equal(res.body.file, null);
            assert.match(res.body.error, /8 MB/);
        });

        it("ignores an empty file input", async () => {
            const res = await request(app)
                .post("/")
                .field("campground[name]", "No Photo")
                .attach("image", Buffer.alloc(0), { filename: "", contentType: "application/octet-stream" })
                .expect(200);
            assert.equal(res.body.file, null);
            assert.equal(res.body.error, null);
        });
    });
}

describe("parseMultipart with other content types", () => {
    it("leaves non-multipart requests alone", async () => {
        const app = express();
        app.use(express.urlencoded({ extended: true }));
        app.post("/", parseMultipart, (req, res) => res.json(req.body));
        const res = await request(app).post("/").type("form").send("campground[name]=Form").expect(200);
        assert.deepEqual(res.body, { campground: { name: "Form" } });
    });
});
