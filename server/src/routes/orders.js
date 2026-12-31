const express = require("express");
const { z } = require("zod");
const prisma = require("../prismaClient");
const { requireAuth, requireRole } = require("../middleware/auth");
const { computeBalance } = require("../services/customerService");
const { getVariantStock, recordMovement } = require("../services/stockService");
const { ORDER_STATUSES } = require("../constants");

const router = express.Router();

// The only status transitions allowed, as (from -> [allowed to]).
const ALLOWED_TRANSITIONS = {
  Pending: ["Confirmed", "Cancelled"],
  Confirmed: ["Packed"],
  Packed: ["Dispatched"],
  Dispatched: ["Delivered"],
  Delivered: [],
  Cancelled: [],
};

router.get("/", requireAuth, async (req, res) => {
  const where = {};
  if (req.query.customerId) where.customerId = Number(req.query.customerId);
  if (req.query.status) where.status = req.query.status;

  const orders = await prisma.order.findMany({
    where,
    include: { customer: true, warehouse: true, items: true, invoice: true },
    orderBy: { orderDate: "desc" },
  });
  res.json(orders);
});

router.get("/:id", requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      customer: true,
      warehouse: true,
      invoice: true,
      items: { include: { variant: { include: { product: true } }, unit: true, returns: true } },
    },
  });
  if (!order) return res.status(404).json({ error: "Order not found." });
  res.json(order);
});

const orderItemSchema = z.object({
  variantId: z.number().int(),
  unitId: z.number().int(),
  quantity: z.number().int().positive(),
});

const createOrderSchema = z.object({
  customerId: z.number().int(),
  warehouseId: z.number().int(),
  items: z.array(orderItemSchema).min(1),
  notes: z.string().optional(),
});

// POST /api/orders — places an order in "Pending" status. Nothing is deducted
// from stock and no invoice exists yet; that happens on confirmation below,
// the same deliberate two-step pattern as a pharmacist reviewing a sale before
// it commits. Pricing is looked up fresh from this customer's group, never
// trusted from the client. The chosen warehouse is fixed for the whole order
// and is where confirmation will check/deduct stock from.
router.post("/", requireAuth, requireRole("Admin", "Sales"), async (req, res) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { customerId, warehouseId, items, notes } = parsed.data;

  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer || !customer.isActive) {
    return res.status(400).json({ error: "Customer not found or inactive." });
  }

  const warehouse = await prisma.warehouse.findUnique({ where: { id: warehouseId } });
  if (!warehouse) {
    return res.status(400).json({ error: "Warehouse not found." });
  }

  const lineData = [];
  for (const item of items) {
    const [variant, unit] = await Promise.all([
      prisma.productVariant.findUnique({ where: { id: item.variantId } }),
      prisma.productUnit.findUnique({ where: { id: item.unitId } }),
    ]);
    if (!variant || !unit || unit.productId !== variant.productId) {
      return res.status(400).json({ error: `Invalid variant/unit combination in order line.` });
    }

    const priceEntry = await prisma.priceListEntry.findUnique({
      where: {
        variantId_customerGroupId: {
          variantId: variant.id,
          customerGroupId: customer.customerGroupId,
        },
      },
    });
    if (!priceEntry) {
      return res.status(400).json({
        error: `No price set for "${variant.name}" in this customer's price group.`,
      });
    }

    const unitPrice = Number(priceEntry.pricePerBaseUnit) * unit.conversionFactor;
    const lineTotal = unitPrice * item.quantity;
    lineData.push({ ...item, unitPrice, lineTotal, variant, unit });
  }

  const orderTotal = lineData.reduce((sum, line) => sum + line.lineTotal, 0);

  const order = await prisma.order.create({
    data: {
      orderNumber: `ORD-PENDING-${Date.now()}`, // replaced below once we have a real id
      customerId,
      warehouseId,
      status: "Pending",
      notes,
      createdBy: req.user.username,
      items: {
        create: lineData.map((line) => ({
          variantId: line.variantId,
          unitId: line.unitId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          lineTotal: line.lineTotal,
        })),
      },
    },
    include: { items: true, customer: true, warehouse: true },
  });

  const finalOrder = await prisma.order.update({
    where: { id: order.id },
    data: { orderNumber: `ORD-${String(order.id).padStart(5, "0")}` },
    include: { items: true, customer: true, warehouse: true },
  });

  res.status(201).json({ ...finalOrder, orderTotal });
});

const statusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  allowOverLimit: z.boolean().optional(), // Admin override for the credit-limit check
});

// PATCH /api/orders/:id/status — moves an order through its workflow. Moving
// into "Confirmed" is the one transition with real side effects: it re-checks
// stock, enforces the customer's credit limit, deducts stock (Sale movement),
// and generates the invoice — all inside one transaction, so none of it can
// happen halfway.
router.patch("/:id/status", requireAuth, requireRole("Admin", "Sales", "Warehouse", "Delivery"), async (req, res) => {
  const id = Number(req.params.id);
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { status: nextStatus, allowOverLimit } = parsed.data;

  const order = await prisma.order.findUnique({
    where: { id },
    include: { items: { include: { variant: true, unit: true } }, customer: true, warehouse: true },
  });
  if (!order) return res.status(404).json({ error: "Order not found." });

  const allowed = ALLOWED_TRANSITIONS[order.status] ?? [];
  if (!allowed.includes(nextStatus)) {
    return res.status(409).json({ error: `Cannot move an order from ${order.status} to ${nextStatus}.` });
  }

  if (nextStatus !== "Confirmed") {
    const updated = await prisma.order.update({ where: { id }, data: { status: nextStatus } });
    return res.json(updated);
  }

  // --- Confirming: stock check, credit check, stock deduction, invoice ---
  try {
    const result = await prisma.$transaction(async (tx) => {
      const orderTotal = order.items.reduce((sum, item) => sum + Number(item.lineTotal), 0);

      if (!allowOverLimit || req.user.role !== "Admin") {
        const currentBalance = await computeBalance(order.customerId, tx);
        if (currentBalance + orderTotal > Number(order.customer.creditLimit)) {
          const err = new Error(
            `Confirming this order would put the customer's balance at ${(currentBalance + orderTotal).toFixed(2)}, ` +
            `over their credit limit of ${Number(order.customer.creditLimit).toFixed(2)}.`
          );
          err.status = 409;
          throw err;
        }
      }

      for (const item of order.items) {
        const baseQty = item.quantity * item.unit.conversionFactor;
        const available = await getVariantStock(item.variantId, order.warehouseId, tx);
        if (baseQty > available) {
          const err = new Error(
            `Not enough stock for "${item.variant.name}" at ${order.warehouse.name} (have ${available}, need ${baseQty}).`
          );
          err.status = 409;
          throw err;
        }
      }

      for (const item of order.items) {
        const baseQty = item.quantity * item.unit.conversionFactor;
        await recordMovement(
          {
            variantId: item.variantId,
            warehouseId: order.warehouseId,
            changeQty: -baseQty,
            movementType: "Sale",
            referenceType: "Order",
            referenceId: order.id,
            createdBy: req.user.username,
          },
          tx
        );
      }

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber: `INV-${String(order.id).padStart(5, "0")}`,
          orderId: order.id,
          customerId: order.customerId,
          totalAmount: orderTotal,
        },
      });

      // Walk-in/cash customers have no running account — settle the
      // invoice immediately so their balance stays at 0, same as handing
      // over cash at the counter.
      if (order.customer.isWalkIn) {
        await tx.payment.create({
          data: {
            customerId: order.customerId,
            amount: orderTotal,
            method: "Cash",
            notes: `Walk-in sale — auto-settled on confirming ${order.orderNumber}`,
            createdBy: req.user.username,
          },
        });
      }

      const updatedOrder = await tx.order.update({ where: { id }, data: { status: "Confirmed" } });

      return { ...updatedOrder, invoice };
    });

    res.json(result);
  } catch (err) {
    res.status(err.status ?? 500).json({ error: err.message });
  }
});

module.exports = router;
