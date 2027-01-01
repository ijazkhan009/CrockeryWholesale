const { PrismaClient } = require("@prisma/client");
const { testDirectUrl } = require("./testDbUrl");

// Drops the test schema after the whole suite finishes, so repeat runs
// always start from a known-empty schema via globalSetup, not leftovers.
// Best-effort: never fails the run (globalSetup drops it again next time anyway).
module.exports = async function globalTeardown() {
  const client = new PrismaClient({ datasources: { db: { url: testDirectUrl } } });
  try {
    await client.$executeRawUnsafe('DROP SCHEMA IF EXISTS "crockery_test" CASCADE');
  } catch {
    // Ignore — see comment above.
  } finally {
    await client.$disconnect();
  }
};
