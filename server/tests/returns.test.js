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

async function createConfirmedOrder(customer, variant, unit, quantity) {
  const orderRes = await request(app)
    .post("/api/orders")
    .set("Authorization", `Bearer ${salesToken}`)
    .send({ customerId: customer.id, warehouseId: 1, items: [{ variantId: variant.id, unitId: unit.id, quantity }] });

  const confirmRes = await request(app)
    .patch(`/api/orders/${orderRes.body.id}/status`)
    .set("Authorization", `Bearer ${salesToken}`)
    .send({ status: "Confirmed" });

  return confirmRes.body;
}

describe("POST /api/returns", () => {
  test("restocks the variant and credits the customer's balance", async () => {
    const { variant, pieceUnit, pricePerBaseUnit } = await createPricedProduct(adminToken, {
      groupId: retailGroupId,
      costPrice: 100,
      openingStock: 50,
    });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });
    await createConfirmedOrder(customer, variant, pieceUnit, 10); // stock 50 -> 40, balance = 10*140=1400

    const orderRes = await request(app).get("/api/orders").set("Authorization", `Bearer ${adminToken}`);
    const orderItemId = orderRes.body[0].items[0].id;

    const returnRes = await request(app)
      .post("/api/returns")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ orderItemId, quantity: 3, reason: "wrong pattern" });

    expect(returnRes.status).toBe(201);
    expect(returnRes.body.creditAmount).toBe(pricePerBaseUnit * 3); // 420

    const productsRes = await request(app).get("/api/products").set("Authorization", `Bearer ${adminToken}`);
    expect(productsRes.body[0].variants[0].stock).toBe(43); // 40 + 3 back

    const customerRes = await request(app).get(`/api/customers/${customer.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(customerRes.body.balance).toBe(pricePerBaseUnit * 10 - pricePerBaseUnit * 3); // 1400 - 420 = 980
  });

  test("rejects returning more than was ordered on that line", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 50 });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });
    await createConfirmedOrder(customer, variant, pieceUnit, 5);

    const orderRes = await request(app).get("/api/orders").set("Authorization", `Bearer ${adminToken}`);
    const orderItemId = orderRes.body[0].items[0].id;

    const res = await request(app)
      .post("/api/returns")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ orderItemId, quantity: 999 });

    expect(res.status).toBe(409);
  });

  test("rejects two returns that together exceed the ordered quantity", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 50 });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });
    await createConfirmedOrder(customer, variant, pieceUnit, 10);

    const orderRes = await request(app).get("/api/orders").set("Authorization", `Bearer ${adminToken}`);
    const orderItemId = orderRes.body[0].items[0].id;

    const first = await request(app)
      .post("/api/returns")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ orderItemId, quantity: 7 });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post("/api/returns")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ orderItemId, quantity: 4 }); // only 3 left returnable
    expect(second.status).toBe(409);
  });

  test("rejects a return against a still-Pending (unconfirmed) order", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    const orderRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ customerId: customer.id, warehouseId: 1, items: [{ variantId: variant.id, unitId: pieceUnit.id, quantity: 1 }] });

    const res = await request(app)
      .post("/api/returns")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ orderItemId: orderRes.body.items[0].id, quantity: 1 });

    expect(res.status).toBe(409);
  });
});
