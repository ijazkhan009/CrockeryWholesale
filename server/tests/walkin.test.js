const request = require("supertest");
const {
  app,
  resetDatabase,
  seedBaseFixtures,
  loginAs,
  createPricedProduct,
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

async function createWalkInCustomer() {
  return prisma.customer.create({
    data: { name: "Walk-in / Cash Customer", customerGroupId: retailGroupId, creditLimit: 99999999, isWalkIn: true },
  });
}

describe("Walk-in customer orders", () => {
  test("confirming a walk-in order auto-settles the payment, leaving the balance at 0", async () => {
    const { variant, pieceUnit, pricePerBaseUnit } = await createPricedProduct(adminToken, {
      groupId: retailGroupId,
      costPrice: 100,
      openingStock: 50,
    });
    const walkIn = await createWalkInCustomer();

    const orderRes = await request(app)
      .post("/api/orders")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ customerId: walkIn.id, warehouseId: 1, items: [{ variantId: variant.id, unitId: pieceUnit.id, quantity: 5 }] });
    expect(orderRes.status).toBe(201);

    const confirmRes = await request(app)
      .patch(`/api/orders/${orderRes.body.id}/status`)
      .set("Authorization", `Bearer ${salesToken}`)
      .send({ status: "Confirmed" });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.invoice.totalAmount).toBe(String(pricePerBaseUnit * 5));

    const customerRes = await request(app).get(`/api/customers/${walkIn.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(customerRes.body.totalInvoiced).toBe(pricePerBaseUnit * 5);
    expect(customerRes.body.totalPaid).toBe(pricePerBaseUnit * 5);
    expect(customerRes.body.balance).toBe(0);

    const paymentsRes = await request(app).get("/api/payments").set("Authorization", `Bearer ${adminToken}`);
    expect(paymentsRes.body.some((p) => p.customerId === walkIn.id && Number(p.amount) === pricePerBaseUnit * 5)).toBe(true);
  });

  test("a second walk-in order also settles independently, still leaving the balance at 0", async () => {
    const { variant, pieceUnit } = await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 50 });
    const walkIn = await createWalkInCustomer();

    for (let i = 0; i < 2; i++) {
      const orderRes = await request(app)
        .post("/api/orders")
        .set("Authorization", `Bearer ${salesToken}`)
        .send({ customerId: walkIn.id, warehouseId: 1, items: [{ variantId: variant.id, unitId: pieceUnit.id, quantity: 2 }] });
      await request(app)
        .patch(`/api/orders/${orderRes.body.id}/status`)
        .set("Authorization", `Bearer ${salesToken}`)
        .send({ status: "Confirmed" });
    }

    const customerRes = await request(app).get(`/api/customers/${walkIn.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(customerRes.body.balance).toBe(0);
  });
});
