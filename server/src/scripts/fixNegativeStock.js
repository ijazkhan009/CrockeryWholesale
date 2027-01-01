// One-off correction for a bug in the original seedDemoData.js run: its
// stock-clamping logic rounded UP to at least one full unit (e.g. one
// Carton = 48 base units) even when less than a full unit's worth of base
// stock remained, which could oversell a variant into negative stock.
// Tops up any variant currently below 0 back to a small positive buffer via
// a tagged "Adjustment" movement (a real stocktake correction, same concept
// the app already models) — purely additive, safe to call repeatedly.
const prisma = require("../prismaClient");

const DEMO_TAG = "[DEMO]";
const TARGET_BUFFER = 50; // bring a negative variant back up to this many base units

async function fixNegativeStock(warehouseId = 1) {
  const variants = await prisma.productVariant.findMany();
  const fixes = [];

  for (const variant of variants) {
    const agg = await prisma.stockLedger.aggregate({
      where: { variantId: variant.id, warehouseId },
      _sum: { changeQty: true },
    });
    const current = agg._sum.changeQty ?? 0;
    if (current < 0) {
      const topUp = TARGET_BUFFER - current;
      await prisma.stockLedger.create({
        data: {
          variantId: variant.id,
          warehouseId,
          changeQty: topUp,
          movementType: "Adjustment",
          notes: `${DEMO_TAG} Correction — a rounding bug in the demo-data generator oversold this variant`,
          createdBy: "admin",
        },
      });
      fixes.push({ variantId: variant.id, sku: variant.sku, wasAt: current, nowAt: current + topUp });
    }
  }

  return { fixed: fixes.length, fixes };
}

module.exports = { fixNegativeStock };
