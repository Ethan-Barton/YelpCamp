// Local development server: `npm run dev` (or `npm start`).
//
// Settings come from .env.local (preferred, never deployed) or .env.
// If DBURL isn't set, an in-memory MongoDB is started and filled with
// sample campgrounds so the site works with no setup at all.
require("dotenv").config({ path: [".env.local", ".env"], quiet: true });

async function main() {
    if (!process.env.DBURL) {
        const { MongoMemoryServer } = require("mongodb-memory-server-core");
        console.log("DBURL not set: starting a temporary in-memory MongoDB (first run downloads it)...");
        // 7.0 runs on Windows without the Visual C++ runtime that 8.x needs.
        const mongod = await MongoMemoryServer.create({ binary: { version: process.env.MONGOMS_VERSION || "7.0.14" } });
        process.env.DBURL = mongod.getUri("yelpcamp");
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
