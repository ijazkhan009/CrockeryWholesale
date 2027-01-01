// Loaded by Jest (setupFiles) before each test file's own modules are
// required, so every test run talks to a dedicated test schema and never
// touches the real dev/prod data — same mechanism globalSetup.js uses to
// migrate it.
const { testDatabaseUrl, testDirectUrl } = require("./testDbUrl");
process.env.DATABASE_URL = testDatabaseUrl;
process.env.DIRECT_URL = testDirectUrl;
process.env.JWT_SECRET = "test-secret";
process.env.NODE_ENV = "test";
