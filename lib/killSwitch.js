// Billing kill switch: when a Cloud Billing budget reports that spending has
// passed the budget, unlink the billing account from this project. With no
// billing account Google stops all paid services, so charges stop growing.
//
// The site goes offline until billing is re-enabled. Data in MongoDB Atlas
// and Cloudinary is outside Google and is not affected. See README for setup.
//
// Talks to Google directly over HTTPS (metadata server for a token, Cloud
// Billing REST API) so it needs no extra dependencies and is easy to test.

const METADATA_TOKEN_URL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";
const BILLING_API = "https://cloudbilling.googleapis.com/v1";

async function getAccessToken(fetchImpl) {
    const res = await fetchImpl(METADATA_TOKEN_URL, { headers: { "Metadata-Flavor": "Google" } });
    if (!res.ok) throw new Error(`Could not get an access token from the metadata server (HTTP ${res.status}).`);
    const body = await res.json();
    return body.access_token;
}

async function billingApi(fetchImpl, token, method, path, body) {
    const res = await fetchImpl(`${BILLING_API}/${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`Cloud Billing API ${method} ${path} failed (HTTP ${res.status}): ${text}`);
    }
    return res.json();
}

/**
 * Handles one budget notification (the JSON Cloud Billing publishes to the
 * budget's Pub/Sub topic). Returns what it did, for logging and tests:
 *   "ignored"          - not a usable budget notification
 *   "under-budget"     - spending is within the budget
 *   "already-disabled" - billing was already off
 *   "dry-run"          - would have disabled billing (dryRun is on)
 *   "disabled"         - billing was unlinked from the project
 */
async function handleBudgetNotification(notification, { projectId, dryRun = false, fetchImpl = fetch, log = console } = {}) {
    if (!projectId) throw new Error("No project id: GCLOUD_PROJECT is not set.");

    const cost = Number(notification && notification.costAmount);
    const budget = Number(notification && notification.budgetAmount);
    if (!Number.isFinite(cost) || !Number.isFinite(budget)) {
        log.warn("Kill switch: message is not a budget notification, ignoring.", notification);
        return "ignored";
    }

    const currency = notification.currencyCode || "";
    if (cost <= budget) {
        log.info(`Kill switch: ${cost} ${currency} spent of ${budget} ${currency} budget. Nothing to do.`);
        return "under-budget";
    }

    const token = await getAccessToken(fetchImpl);
    const name = `projects/${projectId}`;
    const info = await billingApi(fetchImpl, token, "GET", `${name}/billingInfo`);
    if (!info.billingEnabled) {
        log.info(`Kill switch: billing is already disabled for ${projectId}.`);
        return "already-disabled";
    }

    if (dryRun) {
        log.warn(`Kill switch (dry run): ${cost} ${currency} is over the ${budget} ${currency} budget. Would disable billing for ${projectId}.`);
        return "dry-run";
    }

    log.error(`Kill switch: ${cost} ${currency} is over the ${budget} ${currency} budget. Disabling billing for ${projectId}.`);
    await billingApi(fetchImpl, token, "PUT", `${name}/billingInfo`, { billingAccountName: "" });
    log.error(`Kill switch: billing disabled for ${projectId}. Re-link a billing account in the console to bring the site back.`);
    return "disabled";
}

module.exports = { handleBudgetNotification };
