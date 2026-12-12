// Tests the billing kill switch against a fake metadata server and Cloud
// Billing API, so nothing real is ever called.
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { handleBudgetNotification } = require("../lib/killSwitch");

const quietLog = { info() {}, warn() {}, error() {} };

// Records every request and answers like Google would.
function fakeGoogle({ billingEnabled = true, failUpdate = false } = {}) {
    const calls = [];
    const json = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
    const fetchImpl = async (url, options = {}) => {
        const method = options.method || "GET";
        calls.push({ url, method, headers: options.headers, body: options.body && JSON.parse(options.body) });
        if (url.includes("metadata.google.internal")) return json(200, { access_token: "fake-token" });
        if (url.endsWith("/billingInfo") && method === "GET") return json(200, { billingEnabled, billingAccountName: "billingAccounts/123" });
        if (url.endsWith("/billingInfo") && method === "PUT") {
            return failUpdate ? json(403, { error: { message: "permission denied" } }) : json(200, { billingEnabled: false });
        }
        return json(404, {});
    };
    return { fetchImpl, calls };
}

const run = (notification, google, extra = {}) =>
    handleBudgetNotification(notification, { projectId: "yelpcamp-demo", fetchImpl: google.fetchImpl, log: quietLog, ...extra });

describe("billing kill switch", () => {
    it("does nothing while spending is within the budget", async () => {
        const google = fakeGoogle();
        assert.equal(await run({ costAmount: 3.2, budgetAmount: 5, currencyCode: "USD" }, google), "under-budget");
        assert.equal(await run({ costAmount: 5, budgetAmount: 5 }, google), "under-budget");
        assert.equal(google.calls.length, 0);
    });

    it("disables billing once spending passes the budget", async () => {
        const google = fakeGoogle();
        assert.equal(await run({ costAmount: 5.01, budgetAmount: 5, currencyCode: "USD" }, google), "disabled");

        const update = google.calls.find((c) => c.method === "PUT");
        assert.equal(update.url, "https://cloudbilling.googleapis.com/v1/projects/yelpcamp-demo/billingInfo");
        assert.deepEqual(update.body, { billingAccountName: "" });
        assert.equal(update.headers.Authorization, "Bearer fake-token");
    });

    it("only logs in dry-run mode", async () => {
        const google = fakeGoogle();
        assert.equal(await run({ costAmount: 9, budgetAmount: 5 }, google, { dryRun: true }), "dry-run");
        assert.ok(!google.calls.some((c) => c.method === "PUT"));
    });

    it("leaves billing alone when it is already disabled", async () => {
        const google = fakeGoogle({ billingEnabled: false });
        assert.equal(await run({ costAmount: 9, budgetAmount: 5 }, google), "already-disabled");
        assert.ok(!google.calls.some((c) => c.method === "PUT"));
    });

    it("ignores messages that aren't budget notifications", async () => {
        const google = fakeGoogle();
        assert.equal(await run({ hello: "world" }, google), "ignored");
        assert.equal(await run(undefined, google), "ignored");
        assert.equal(google.calls.length, 0);
    });

    it("reports a failed API call instead of failing silently", async () => {
        const google = fakeGoogle({ failUpdate: true });
        await assert.rejects(run({ costAmount: 9, budgetAmount: 5 }, google), /HTTP 403/);
    });

    it("refuses to run without a project id", async () => {
        await assert.rejects(handleBudgetNotification({ costAmount: 9, budgetAmount: 5 }, { log: quietLog }), /GCLOUD_PROJECT/);
    });
});
