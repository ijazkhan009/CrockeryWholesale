// TEMPORARY route: triggers the one-off demo-data backfill (src/scripts/
// seedDemoData.js) from Vercel's own network path, since direct local
// connections to the Supabase pooler were intermittently TLS-resetting
// during setup. Admin-only, and the underlying script is itself guarded
// against running twice. Remove this route (and this file) once the demo
// data has been seeded — it is not meant to stay in the deployed API.
const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const { seedDemoData } = require("../scripts/seedDemoData");

const router = express.Router();

router.post("/seed-demo", requireAuth, requireRole("Admin"), async (req, res) => {
  try {
    const result = await seedDemoData();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
