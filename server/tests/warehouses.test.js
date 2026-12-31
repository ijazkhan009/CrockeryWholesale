const request = require("supertest");
const {
  app,
  resetDatabase,
  seedBaseFixtures,
  loginAs,
  createPricedProduct,
  createCustomer,
  createWarehouse,
  prisma,
} = require("./helpers/fixtures");

let adminToken, salesToken, retailGroupId;

beforeEach(async () => {
  await resetDatabase();
  const { retailGroup } = await seedBaseFixtures();
  retailGroupId = retailGroup.id;
  adminToken = await loginAs("test-admin");
  salesToken = await loginAs("test-sales");
});

describe("POST /api/inventory/warehouses", () => {
  test("Admin can create a new warehouse", async () => {
    const warehouse = await createWarehouse(adminToken, "North Depot");
    expect(warehouse.name).toBe("North Depot");

    const listRes = await request(app).get("/api/inventory/warehouses/all").set("Authorization", `Bearer ${adminToken}`);
    expect(listRes.body.some((w) => w.id === warehouse.id)).toBe(true);
  });

  test("Sales role is forbidden from creating a warehouse", async () => {
    const res = await request(app)
      .post("/api/inventory/warehouses")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ name: "Should Fail" });
    expect(res.status).toBe(403);
  });
});

describe("GET /api/products?warehouseId=", () => {
  test("returns stock scoped to the given warehouse, not the sum across all of them", async () => {
    const { variant } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 50, warehouseId: 1 });
    const secondWarehouse = await createWarehouse(adminToken, "South Depot");
    // Add stock for the same variant at the second warehouse too.
    await request(app)
      .post("/api/inventory/purchase")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ variantId: variant.id, warehouseId: secondWarehouse.id, quantity: 20, notes: "south depot stock" });

    const aggregate = await request(app).get("/api/products").set("Authorization", `Bearer ${adminToken}`);
    expect(aggregate.body[0].variants[0].stock).toBe(70); // 50 + 20

    const atWarehouse1 = await request(app).get("/api/products?warehouseId=1").set("Authorization", `Bearer ${adminToken}`);
    expect(atWarehouse1.body[0].variants[0].stock).toBe(50);

    const atWarehouse2 = await request(app)
      .get(`/api/products?warehouseId=${secondWarehouse.id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(atWarehouse2.body[0].variants[0].stock).toBe(20);
  });
});

describe("Order fulfillment is scoped to the order's chosen warehouse", () => {
  test("confirming an order deducts stock only from the warehouse the order specified", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, {
      groupId: retailGroupId,
      openingStock: 50,
      warehouseId: 1,
    });
    const secondWarehouse = await createWarehouse(adminToken, "South Depot");
    await request(app)
      .post("/api/inventory/purchase")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ variantId: variant.id, warehouseId: secondWarehouse.id, quantity: 20, notes: "south depot stock" });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    const orderRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({
        customerId: customer.id,
        warehouseId: secondWarehouse.id,
        items: [{ variantId: variant.id, unitId: pieceUnit.id, quantity: 15 }],
      });
    expect(orderRes.status).toBe(201);

    const confirmRes = await request(app)
      .patch(`/api/orders/${orderRes.body.id}/status`)
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ status: "Confirmed" });
    expect(confirmRes.status).toBe(200);

    const atWarehouse1 = await request(app).get("/api/products?warehouseId=1").set("Authorization", `Bearer ${adminToken}`);
    expect(atWarehouse1.body[0].variants[0].stock).toBe(50); // untouched

    const atWarehouse2 = await request(app)
      .get(`/api/products?warehouseId=${secondWarehouse.id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(atWarehouse2.body[0].variants[0].stock).toBe(5); // 20 - 15
  });

  test("rejects confirmation when the chosen warehouse lacks stock, even though another warehouse has plenty", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, {
      groupId: retailGroupId,
      openingStock: 500, // plenty at warehouse 1
      warehouseId: 1,
    });
    const secondWarehouse = await createWarehouse(adminToken, "Empty Depot"); // 0 stock here
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    const orderRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({
        customerId: customer.id,
        warehouseId: secondWarehouse.id,
        items: [{ variantId: variant.id, unitId: pieceUnit.id, quantity: 10 }],
      });

    const confirmRes = await request(app)
      .patch(`/api/orders/${orderRes.body.id}/status`)
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ status: "Confirmed" });
    expect(confirmRes.status).toBe(409);
    expect(confirmRes.body.error).toMatch(/stock/i);

    // Warehouse 1's stock must be completely untouched.
    const atWarehouse1 = await request(app).get("/api/products?warehouseId=1").set("Authorization", `Bearer ${adminToken}`);
    expect(atWarehouse1.body[0].variants[0].stock).toBe(500);
  });

  test("a return restocks the order's own warehouse, not warehouse 1 by default", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, {
      groupId: retailGroupId,
      openingStock: 0, // nothing at warehouse 1 at all
      warehouseId: 1,
    });
    const secondWarehouse = await createWarehouse(adminToken, "South Depot");
    await request(app)
      .post("/api/inventory/purchase")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ variantId: variant.id, warehouseId: secondWarehouse.id, quantity: 30, notes: "south depot stock" });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    const orderRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({
        customerId: customer.id,
        warehouseId: secondWarehouse.id,
        items: [{ variantId: variant.id, unitId: pieceUnit.id, quantity: 10 }],
      });
    await request(app)
      .patch(`/api/orders/${orderRes.body.id}/status`)
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ status: "Confirmed" });
    // Stock at warehouse 2 is now 30 - 10 = 20.

    const orderDetail = await request(app).get(`/api/orders/${orderRes.body.id}`).set("Authorization", `Bearer ${adminToken}`);
    const orderItemId = orderDetail.body.items[0].id;

    const returnRes = await request(app)
      .post("/api/returns")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ orderItemId, quantity: 4 });
    expect(returnRes.status).toBe(201);

    const atWarehouse1 = await request(app).get("/api/products?warehouseId=1").set("Authorization", `Bearer ${adminToken}`);
    expect(atWarehouse1.body[0].variants[0].stock).toBe(0); // still nothing here

    const atWarehouse2 = await request(app)
      .get(`/api/products?warehouseId=${secondWarehouse.id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(atWarehouse2.body[0].variants[0].stock).toBe(24); // 30 - 10 + 4
  });
});
