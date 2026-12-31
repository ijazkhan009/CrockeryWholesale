const bcrypt = require("bcryptjs");
const request = require("supertest");
const app = require("../../src/app");
const prisma = require("../../src/prismaClient");

// Deletes every row from every table, in FK-dependency-safe order (children
// before parents). Called at the start of each test file so tests never leak
// state into each other despite sharing one SQLite file across the run.
async function resetDatabase() {
  await prisma.returnRecord.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.stockLedger.deleteMany();
  await prisma.priceListEntry.deleteMany();
  await prisma.productUnit.deleteMany();
  await prisma.productVariant.deleteMany();
  await prisma.product.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.customerGroup.deleteMany();
  await prisma.warehouse.deleteMany();
  await prisma.user.deleteMany();
}

// Baseline fixtures every test suite needs. This warehouse is just the
// default one tests build orders against — every order now carries its own
// warehouseId explicitly, so nothing is hardcoded to id 1 anymore, but
// pinning it keeps other fixtures (e.g. opening stock) simple to reason about.
async function seedBaseFixtures() {
  const warehouse = await prisma.warehouse.create({
    data: { id: 1, name: "Main Warehouse" },
  });

  const retailGroup = await prisma.customerGroup.create({ data: { name: "Retail Shop" } });
  const hotelGroup = await prisma.customerGroup.create({ data: { name: "Hotel/Restaurant" } });

  async function makeUser(username, password, role) {
    return prisma.user.create({
      data: { username, passwordHash: await bcrypt.hash(password, 4), role },
    });
  }

  await makeUser("test-admin", "password123", "Admin");
  await makeUser("test-sales", "password123", "Sales");
  await makeUser("test-warehouse", "password123", "Warehouse");

  return { warehouse, retailGroup, hotelGroup };
}

async function loginAs(username, password = "password123") {
  const res = await request(app).post("/api/auth/login").send({ username, password });
  if (res.status !== 200) {
    throw new Error(`Login failed for ${username}: ${JSON.stringify(res.body)}`);
  }
  return res.body.token;
}

// Creates a product (via the real API, as an Admin) with one variant, a
// Piece/Dozen unit pair, opening stock, and a price for the given customer
// group — everything an order test needs, in one call.
async function createPricedProduct(adminToken, { costPrice = 100, openingStock = 50, groupId, warehouseId = 1 }) {
  const createRes = await request(app)
    .post("/api/products")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      sku: `SKU-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      name: "Test Plate",
      category: "Plates",
      reorderLevel: 10,
      units: [
        { unitName: "Piece", conversionFactor: 1 },
        { unitName: "Dozen", conversionFactor: 12 },
      ],
      variants: [{ sku: `VAR-${Date.now()}-${Math.floor(Math.random() * 10000)}`, name: "Default", costPrice }],
    });
  if (createRes.status !== 201) {
    throw new Error(`Product creation failed: ${JSON.stringify(createRes.body)}`);
  }

  const product = createRes.body;
  const variant = product.variants[0];
  const pieceUnit = product.units.find((u) => u.unitName === "Piece");
  const dozenUnit = product.units.find((u) => u.unitName === "Dozen");

  await request(app)
    .put(`/api/products/variants/${variant.id}/price`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ customerGroupId: groupId, pricePerBaseUnit: costPrice * 1.4 });

  if (openingStock > 0) {
    await prisma.stockLedger.create({
      data: {
        variantId: variant.id,
        warehouseId,
        changeQty: openingStock,
        movementType: "Purchase",
        notes: "test fixture opening stock",
      },
    });
  }

  return { product, variant, pieceUnit, dozenUnit, pricePerBaseUnit: costPrice * 1.4 };
}

async function createWarehouse(adminToken, name = "Second Warehouse") {
  const res = await request(app)
    .post("/api/inventory/warehouses")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ name });
  if (res.status !== 201) {
    throw new Error(`Warehouse creation failed: ${JSON.stringify(res.body)}`);
  }
  return res.body;
}

async function createCustomer(adminToken, { groupId, creditLimit = 100000, name = "Test Customer" }) {
  const res = await request(app)
    .post("/api/customers")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ name, customerGroupId: groupId, creditLimit });
  if (res.status !== 201) {
    throw new Error(`Customer creation failed: ${JSON.stringify(res.body)}`);
  }
  return res.body;
}

module.exports = {
  resetDatabase,
  seedBaseFixtures,
  loginAs,
  createPricedProduct,
  createCustomer,
  createWarehouse,
  app,
  prisma,
};
