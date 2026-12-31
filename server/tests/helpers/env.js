// Loaded by Jest (setupFiles) before each test file's own modules are
// required, so every test run talks to a dedicated test database and never
// touches the real dev.db — same mechanism globalSetup.js uses to migrate it.
process.env.DATABASE_URL = "file:./test.db";
process.env.JWT_SECRET = "test-secret";
process.env.NODE_ENV = "test";
