const express = require("express");
const { z } = require("zod");
const prisma = require("../prismaClient");
const { requireAuth, requireRole } = require("../middleware/auth");
const { getVariantStock, recordMovement, listLowStock } = require("../services/stockService");

const router = express.Router();

// GET /api/inventory/low-stock — products at or below their reorder level.
router.get("/low-stock", requireAuth, async (req, res) => {
  res.json(await listLowStock());
});

// GET /api/inventory/:variantId — current stock + full movement history for
// one variant, for the stock-card / audit view.
router.get("/:variantId", requireAuth, async (req, res) => {
  const variantId = Number(req.params.variantId);
  const [stock, movements] = await Promise.all([
    getVariantStock(variantId),
    prisma.stockLedger.findMany({
      where: { variantId },
      include: { warehouse: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  res.json({ variantId, stock, movements });
});

const movementSchema = z.object({
  variantId: z.number().int(),
  warehouseId: z.number().int(),
  quantity: z.number().int().positive(), // always given as a positive amount
  notes: z.string().optional(),
});

// POST /api/inventory/purchase — Admin + Warehouse. Stock coming in (new
// delivery from a manufacturer/importer).
router.post("/purchase", requireAuth, requireRole("Admin", "Warehouse"), async (req, res) => {
  const parsed = movementSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { variantId, warehouseId, quantity, notes } = parsed.data;
  const movement = await recordMovement({
    variantId,
    warehouseId,
    changeQty: quantity,
    movementType: "Purchase",
    notes,
    createdBy: req.user.username,
  });
  res.status(201).json(movement);
});

// POST /api/inventory/damage — Admin + Warehouse. Breakage/damage write-off;
// blocks the request if it would take stock negative.
router.post("/damage", requireAuth, requireRole("Admin", "Warehouse"), async (req, res) => {
  const parsed = movementSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { variantId, warehouseId, quantity, notes } = parsed.data;
  const currentStock = await getVariantStock(variantId, warehouseId);
  if (quantity > currentStock) {
    return res.status(409).json({ error: `Only ${currentStock} in stock at this warehouse.` });
  }

  const movement = await recordMovement({
    variantId,
    warehouseId,
    changeQty: -quantity,
    movementType: "Damage",
    notes,
    createdBy: req.user.username,
  });
  res.status(201).json(movement);
});

const adjustmentSchema = z.object({
  variantId: z.number().int(),
  warehouseId: z.number().int(),
  changeQty: z.number().int(), // signed — can correct up or down
  notes: z.string().min(1, "A reason is required for manual stock adjustments."),
});

// POST /api/inventory/adjustment — Admin only. A manual correction (e.g. a
// stock-take discrepancy), signed and always requires a reason.
router.post("/adjustment", requireAuth, requireRole("Admin"), async (req, res) => {
  const parsed = adjustmentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { variantId, warehouseId, changeQty, notes } = parsed.data;
  if (changeQty < 0) {
    const currentStock = await getVariantStock(variantId, warehouseId);
    if (-changeQty > currentStock) {
      return res.status(409).json({ error: `Only ${currentStock} in stock at this warehouse.` });
    }
  }

  const movement = await recordMovement({
    variantId,
    warehouseId,
    changeQty,
    movementType: "Adjustment",
    notes,
    createdBy: req.user.username,
  });
  res.status(201).json(movement);
});

router.get("/warehouses/all", requireAuth, async (req, res) => {
  res.json(await prisma.warehouse.findMany({ orderBy: { name: "asc" } }));
});

const createWarehouseSchema = z.object({
  name: z.string().min(1),
  address: z.string().optional(),
});

// POST /api/inventory/warehouses — Admin only.
router.post("/warehouses", requireAuth, requireRole("Admin"), async (req, res) => {
  const parsed = createWarehouseSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const warehouse = await prisma.warehouse.create({ data: parsed.data });
  res.status(201).json(warehouse);
});

module.exports = router;
