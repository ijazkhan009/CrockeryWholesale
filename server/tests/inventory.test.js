const request = require("supertest");
const {
  app,
  resetDatabase,
  seedBaseFixtures,
  loginAs,
  createPricedProduct,
} = require("./helpers/fixtures");

let adminToken, warehouseToken, retailGroupId, warehouseId;

beforeEach(async () => {
  await resetDatabase();
  const { retailGroup, warehouse } = await seedBaseFixtures();
  retailGroupId = retailGroup.id;
  warehouseId = warehouse.id;
  adminToken = await loginAs("test-admin");
  warehouseToken = await loginAs("test-warehouse");
});

describe("POST /api/inventory/purchase", () => {
  test("increases stock for the variant", async () => {
    const { variant } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 0 });

    const res = await request(app)
      .post("/api/inventory/purchase")
      .set("Authorization", `Bearer ${warehouseToken}`)
      .send({ variantId: variant.id, warehouseId, quantity: 30, notes: "delivery" });

    expect(res.status).toBe(201);

    const detail = await request(app).get(`/api/inventory/${variant.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(detail.body.stock).toBe(30);
  });
});

describe("POST /api/inventory/damage", () => {
  test("decreases stock and records a Damage movement", async () => {
    const { variant } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 20 });

    const res = await request(app)
      .post("/api/inventory/damage")
      .set("Authorization", `Bearer ${warehouseToken}`)
      .send({ variantId: variant.id, warehouseId, quantity: 5, notes: "broken in transit" });

    expect(res.status).toBe(201);
    expect(res.body.movementType).toBe("Damage");

    const detail = await request(app).get(`/api/inventory/${variant.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(detail.body.stock).toBe(15);
  });

  test("rejects damaging more than is in stock", async () => {
    const { variant } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 3 });

    const res = await request(app)
      .post("/api/inventory/damage")
      .set("Authorization", `Bearer ${warehouseToken}`)
      .send({ variantId: variant.id, warehouseId, quantity: 999, notes: "too many" });

    expect(res.status).toBe(409);

    const detail = await request(app).get(`/api/inventory/${variant.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(detail.body.stock).toBe(3); // unchanged
  });
});

describe("POST /api/inventory/adjustment", () => {
  test("requires Admin, not Warehouse", async () => {
    const { variant } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 10 });

    const res = await request(app)
      .post("/api/inventory/adjustment")
      .set("Authorization", `Bearer ${warehouseToken}`)
      .send({ variantId: variant.id, warehouseId, changeQty: 5, notes: "stock take" });

    expect(res.status).toBe(403);
  });

  test("requires a reason", async () => {
    const { variant } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 10 });

    const res = await request(app)
      .post("/api/inventory/adjustment")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ variantId: variant.id, warehouseId, changeQty: -3, notes: "" });

    expect(res.status).toBe(400);
  });

  test("applies a signed correction", async () => {
    const { variant } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 10 });

    const res = await request(app)
      .post("/api/inventory/adjustment")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ variantId: variant.id, warehouseId, changeQty: -4, notes: "stock-take correction" });

    expect(res.status).toBe(201);

    const detail = await request(app).get(`/api/inventory/${variant.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(detail.body.stock).toBe(6);
  });
});

describe("GET /api/inventory/low-stock", () => {
  test("flags a product whose total stock is at or below its reorderLevel", async () => {
    const { product } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 5 });
    // createPricedProduct sets reorderLevel: 10 — 5 <= 10, should be flagged.

    const res = await request(app).get("/api/inventory/low-stock").set("Authorization", `Bearer ${adminToken}`);
    expect(res.body.some((p) => p.productId === product.id)).toBe(true);
  });

  test("does not flag a product with healthy stock", async () => {
    const { product } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 500 });

    const res = await request(app).get("/api/inventory/low-stock").set("Authorization", `Bearer ${adminToken}`);
    expect(res.body.some((p) => p.productId === product.id)).toBe(false);
  });
});
