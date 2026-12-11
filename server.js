// Local development server: `npm run dev` (or `npm start`).
//
// Settings come from .env.local (preferred, never deployed) or .env.
// If DBURL isn't set, an in-memory MongoDB is started and filled with
// sample campgrounds so the site works with no setup at all.
require("dotenv").config({ path: [".env.local", ".env"], quiet: true });

async function main() {
    if (!process.env.DBURL) {
        console.log("DBURL not set: starting a temporary in-memory MongoDB (first run downloads it)...");
        const { uri } = await require("./lib/memoryMongo").startMemoryMongo("yelpcamp");
        process.env.DBURL = uri;
        process.env.SEED_DEMO = process.env.SEED_DEMO || "true";
    }

    const { createApp } = require("./app");
    const app = createApp();

    if (process.env.SEED_DEMO === "true") {
        await require("./seeds")();
    }

    const port = Number(process.env.PORT) || 3000;
    app.listen(port, () => console.log(`YelpCamp is running at http://localhost:${port}`));
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
