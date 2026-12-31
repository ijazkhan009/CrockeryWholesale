const express = require("express");
const prisma = require("../prismaClient");
const { requireAuth } = require("../middleware/auth");
const { computeBalance } = require("../services/customerService");

const router = express.Router();

// GET /api/reports/aging — how much each customer currently owes, bucketed
// by the age of their oldest unpaid invoice (simple FIFO-style aging: we
// don't track which specific invoice a payment settles, same ledger
// philosophy as the rest of the system — the balance is one number per
// customer, and aging looks at how long any of it has been outstanding).
router.get("/aging", requireAuth, async (req, res) => {
  const customers = await prisma.customer.findMany({ where: { isActive: true } });
  const now = Date.now();

  const rows = [];
  for (const customer of customers) {
    const balance = await computeBalance(customer.id);
    if (balance <= 0) continue;

    const oldestUnpaidInvoice = await prisma.invoice.findFirst({
      where: { customerId: customer.id },
      orderBy: { invoiceDate: "asc" },
    });
    const ageDays = oldestUnpaidInvoice
      ? Math.floor((now - oldestUnpaidInvoice.invoiceDate.getTime()) / (1000 * 60 * 60 * 24))
      : 0;

    let bucket = "0-30";
    if (ageDays > 90) bucket = "90+";
    else if (ageDays > 60) bucket = "61-90";
    else if (ageDays > 30) bucket = "31-60";

    rows.push({ customerId: customer.id, customerName: customer.name, balance, ageDays, bucket });
  }

  res.json(rows);
});

// GET /api/reports/sales — gross sales (confirmed+ orders) and top sellers
// within an optional date range.
router.get("/sales", requireAuth, async (req, res) => {
  const where = { status: { in: ["Confirmed", "Packed", "Dispatched", "Delivered"] } };
  if (req.query.from || req.query.to) {
    where.orderDate = {};
    if (req.query.from) where.orderDate.gte = new Date(req.query.from);
    if (req.query.to) where.orderDate.lte = new Date(req.query.to);
  }

  const orders = await prisma.order.findMany({
    where,
    include: { items: { include: { variant: { include: { product: true } } } } },
  });

  const grossSales = orders.reduce(
    (sum, order) => sum + order.items.reduce((s, i) => s + Number(i.lineTotal), 0),
    0
  );

  const salesByVariant = new Map();
  for (const order of orders) {
    for (const item of order.items) {
      const key = item.variantId;
      const existing = salesByVariant.get(key) ?? {
        variantId: key,
        name: `${item.variant.product.name} — ${item.variant.name}`,
        quantitySold: 0,
        revenue: 0,
      };
      existing.quantitySold += item.quantity;
      existing.revenue += Number(item.lineTotal);
      salesByVariant.set(key, existing);
    }
  }

  const topSellers = [...salesByVariant.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10);

  res.json({ orderCount: orders.length, grossSales, topSellers });
});

module.exports = router;
