module.exports = {
  testEnvironment: "node",
  setupFiles: ["<rootDir>/tests/helpers/env.js"],
  globalSetup: "<rootDir>/tests/helpers/globalSetup.js",
  globalTeardown: "<rootDir>/tests/helpers/globalTeardown.js",
  testTimeout: 15000,
};
