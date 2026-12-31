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

async function createInvoicedOrder(customer, variant, unit, quantity) {
  const orderRes = await request(app)
    .post("/api/orders")
    .set("Authorization", `Bearer ${salesToken}`)
    .send({ customerId: customer.id, warehouseId: 1, items: [{ variantId: variant.id, unitId: unit.id, quantity }] });

  await request(app)
    .patch(`/api/orders/${orderRes.body.id}/status`)
    .set("Authorization", `Bearer ${salesToken}`)
    .send({ status: "Confirmed" });

  return orderRes.body;
}

describe("POST /api/payments", () => {
  test("a payment reduces the customer's balance by exactly its amount", async () => {
    const { variant, pieceUnit, pricePerBaseUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, costPrice: 100, openingStock: 50 });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });
    await createInvoicedOrder(customer, variant, pieceUnit, 5);

    const invoiceTotal = pricePerBaseUnit * 5;
    const res = await request(app)
      .post("/api/payments")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ customerId: customer.id, amount: 100, method: "Cash" });

    expect(res.status).toBe(201);
    expect(res.body.newBalance).toBe(invoiceTotal - 100);
  });

  test("a payment can exceed the current balance (overpayment is allowed)", async () => {
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    const res = await request(app)
      .post("/api/payments")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ customerId: customer.id, amount: 500, method: "Cash" });

    expect(res.status).toBe(201);
    expect(res.body.newBalance).toBe(-500);
  });

  test("rejects a zero or negative payment amount", async () => {
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    const res = await request(app)
      .post("/api/payments")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ customerId: customer.id, amount: 0, method: "Cash" });

    expect(res.status).toBe(400);
  });

  test("rejects a payment for a nonexistent customer", async () => {
    const res = await request(app)
      .post("/api/payments")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ customerId: 999999, amount: 50 });

    expect(res.status).toBe(400);
  });
});
