const request = require("supertest");
const { app, resetDatabase, seedBaseFixtures } = require("./helpers/fixtures");

beforeEach(async () => {
  await resetDatabase();
  await seedBaseFixtures();
});

describe("POST /api/auth/login", () => {
  test("succeeds with correct credentials and returns a usable token", async () => {
    const res = await request(app).post("/api/auth/login").send({ username: "test-admin", password: "password123" });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ username: "test-admin", role: "Admin" });
  });

  test("rejects a wrong password", async () => {
    const res = await request(app).post("/api/auth/login").send({ username: "test-admin", password: "wrong" });
    expect(res.status).toBe(401);
  });

  test("rejects an unknown username", async () => {
    const res = await request(app).post("/api/auth/login").send({ username: "nobody", password: "password123" });
    expect(res.status).toBe(401);
  });

  test("rejects a missing password", async () => {
    const res = await request(app).post("/api/auth/login").send({ username: "test-admin" });
    expect(res.status).toBe(400);
  });
});

describe("authenticated requests", () => {
  test("a protected route rejects a request with no token", async () => {
    const res = await request(app).get("/api/products");
    expect(res.status).toBe(401);
  });

  test("a protected route rejects a garbage token", async () => {
    const res = await request(app).get("/api/products").set("Authorization", "Bearer not-a-real-token");
    expect(res.status).toBe(401);
  });
});
