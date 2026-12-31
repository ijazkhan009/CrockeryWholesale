const prisma = require("../prismaClient");

// Current stock for a variant is never stored — it's always the sum of every
// movement ever recorded against it, optionally narrowed to one warehouse.
async function getVariantStock(variantId, warehouseId, tx = prisma) {
  const where = { variantId };
  if (warehouseId) where.warehouseId = warehouseId;
  const result = await tx.stockLedger.aggregate({ where, _sum: { changeQty: true } });
  return result._sum.changeQty ?? 0;
}

// Stock per variant, optionally narrowed to one warehouse — e.g. for the
// order form once a fulfilling warehouse is picked, stock shown must be
// that warehouse's, not the sum across every warehouse.
async function getStockForVariants(variantIds, warehouseId) {
  if (variantIds.length === 0) return {};
  const where = { variantId: { in: variantIds } };
  if (warehouseId) where.warehouseId = warehouseId;
  const rows = await prisma.stockLedger.groupBy({
    by: ["variantId"],
    where,
    _sum: { changeQty: true },
  });
  const byVariant = {};
  for (const id of variantIds) byVariant[id] = 0;
  for (const row of rows) byVariant[row.variantId] = row._sum.changeQty ?? 0;
  return byVariant;
}

// Records one stock movement. Pass a `tx` (a Prisma transaction client) when
// this needs to be atomic with other writes, e.g. order confirmation.
function recordMovement(data, tx = prisma) {
  return tx.stockLedger.create({ data });
}

// Products whose total stock (across all variants) has fallen at/below their
// reorderLevel. A reorderLevel of 0 means "never alert for this product".
async function listLowStock() {
  const products = await prisma.product.findMany({
    where: { isActive: true, reorderLevel: { gt: 0 } },
    include: { variants: { where: { isActive: true } } },
  });

  const results = [];
  for (const product of products) {
    const variantIds = product.variants.map((v) => v.id);
    const stockByVariant = await getStockForVariants(variantIds);
    const totalStock = Object.values(stockByVariant).reduce((sum, qty) => sum + qty, 0);
    if (totalStock <= product.reorderLevel) {
      results.push({
        productId: product.id,
        sku: product.sku,
        name: product.name,
        reorderLevel: product.reorderLevel,
        currentStock: totalStock,
      });
    }
  }
  return results;
}

module.exports = { getVariantStock, getStockForVariants, recordMovement, listLowStock };
