const request = require("supertest");
const {
  app,
  resetDatabase,
  seedBaseFixtures,
  loginAs,
  createPricedProduct,
  createCustomer,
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

async function placeOrder({ customerId, variantId, unitId, quantity, notes, warehouseId = 1 }) {
  return request(app)
    .post("/api/orders")
    .set("Authorization", `Bearer ${salesToken}`)
    .send({ customerId, warehouseId, items: [{ variantId, unitId, quantity }], notes });
}

async function setStatus(orderId, status, overrides = {}) {
  return request(app)
    .patch(`/api/orders/${orderId}/status`)
    .set("Authorization", `Bearer ${salesToken}`)
    .send({ status, ...overrides });
}

describe("POST /api/orders — creation", () => {
  test("prices the order using the customer's group price, not cost price", async () => {
    const { variant, pieceUnit, pricePerBaseUnit } = await createPricedProduct(adminToken, {
      groupId: retailGroupId,
      costPrice: 100,
    });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    const res = await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 3 });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("Pending");
    expect(Number(res.body.items[0].unitPrice)).toBe(pricePerBaseUnit); // 140 (100 * 1.4)
    expect(res.body.orderTotal).toBe(pricePerBaseUnit * 3);
  });

  test("multiplies price per chosen unit by its conversion factor (Dozen = 12x Piece)", async () => {
    const { variant, dozenUnit, pricePerBaseUnit } = await createPricedProduct(adminToken, {
      groupId: retailGroupId,
      costPrice: 10,
      openingStock: 200,
    });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    const res = await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: dozenUnit.id, quantity: 2 });

    expect(res.status).toBe(201);
    expect(Number(res.body.items[0].unitPrice)).toBe(pricePerBaseUnit * 12);
    expect(res.body.orderTotal).toBe(pricePerBaseUnit * 12 * 2);
  });

  test("placing an order does not touch stock yet", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 50 });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 10 });

    const productsRes = await request(app).get("/api/products").set("Authorization", `Bearer ${adminToken}`);
    expect(productsRes.body[0].variants[0].stock).toBe(50);
  });

  test("rejects an order for a variant with no price set for that customer's group", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId });
    // A second group with no price list entry for this variant.
    const otherGroup = await prisma.customerGroup.create({ data: { name: "No Pricing Group" } });
    const customer = await createCustomer(adminToken, { groupId: otherGroup.id });

    const res = await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 1 });
    expect(res.status).toBe(400);
  });
});

describe("PATCH /api/orders/:id/status — confirmation side effects", () => {
  test("confirming deducts stock, generates an invoice, and raises the customer's balance", async () => {
    const { variant, pieceUnit, pricePerBaseUnit } = await createPricedProduct(adminToken, {
      groupId: retailGroupId,
      costPrice: 100,
      openingStock: 50,
    });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });
    const order = (await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 5 })).body;

    const confirmRes = await setStatus(order.id, "Confirmed");
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.status).toBe("Confirmed");
    expect(confirmRes.body.invoice.totalAmount).toBe(String(pricePerBaseUnit * 5));

    const productsRes = await request(app).get("/api/products").set("Authorization", `Bearer ${adminToken}`);
    expect(productsRes.body[0].variants[0].stock).toBe(45); // 50 - 5

    const customerRes = await request(app).get(`/api/customers/${customer.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(customerRes.body.balance).toBe(pricePerBaseUnit * 5);
  });

  test("rejects confirmation when it would exceed the customer's credit limit, and changes nothing", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, {
      groupId: retailGroupId,
      costPrice: 100, // price per base unit = 140
      openingStock: 1000,
    });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId, creditLimit: 500 });
    // 10 units * 140 = 1400, well over the 500 credit limit.
    const order = (await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 10 })).body;

    const confirmRes = await setStatus(order.id, "Confirmed");
    expect(confirmRes.status).toBe(409);
    expect(confirmRes.body.error).toMatch(/credit limit/i);

    // Nothing should have been committed: order stays Pending, stock untouched, no invoice.
    const orderRes = await request(app).get(`/api/orders/${order.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(orderRes.body.status).toBe("Pending");
    expect(orderRes.body.invoice).toBeNull();

    const productsRes = await request(app).get("/api/products").set("Authorization", `Bearer ${adminToken}`);
    expect(productsRes.body[0].variants[0].stock).toBe(1000);
  });

  test("an Admin can override the credit-limit block with allowOverLimit", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, costPrice: 100, openingStock: 1000 });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId, creditLimit: 500 });
    const order = (await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 10 })).body;

    const res = await request(app)
      .patch(`/api/orders/${order.id}/status`)
      .set("Authorization", `Bearer ${adminToken}`) // must be Admin for the override to apply
      .send({ status: "Confirmed", allowOverLimit: true });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("Confirmed");
  });

  test("rejects confirmation when stock is insufficient, and changes nothing", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 5, costPrice: 10 });
    // Credit limit must comfortably cover this order's value (50 * 14 = 700)
    // so the stock check — not the credit check — is what actually fires.
    const customer = await createCustomer(adminToken, { groupId: retailGroupId, creditLimit: 100000 });
    const order = (await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 50 })).body;

    const confirmRes = await setStatus(order.id, "Confirmed");
    expect(confirmRes.status).toBe(409);
    expect(confirmRes.body.error).toMatch(/stock/i);

    const productsRes = await request(app).get("/api/products").set("Authorization", `Bearer ${adminToken}`);
    expect(productsRes.body[0].variants[0].stock).toBe(5);
  });

  test("walks a confirmed order through Packed -> Dispatched -> Delivered", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 50 });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });
    const order = (await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 5 })).body;
    await setStatus(order.id, "Confirmed");

    for (const status of ["Packed", "Dispatched", "Delivered"]) {
      const res = await setStatus(order.id, status);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe(status);
    }
  });

  test("rejects an out-of-sequence transition (Pending -> Packed)", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });
    const order = (await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 1 })).body;

    const res = await setStatus(order.id, "Packed");
    expect(res.status).toBe(409);
  });

  test("rejects moving a Delivered order backwards to Confirmed", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 50 });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });
    const order = (await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 1 })).body;
    await setStatus(order.id, "Confirmed");
    await setStatus(order.id, "Packed");
    await setStatus(order.id, "Dispatched");
    await setStatus(order.id, "Delivered");

    const res = await setStatus(order.id, "Confirmed");
    expect(res.status).toBe(409);
  });

  test("a Pending order can be cancelled with no side effects", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 50 });
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });
    const order = (await placeOrder({ customerId: customer.id, variantId: variant.id, unitId: pieceUnit.id, quantity: 5 })).body;

    const res = await setStatus(order.id, "Cancelled");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("Cancelled");

    const productsRes = await request(app).get("/api/products").set("Authorization", `Bearer ${adminToken}`);
    expect(productsRes.body[0].variants[0].stock).toBe(50);
  });
});
