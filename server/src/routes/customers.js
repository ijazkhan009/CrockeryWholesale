const express = require("express");
const { z } = require("zod");
const prisma = require("../prismaClient");
const { requireAuth, requireRole } = require("../middleware/auth");
const { getAccountSummary } = require("../services/customerService");

const router = express.Router();

router.get("/", requireAuth, async (req, res) => {
  const customers = await prisma.customer.findMany({
    where: { isActive: true },
    include: { customerGroup: true },
    orderBy: { name: "asc" },
  });

  const withBalances = await Promise.all(
    customers.map(async (c) => ({ ...c, ...(await getAccountSummary(c.id)) }))
  );

  res.json(withBalances);
});

router.get("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: { customerGroup: true },
  });
  if (!customer) return res.status(404).json({ error: "Customer not found." });

  res.json({ ...customer, ...(await getAccountSummary(id)) });
});

const createCustomerSchema = z.object({
  name: z.string().min(1),
  phone: z.string().optional(),
  address: z.string().optional(),
  customerGroupId: z.number().int(),
  creditLimit: z.number().nonnegative().default(0),
});

// Admin + Sales can create customers; everyone else is read-only here.
router.post("/", requireAuth, requireRole("Admin", "Sales"), async (req, res) => {
  const parsed = createCustomerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const customer = await prisma.customer.create({ data: parsed.data });
  res.status(201).json(customer);
});

// Admin + Sales can edit customer details and terms.
router.put("/:id", requireAuth, requireRole("Admin", "Sales"), async (req, res) => {
  const id = Number(req.params.id);
  const parsed = createCustomerSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const customer = await prisma.customer
    .update({ where: { id }, data: parsed.data })
    .catch(() => null);
  if (!customer) return res.status(404).json({ error: "Customer not found." });

  res.json({ ...customer, ...(await getAccountSummary(id)) });
});

router.get("/groups/all", requireAuth, async (req, res) => {
  const groups = await prisma.customerGroup.findMany({ orderBy: { name: "asc" } });
  res.json(groups);
});

module.exports = router;
