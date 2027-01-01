// Single Vercel serverless function handling every /api/* request — an
// explicit rewrite in vercel.json routes them all here, since Vercel's
// filesystem catch-all convention ([...path].js) only matched one path
// segment deep on this "Other" framework preset, not true nested paths
// like /api/auth/login. Vercel passes the original req.url through
// unmodified, so no route changes were needed in the Express app itself.
const app = require("../server/src/app");

module.exports = app;
