module.exports = {
  testEnvironment: "node",
  setupFiles: ["<rootDir>/tests/helpers/env.js"],
  globalSetup: "<rootDir>/tests/helpers/globalSetup.js",
  globalTeardown: "<rootDir>/tests/helpers/globalTeardown.js",
  // Generous timeout: tests now hit a real remote Postgres (network round-trips
  // per query) instead of a local SQLite file, so per-test latency is much higher.
  testTimeout: 60000,
};
