// Throwaway in-memory MongoDB for local development and tests.
// mongodb-memory-server is a devDependency, so only require this file from
// server.js / tests, never from the deployed app.
async function startMemoryMongo(dbName = "yelpcamp") {
    const { MongoMemoryServer } = require("mongodb-memory-server-core");
    // MongoDB 8.x needs the Visual C++ runtime on Windows; 7.0 runs without it.
    const version = process.env.MONGOMS_VERSION || (process.platform === "win32" ? "7.0.14" : undefined);
    const mongod = await MongoMemoryServer.create(version ? { binary: { version } } : {});
    return { mongod, uri: mongod.getUri(dbName) };
}

module.exports = { startMemoryMongo };
