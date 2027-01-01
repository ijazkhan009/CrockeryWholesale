// TEMPORARY route: one-off corrections run from Vercel's own network path,
// since direct local connections to the Supabase pooler were intermittently
// TLS-resetting during setup. Admin-only. Remove this route (and this file)
// once no longer needed — it is not meant to stay in the deployed API.
const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const { fixNegativeStock } = require("../scripts/fixNegativeStock");

const router = express.Router();

router.post("/fix-negative-stock", requireAuth, requireRole("Admin"), async (req, res) => {
  try {
    const result = await fixNegativeStock();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
