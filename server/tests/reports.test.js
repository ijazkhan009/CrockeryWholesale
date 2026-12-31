const request = require("supertest");
const {
  app,
  resetDatabase,
  seedBaseFixtures,
  loginAs,
  createPricedProduct,
  createCustomer,
} = require("./helpers/fixtures");

let adminToken, salesToken, retailGroupId;

beforeEach(async () => {
  await resetDatabase();
  const { retailGroup } = await seedBaseFixtures();
  retailGroupId = retailGroup.id;
  adminToken = await loginAs("test-admin");
  salesToken = await loginAs("test-sales");
});

describe("GET /api/reports/sales", () => {
  test("reflects a confirmed order's revenue and quantity, but not a pending one", async () => {
    const { variant, pieceUnit, pricePerBaseUnit } = await createPricedProduct(adminToken, {
      groupId: retailGroupId,
      costPrice: 100,
      openingStock: 50,
    });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    const confirmedOrder = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ customerId: customer.id, warehouseId: 1, items: [{ variantId: variant.id, unitId: pieceUnit.id, quantity: 4 }] });
    await request(app)
      .patch(`/api/orders/${confirmedOrder.body.id}/status`)
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ status: "Confirmed" });

    // A second order left Pending should NOT count toward gross sales.
    await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ customerId: customer.id, warehouseId: 1, items: [{ variantId: variant.id, unitId: pieceUnit.id, quantity: 999 }] });

    const res = await request(app).get("/api/reports/sales").set("Authorization", `Bearer ${adminToken}`);
    expect(res.body.orderCount).toBe(1);
    expect(res.body.grossSales).toBe(pricePerBaseUnit * 4);
    expect(res.body.topSellers[0].quantitySold).toBe(4);
  });
});

describe("GET /api/reports/aging", () => {
  test("lists only customers with a positive outstanding balance", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 50 });
    const owingCustomer = await createCustomer(adminToken, { groupId: retailGroupId, name: "Owes Money" });
    const settledCustomer = await createCustomer(adminToken, { groupId: retailGroupId, name: "Paid Up" });

    const order = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ customerId: owingCustomer.id, warehouseId: 1, items: [{ variantId: variant.id, unitId: pieceUnit.id, quantity: 2 }] });
    await request(app)
      .patch(`/api/orders/${order.body.id}/status`)
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ status: "Confirmed" });

    const res = await request(app).get("/api/reports/aging").set("Authorization", `Bearer ${adminToken}`);
    const customerIds = res.body.map((r) => r.customerId);
    expect(customerIds).toContain(owingCustomer.id);
    expect(customerIds).not.toContain(settledCustomer.id);
  });
});
