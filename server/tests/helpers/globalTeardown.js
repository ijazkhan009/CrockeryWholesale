const path = require("path");
const fs = require("fs");

// Cleans up the test database file after the whole suite finishes, so repeat
// runs always start from a known-empty schema via globalSetup, not leftovers.
// Best-effort: Prisma's SQLite connection can still hold the file open for a
// moment after the last test completes, so a locked file here must not fail
// the run (globalSetup deletes it again on the next run anyway).
module.exports = async function globalTeardown() {
  const serverRoot = path.resolve(__dirname, "..", "..");
  for (const suffix of ["", "-journal"]) {
    const file = path.join(serverRoot, "prisma", `test.db${suffix}`);
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch {
      // Ignore — see comment above.
    }
  }
};
