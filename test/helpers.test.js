const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { Types } = require("mongoose");
const { back, timeAgo, formatPrice, canEdit, escapeRegex, isHttpUrl } = require("../lib/helpers");

const fakeReq = (referrer) => ({ get: (name) => (name === "Referrer" ? referrer : undefined) });

describe("back()", () => {
    it("returns the referring page's path", () => {
        assert.equal(back(fakeReq("http://localhost:3000/campgrounds/abc?page=2")), "/campgrounds/abc?page=2");
    });

    it("never redirects to another site", () => {
        assert.equal(back(fakeReq("https://evil.example/phish")), "/phish");
    });

    it("falls back when there is no usable referrer", () => {
        assert.equal(back(fakeReq(undefined)), "/campgrounds");
        assert.equal(back(fakeReq("not a url"), "/home"), "/home");
    });
});

describe("timeAgo()", () => {
    it("describes recent and older dates", () => {
        assert.equal(timeAgo(new Date()), "just now");
        assert.equal(timeAgo(new Date(Date.now() - 3 * 86400000)), "3 days ago");
        assert.equal(timeAgo(new Date(Date.now() - 2 * 3600000)), "2 hours ago");
    });

    it("returns an empty string for missing dates", () => {
        assert.equal(timeAgo(undefined), "");
    });
});

describe("formatPrice()", () => {
    it("drops .00 and keeps cents", () => {
        assert.equal(formatPrice("24"), "24");
        assert.equal(formatPrice("24.00"), "24");
        assert.equal(formatPrice("21.5"), "21.50");
    });

    it("passes through values that aren't numbers", () => {
        assert.equal(formatPrice("free"), "free");
        assert.equal(formatPrice(undefined), "");
    });
});

describe("canEdit()", () => {
    const author = new Types.ObjectId();
    const other = new Types.ObjectId();

    it("allows the author and admins", () => {
        assert.equal(canEdit({ _id: author }, author), true);
        assert.equal(canEdit({ _id: other, isAdmin: true }, author), true);
    });

    it("refuses other users and visitors", () => {
        assert.equal(canEdit({ _id: other }, author), false);
        assert.equal(canEdit(undefined, author), false);
        assert.equal(canEdit({ _id: other }, undefined), false);
    });
});

describe("escapeRegex()", () => {
    it("makes user input safe to use in a RegExp", () => {
        const input = "a.b*(c)[d]";
        assert.ok(new RegExp(escapeRegex(input)).test("xx a.b*(c)[d] yy"));
        assert.ok(!new RegExp(escapeRegex("a.b")).test("axb"));
    });
});

describe("isHttpUrl()", () => {
    it("accepts http and https URLs only", () => {
        assert.equal(isHttpUrl("https://example.com/a.jpg"), true);
        assert.equal(isHttpUrl("http://example.com"), true);
        assert.equal(isHttpUrl("javascript:alert(1)"), false);
        assert.equal(isHttpUrl("ftp://example.com"), false);
        assert.equal(isHttpUrl("example.com"), false);
    });
});
