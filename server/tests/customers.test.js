const request = require("supertest");
const {
  app,
  resetDatabase,
  seedBaseFixtures,
  loginAs,
  createCustomer,
  prisma,
} = require("./helpers/fixtures");

let adminToken, retailGroupId;

beforeEach(async () => {
  await resetDatabase();
  const { retailGroup } = await seedBaseFixtures();
  retailGroupId = retailGroup.id;
  adminToken = await loginAs("test-admin");
});

describe("POST /api/customers", () => {
  test("creates a customer with the given credit limit", async () => {
    const customer = await createCustomer(adminToken, { groupId: retailGroupId, creditLimit: 5000 });
    expect(customer.name).toBe("Test Customer");
    expect(Number(customer.creditLimit)).toBe(5000);
  });
});

describe("GET /api/customers — balance computation", () => {
  test("balance is 0 with no invoices or payments", async () => {
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    const res = await request(app).get(`/api/customers/${customer.id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(res.body.balance).toBe(0);
  });

  test("balance reflects invoices minus payments, including a negative (credit) payment", async () => {
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });

    // Invoice requires a real Order (unique FK) — this suite is testing the
    // balance formula itself in isolation, so a bare Order row is enough;
    // orders.test.js covers the full create→confirm→invoice flow.
    const order = await prisma.order.create({
      data: { orderNumber: "ORD-TEST-1", customerId: customer.id, status: "Confirmed" },
    });
    await prisma.invoice.create({
      data: { invoiceNumber: "INV-TEST-1", orderId: order.id, customerId: customer.id, totalAmount: 1000 },
    });
    await prisma.payment.create({
      data: { customerId: customer.id, amount: 300, method: "Cash" },
    });
    await prisma.payment.create({
      data: { customerId: customer.id, amount: -50, method: "Credit Note" },
    });

    const res = await request(app).get(`/api/customers/${customer.id}`).set("Authorization", `Bearer ${adminToken}`);
    // 1000 invoiced - (300 paid + -50 credit note) = 1000 - 250 = 750
    expect(res.body.balance).toBe(750);
    expect(res.body.totalInvoiced).toBe(1000);
    expect(res.body.totalPaid).toBe(250);
  });

  test("GET /api/customers (list) also includes totalInvoiced and totalPaid per customer", async () => {
    const customer = await createCustomer(adminToken, { groupId: retailGroupId });
    const order = await prisma.order.create({
      data: { orderNumber: "ORD-TEST-2", customerId: customer.id, status: "Confirmed" },
    });
    await prisma.invoice.create({
      data: { invoiceNumber: "INV-TEST-2", orderId: order.id, customerId: customer.id, totalAmount: 500 },
    });
    await prisma.payment.create({ data: { customerId: customer.id, amount: 200, method: "Cash" } });

    const res = await request(app).get("/api/customers").set("Authorization", `Bearer ${adminToken}`);
    const listed = res.body.find((c) => c.id === customer.id);
    expect(listed.totalInvoiced).toBe(500);
    expect(listed.totalPaid).toBe(200);
    expect(listed.balance).toBe(300);
  });
});

describe("PUT /api/customers/:id", () => {
  test("Admin can update a customer's credit limit", async () => {
    const customer = await createCustomer(adminToken, { groupId: retailGroupId, creditLimit: 1000 });

    const res = await request(app)
      .put(`/api/customers/${customer.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ creditLimit: 9999 });

    expect(res.status).toBe(200);
    expect(Number(res.body.creditLimit)).toBe(9999);
  });
});
