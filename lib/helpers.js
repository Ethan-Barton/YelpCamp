// Small shared helpers used by routes and views.

// Wrap an async route handler so rejected promises reach Express's error handler.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Same-site "go back" target. Uses only the path of the Referer header so a
// link from another site can never bounce the user off-site.
function back(req, fallback = "/campgrounds") {
    const ref = req.get("Referrer");
    if (!ref) return fallback;
    try {
        const url = new URL(ref);
        return url.pathname + url.search;
    } catch {
        return fallback;
    }
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const UNITS = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
];

// "3 days ago", "last month", "just now"
function timeAgo(date) {
    if (!date) return "";
    const seconds = (new Date(date).getTime() - Date.now()) / 1000;
    for (const [unit, size] of UNITS) {
        if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
    }
    return "just now";
}

function formatDate(date) {
    if (!date) return "";
    return new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatPrice(price) {
    const n = Number(price);
    if (!Number.isFinite(n)) return price || "";
    return n % 1 === 0 ? String(n) : n.toFixed(2);
}

// True when the user may edit or delete something written by authorId.
function canEdit(user, authorId) {
    if (!user) return false;
    if (user.isAdmin) return true;
    return Boolean(authorId && authorId.equals && authorId.equals(user._id));
}

function escapeRegex(text) {
    return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&");
}

function isHttpUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:";
    } catch {
        return false;
    }
}

module.exports = { wrap, back, timeAgo, formatDate, formatPrice, canEdit, escapeRegex, isHttpUrl };
