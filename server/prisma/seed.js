const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function upsertUser(username, password, role) {
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.upsert({
    where: { username },
    update: {},
    create: { username, passwordHash, role },
  });
}

async function seedProduct({ sku, name, category, reorderLevel, units, variants, openingStock }, warehouseId) {
  let product = await prisma.product.findUnique({ where: { sku } });
  if (!product) {
    product = await prisma.product.create({
      data: { sku, name, category, reorderLevel, units: { create: units }, variants: { create: variants } },
    });
  } else if (product.reorderLevel !== reorderLevel) {
    product = await prisma.product.update({ where: { id: product.id }, data: { reorderLevel } });
  }

  const savedVariants = await prisma.productVariant.findMany({ where: { productId: product.id } });
  for (const variant of savedVariants) {
    const existingStock = await prisma.stockLedger.findFirst({ where: { variantId: variant.id } });
    if (!existingStock && openingStock > 0) {
      await prisma.stockLedger.create({
        data: {
          variantId: variant.id,
          warehouseId,
          changeQty: openingStock,
          movementType: "Purchase",
          notes: "Initial seed stock",
        },
      });
    }
  }
  return { product, variants: savedVariants };
}

async function main() {
  await upsertUser("admin", "admin123", "Admin");
  await upsertUser("sales1", "sales123", "Sales");
  await upsertUser("warehouse1", "warehouse123", "Warehouse");

  const retailGroup = await prisma.customerGroup.upsert({
    where: { name: "Retail Shop" },
    update: {},
    create: { name: "Retail Shop" },
  });
  const hotelGroup = await prisma.customerGroup.upsert({
    where: { name: "Hotel/Restaurant" },
    update: {},
    create: { name: "Hotel/Restaurant" },
  });
  const dealerGroup = await prisma.customerGroup.upsert({
    where: { name: "Sub-Dealer" },
    update: {},
    create: { name: "Sub-Dealer" },
  });
  const groupMultipliers = [
    [retailGroup, 1.4],
    [hotelGroup, 1.3],
    [dealerGroup, 1.15],
  ];

  const warehouse = await prisma.warehouse.upsert({
    where: { id: 1 },
    update: {},
    create: { name: "Main Warehouse", address: "Lahore" },
  });

  const { variants: plateVariants } = await seedProduct(
    {
      sku: "PLT-001",
      name: "Dinner Plate 10-inch",
      category: "Plates",
      reorderLevel: 100,
      units: [
        { unitName: "Piece", conversionFactor: 1 },
        { unitName: "Dozen", conversionFactor: 12 },
        { unitName: "Carton", conversionFactor: 48 },
      ],
      variants: [
        { sku: "PLT-001-WHT", name: "Plain White", costPrice: 80 },
        { sku: "PLT-001-BLU", name: "Blue Floral", costPrice: 95 },
      ],
      openingStock: 500,
    },
    warehouse.id
  );

  const { variants: cupVariants } = await seedProduct(
    {
      sku: "CUP-002",
      name: "Tea Cup & Saucer Set",
      category: "Cups",
      reorderLevel: 60,
      units: [
        { unitName: "Set", conversionFactor: 1 },
        { unitName: "Dozen", conversionFactor: 12 },
      ],
      variants: [{ sku: "CUP-002-GLD", name: "Gold Rim", costPrice: 150 }],
      openingStock: 40, // deliberately below its reorderLevel of 60, to exercise the low-stock report
    },
    warehouse.id
  );

  for (const variant of [...plateVariants, ...cupVariants]) {
    for (const [group, multiplier] of groupMultipliers) {
      await prisma.priceListEntry.upsert({
        where: { variantId_customerGroupId: { variantId: variant.id, customerGroupId: group.id } },
        update: {},
        create: {
          variantId: variant.id,
          customerGroupId: group.id,
          pricePerBaseUnit: Number(variant.costPrice) * multiplier,
        },
      });
    }
  }

  await prisma.customer.upsert({
    where: { id: 1 },
    update: {},
    create: {
      name: "Al-Karam Crockery House",
      phone: "03001234567",
      address: "Anarkali Bazaar, Lahore",
      customerGroupId: retailGroup.id,
      creditLimit: 50000,
    },
  });

  await prisma.customer.upsert({
    where: { id: 2 },
    update: {},
    create: {
      name: "Pearl Continental Hotel",
      phone: "0429876543",
      address: "Mall Road, Lahore",
      customerGroupId: hotelGroup.id,
      creditLimit: 200000,
    },
  });

  // Shared account for anyone with no account of their own — priced at the
  // Retail Shop rate, with a credit limit high enough to never block an
  // order (its balance is auto-settled back to 0 on every confirmation
  // anyway; the limit is just a safety net, not a real credit line).
  await prisma.customer.upsert({
    where: { id: 3 },
    update: { isWalkIn: true },
    create: {
      name: "Walk-in / Cash Customer",
      customerGroupId: retailGroup.id,
      creditLimit: 99999999,
      isWalkIn: true,
    },
  });

  console.log("Seed complete.");
  console.log("Logins: admin/admin123 (Admin), sales1/sales123 (Sales), warehouse1/warehouse123 (Warehouse).");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
