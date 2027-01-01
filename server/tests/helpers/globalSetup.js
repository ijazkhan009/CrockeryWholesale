const path = require("path");
const { execSync } = require("child_process");
const { PrismaClient } = require("@prisma/client");
const { testDatabaseUrl, testDirectUrl } = require("./testDbUrl");

// The Supabase pooler occasionally drops the first connection attempt after
// a period of idleness (raw TCP connects fine — this is above that layer),
// so every real DB call here gets a few retries rather than failing the
// whole run over a one-off blip.
async function withRetry(fn, attempts = 4, delayMs = 2000) {
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i === attempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

// Runs once before any test file. Drops and recreates the "crockery_test"
// Postgres schema, then builds it fresh by applying every real migration
// (migrate deploy, not migrate dev — no shadow DB, no prompts), so tests run
// against the exact same schema production would get, never against dev data.
module.exports = async function globalSetup() {
  const serverRoot = path.resolve(__dirname, "..", "..");

  await withRetry(async () => {
    const client = new PrismaClient({ datasources: { db: { url: testDirectUrl } } });
    try {
      await client.$executeRawUnsafe('DROP SCHEMA IF EXISTS "crockery_test" CASCADE');
    } finally {
      await client.$disconnect();
    }
  });

  await withRetry(() =>
    execSync("npx prisma migrate deploy", {
      cwd: serverRoot,
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: testDatabaseUrl, DIRECT_URL: testDirectUrl },
    })
  );
};
