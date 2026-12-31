const express = require("express");
const prisma = require("../prismaClient");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

router.get("/", requireAuth, async (req, res) => {
  const where = {};
  if (req.query.customerId) where.customerId = Number(req.query.customerId);

  const invoices = await prisma.invoice.findMany({
    where,
    include: { customer: true, order: { include: { items: true } } },
    orderBy: { invoiceDate: "desc" },
  });
  res.json(invoices);
});

router.get("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const invoice = await prisma.invoice.findUnique({
    where: { id },
    include: {
      customer: true,
      order: { include: { items: { include: { variant: true, unit: true } } } },
    },
  });
  if (!invoice) return res.status(404).json({ error: "Invoice not found." });
  res.json(invoice);
});

module.exports = router;
