const request = require("supertest");
const {
  app,
  resetDatabase,
  seedBaseFixtures,
  loginAs,
  createPricedProduct,
} = require("./helpers/fixtures");

let adminToken, salesToken, retailGroupId;

beforeEach(async () => {
  await resetDatabase();
  const { retailGroup } = await seedBaseFixtures();
  retailGroupId = retailGroup.id;
  adminToken = await loginAs("test-admin");
  salesToken = await loginAs("test-sales");
});

describe("POST /api/products", () => {
  test("Admin can create a product with units and variants", async () => {
    const { product, variant } = await createPricedProduct(adminToken, { groupId: retailGroupId });
    expect(product.id).toEqual(expect.any(Number));
    expect(variant.name).toBe("Default");
  });

  test("Sales role is forbidden from creating a product", async () => {
    const res = await request(app)
      .post("/api/products")
      .set("Authorization", `Bearer ${salesToken}`)
      .send({
        sku: "X-1",
        name: "X",
        units: [{ unitName: "Piece", conversionFactor: 1 }],
        variants: [{ sku: "X-1-V", name: "Default", costPrice: 10 }],
      });
    expect(res.status).toBe(403);
  });

  test("rejects a product with no variants", async () => {
    const res = await request(app)
      .post("/api/products")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ sku: "X-2", name: "X", units: [{ unitName: "Piece", conversionFactor: 1 }], variants: [] });
    expect(res.status).toBe(400);
  });
});

describe("GET /api/products", () => {
  test("lists products with each variant's live stock", async () => {
    await createPricedProduct(adminToken, { groupId: retailGroupId, openingStock: 75 });

    const res = await request(app).get("/api/products").set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].variants[0].stock).toBe(75);
  });
});

describe("PUT /api/products/variants/:variantId/price", () => {
  test("Admin can set a price for a customer group", async () => {
    const { variant } = await createPricedProduct(adminToken, { groupId: retailGroupId, costPrice: 50 });

    const res = await request(app)
      .put(`/api/products/variants/${variant.id}/price`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ customerGroupId: retailGroupId, pricePerBaseUnit: 999 });

    expect(res.status).toBe(200);
    expect(Number(res.body.pricePerBaseUnit)).toBe(999);
  });
});
