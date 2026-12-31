const express = require("express");
const { z } = require("zod");
const prisma = require("../prismaClient");
const { requireAuth, requireRole } = require("../middleware/auth");
const { computeBalance } = require("../services/customerService");

const router = express.Router();

router.get("/", requireAuth, async (req, res) => {
  const where = {};
  if (req.query.customerId) where.customerId = Number(req.query.customerId);

  const payments = await prisma.payment.findMany({
    where,
    include: { customer: true },
    orderBy: { paymentDate: "desc" },
  });
  res.json(payments);
});

const createPaymentSchema = z.object({
  customerId: z.number().int(),
  amount: z.number().positive(),
  method: z.string().optional(),
  paymentDate: z.coerce.date().optional(),
  notes: z.string().optional(),
});

// POST /api/payments — Admin + Sales. Records money received against a
// customer's balance. Can be partial or exceed what's currently owed.
router.post("/", requireAuth, requireRole("Admin", "Sales"), async (req, res) => {
  const parsed = createPaymentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const customer = await prisma.customer.findUnique({ where: { id: parsed.data.customerId } });
  if (!customer) return res.status(400).json({ error: "Customer not found." });

  const payment = await prisma.payment.create({
    data: { ...parsed.data, createdBy: req.user.username },
  });

  res.status(201).json({ ...payment, newBalance: await computeBalance(customer.id) });
});

module.exports = router;
