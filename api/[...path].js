// Catch-all Vercel serverless function: matches every /api/* request and
// hands it straight to the existing Express app (which already expects
// paths like /api/auth/login — Vercel passes the original req.url through
// unmodified, so no route changes were needed in the Express app itself).
const app = require("../server/src/app");

module.exports = app;
