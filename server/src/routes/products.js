const express = require("express");
const { z } = require("zod");
const prisma = require("../prismaClient");
const { requireAuth, requireRole } = require("../middleware/auth");
const { getStockForVariants } = require("../services/stockService");

const router = express.Router();

// GET /api/products — catalog list with variants, units, and live stock per
// variant, for both the admin panel and the (future) customer ordering portal.
// An optional ?warehouseId= narrows the returned stock to just that
// warehouse (used by the order form once a fulfilling warehouse is chosen);
// omitted, stock is the sum across every warehouse, as before.
router.get("/", requireAuth, async (req, res) => {
  const warehouseId = req.query.warehouseId ? Number(req.query.warehouseId) : undefined;

  const products = await prisma.product.findMany({
    where: { isActive: true },
    include: { variants: { where: { isActive: true } }, units: true },
    orderBy: { name: "asc" },
  });

  const allVariantIds = products.flatMap((p) => p.variants.map((v) => v.id));
  const stockByVariant = await getStockForVariants(allVariantIds, warehouseId);

  const withStock = products.map((p) => ({
    ...p,
    variants: p.variants.map((v) => ({ ...v, stock: stockByVariant[v.id] ?? 0 })),
  }));

  res.json(withStock);
});

// GET /api/products/:id — full detail including each variant's price list
// (one row per customer group) and live stock, for the product edit screen.
router.get("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      units: true,
      variants: {
        include: { priceList: { include: { customerGroup: true } } },
      },
    },
  });
  if (!product) return res.status(404).json({ error: "Product not found." });

  const variantIds = product.variants.map((v) => v.id);
  const stockByVariant = await getStockForVariants(variantIds);

  res.json({
    ...product,
    variants: product.variants.map((v) => ({ ...v, stock: stockByVariant[v.id] ?? 0 })),
  });
});

const unitSchema = z.object({
  unitName: z.string().min(1),
  conversionFactor: z.number().int().positive(),
});

const variantSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  costPrice: z.number().nonnegative(),
});

const createProductSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  category: z.string().optional(),
  baseUnit: z.string().min(1).default("Piece"),
  reorderLevel: z.number().int().nonnegative().default(0),
  units: z.array(unitSchema).min(1),
  variants: z.array(variantSchema).min(1),
});

// POST /api/products — Admin only. Creates a product with its units of
// measure and at least one variant in a single transaction.
router.post("/", requireAuth, requireRole("Admin"), async (req, res) => {
  const parsed = createProductSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const { sku, name, category, baseUnit, reorderLevel, units, variants } = parsed.data;

  const product = await prisma.product.create({
    data: {
      sku,
      name,
      category,
      baseUnit,
      reorderLevel,
      units: { create: units },
      variants: { create: variants },
    },
    include: { units: true, variants: true },
  });

  res.status(201).json(product);
});

const updateProductSchema = z.object({
  name: z.string().min(1).optional(),
  category: z.string().optional(),
  reorderLevel: z.number().int().nonnegative().optional(),
  isActive: z.boolean().optional(),
});

// PUT /api/products/:id — Admin only. Basic field updates; units/variants are
// managed via their own sub-resources since changing them affects pricing/stock.
router.put("/:id", requireAuth, requireRole("Admin"), async (req, res) => {
  const id = Number(req.params.id);
  const parsed = updateProductSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const product = await prisma.product
    .update({ where: { id }, data: parsed.data })
    .catch(() => null);
  if (!product) return res.status(404).json({ error: "Product not found." });

  res.json(product);
});

const setPriceSchema = z.object({
  customerGroupId: z.number().int(),
  pricePerBaseUnit: z.number().nonnegative(),
});

// PUT /api/products/variants/:variantId/price — Admin only. Upserts this
// variant's price for one customer group.
router.put(
  "/variants/:variantId/price",
  requireAuth,
  requireRole("Admin"),
  async (req, res) => {
    const variantId = Number(req.params.variantId);
    const parsed = setPriceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const { customerGroupId, pricePerBaseUnit } = parsed.data;
    const entry = await prisma.priceListEntry.upsert({
      where: { variantId_customerGroupId: { variantId, customerGroupId } },
      update: { pricePerBaseUnit },
      create: { variantId, customerGroupId, pricePerBaseUnit },
    });

    res.json(entry);
  }
);

module.exports = router;
