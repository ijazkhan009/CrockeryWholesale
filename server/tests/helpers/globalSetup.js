const path = require("path");
const fs = require("fs");
const { execSync } = require("child_process");

// Runs once before any test file. Builds a fresh test database by applying
// every real migration (migrate deploy, not migrate dev — no shadow DB, no
// prompts), so tests run against the exact same schema production would get,
// never against the developer's own dev.db.
module.exports = async function globalSetup() {
  const serverRoot = path.resolve(__dirname, "..", "..");
  const testDbPath = path.join(serverRoot, "prisma", "test.db");

  for (const file of [testDbPath, `${testDbPath}-journal`]) {
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch {
      // A leftover lock from an interrupted previous run — migrate deploy
      // below will still reuse/recreate the file as needed.
    }
  }

  execSync("npx prisma migrate deploy", {
    cwd: serverRoot,
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
  });
};
