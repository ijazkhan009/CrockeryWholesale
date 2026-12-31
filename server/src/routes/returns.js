const express = require("express");
const { z } = require("zod");
const prisma = require("../prismaClient");
const { requireAuth, requireRole } = require("../middleware/auth");
const { recordMovement } = require("../services/stockService");

const router = express.Router();

const createReturnSchema = z.object({
  orderItemId: z.number().int(),
  quantity: z.number().int().positive(),
  reason: z.string().optional(),
});

// POST /api/returns — Admin + Sales + Warehouse. Returns goods against a
// specific confirmed order line: restocks the exact variant and credits the
// customer. The credit is recorded as a Payment ("Credit Note") with a
// POSITIVE amount, exactly like a cash payment — balance is invoiced - paid,
// so crediting the customer must increase `paid`, not decrease it.
router.post("/", requireAuth, requireRole("Admin", "Sales", "Warehouse"), async (req, res) => {
  const parsed = createReturnSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { orderItemId, quantity, reason } = parsed.data;

  const orderItem = await prisma.orderItem.findUnique({
    where: { id: orderItemId },
    include: { order: true, unit: true, returns: true },
  });
  if (!orderItem) return res.status(404).json({ error: "Order line not found." });
  if (orderItem.order.status === "Pending" || orderItem.order.status === "Cancelled") {
    return res.status(409).json({ error: "Only a confirmed/fulfilled order can have a return recorded against it." });
  }

  const alreadyReturned = orderItem.returns.reduce((sum, r) => sum + r.quantity, 0);
  const returnable = orderItem.quantity - alreadyReturned;
  if (quantity > returnable) {
    return res.status(409).json({ error: `Only ${returnable} unit(s) left returnable on this line.` });
  }

  const creditAmount = Number(orderItem.unitPrice) * quantity;
  const baseQty = quantity * orderItem.unit.conversionFactor;

  const result = await prisma.$transaction(async (tx) => {
    const returnRecord = await tx.returnRecord.create({
      data: {
        orderId: orderItem.orderId,
        orderItemId,
        quantity,
        reason,
        createdBy: req.user.username,
      },
    });

    await recordMovement(
      {
        variantId: orderItem.variantId,
        warehouseId: orderItem.order.warehouseId, // restock to wherever this order shipped from
        changeQty: baseQty,
        movementType: "ReturnIn",
        referenceType: "Return",
        referenceId: returnRecord.id,
        createdBy: req.user.username,
      },
      tx
    );

    await tx.payment.create({
      data: {
        customerId: orderItem.order.customerId,
        amount: creditAmount,
        method: "Credit Note",
        notes: `Return of ${quantity} unit(s) against ${orderItem.order.orderNumber}${reason ? ` — ${reason}` : ""}`,
        createdBy: req.user.username,
      },
    });

    return returnRecord;
  });

  res.status(201).json({ ...result, creditAmount });
});

module.exports = router;
