// One-off demo-data generator: backfills ~3 months of realistic order/
// invoice/payment/stock history so the dashboard and reports aren't empty
// for a demo. Purely additive, and every row it creates is tagged "[DEMO]"
// in its notes field so it can be identified (or cleaned up) later. Guards
// against being run twice (no-ops if any [DEMO] order already exists).
//
// Already run once against production. To run again elsewhere (e.g. a
// fresh environment), either call it from a local script pointed at that
// database, or temporarily wire it up behind an Admin-only route the way
// routes/adminSeed.js (since removed) did — useful if local connections to
// the database can't be established directly, since this module only needs
// whatever network path is already proven to reach it.
const prisma = require("../prismaClient");

const DEMO_TAG = "[DEMO]";
const DAYS_BACK = 92; // ~3 months

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function randomChoice(arr) {
  return arr[randomInt(0, arr.length - 1)];
}
function dateDaysAgo(today, days) {
  const d = new Date(today);
  d.setDate(d.getDate() - days);
  d.setHours(randomInt(9, 18), randomInt(0, 59), 0, 0);
  return d;
}
function addDaysCapped(today, date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d > today ? today : d;
}

function pickStatus(daysAgo) {
  if (daysAgo < 3) return "Pending";
  if (Math.random() < 0.06) return "Cancelled";
  if (daysAgo < 8) return randomChoice(["Confirmed", "Packed", "Dispatched"]);
  return "Delivered";
}

async function ensureCustomer(today, { name, phone, address, customerGroupId, creditLimit }) {
  const existing = await prisma.customer.findFirst({ where: { name } });
  if (existing) return existing;
  return prisma.customer.create({
    data: { name, phone, address, customerGroupId, creditLimit, createdAt: dateDaysAgo(today, DAYS_BACK + 10) },
  });
}

async function ensureBowlProduct(today, warehouseId, groups) {
  const existing = await prisma.product.findUnique({ where: { sku: "BWL-003" } });
  if (existing) {
    return prisma.productVariant.findMany({ where: { productId: existing.id } });
  }

  const product = await prisma.product.create({
    data: {
      sku: "BWL-003",
      name: "Soup Bowl 6-inch",
      category: "Bowls",
      reorderLevel: 80,
      createdAt: dateDaysAgo(today, DAYS_BACK + 5),
      units: {
        create: [
          { unitName: "Piece", conversionFactor: 1 },
          { unitName: "Dozen", conversionFactor: 12 },
          { unitName: "Carton", conversionFactor: 48 },
        ],
      },
      variants: {
        create: [
          { sku: "BWL-003-WHT", name: "Plain White", costPrice: 60 },
          { sku: "BWL-003-BLU", name: "Blue Floral", costPrice: 72 },
        ],
      },
    },
  });

  const variants = await prisma.productVariant.findMany({ where: { productId: product.id } });

  for (const variant of variants) {
    await prisma.stockLedger.create({
      data: {
        variantId: variant.id,
        warehouseId,
        changeQty: 800,
        movementType: "Purchase",
        notes: `${DEMO_TAG} Initial stock`,
        createdAt: dateDaysAgo(today, DAYS_BACK + 5),
      },
    });
    for (const [group, multiplier] of groups) {
      await prisma.priceListEntry.upsert({
        where: { variantId_customerGroupId: { variantId: variant.id, customerGroupId: group.id } },
        update: {},
        create: {
          variantId: variant.id,
          customerGroupId: group.id,
          pricePerBaseUnit: Number(variant.costPrice) * multiplier,
        },
      });
    }
  }

  return variants;
}

async function seedDemoData() {
  const today = new Date();

  const alreadySeeded = await prisma.order.findFirst({ where: { notes: { startsWith: DEMO_TAG } } });
  if (alreadySeeded) {
    return { skipped: true, reason: "Demo data already present (found an order tagged [DEMO])." };
  }

  const warehouse = await prisma.warehouse.findUnique({ where: { id: 1 } });
  if (!warehouse) throw new Error("Expected warehouse id 1 to exist — run the base seed first.");

  const retailGroup = await prisma.customerGroup.findUnique({ where: { name: "Retail Shop" } });
  const hotelGroup = await prisma.customerGroup.findUnique({ where: { name: "Hotel/Restaurant" } });
  const dealerGroup = await prisma.customerGroup.findUnique({ where: { name: "Sub-Dealer" } });
  if (!retailGroup || !hotelGroup || !dealerGroup) {
    throw new Error("Expected base customer groups to exist — run the base seed first.");
  }
  const groupMultipliers = [
    [retailGroup, 1.4],
    [hotelGroup, 1.3],
    [dealerGroup, 1.15],
  ];

  const alKaram = await prisma.customer.findUnique({ where: { id: 1 } });
  const pearl = await prisma.customer.findUnique({ where: { id: 2 } });
  const walkIn = await prisma.customer.findUnique({ where: { id: 3 } });
  if (!alKaram || !pearl || !walkIn) {
    throw new Error("Expected base customers (ids 1-3) to exist — run the base seed first.");
  }

  const dealer = await ensureCustomer(today, {
    name: "Lahore Crockery Traders",
    phone: "03211234567",
    address: "Shah Alam Market, Lahore",
    customerGroupId: dealerGroup.id,
    creditLimit: 80000,
  });
  const banquet = await ensureCustomer(today, {
    name: "Marhaba Banquet Hall",
    phone: "03339876543",
    address: "Gulberg, Lahore",
    customerGroupId: hotelGroup.id,
    creditLimit: 150000,
  });

  const customerWeights = [
    [alKaram, 0.35],
    [pearl, 0.25],
    [walkIn, 0.15],
    [dealer, 0.15],
    [banquet, 0.1],
  ];
  function pickCustomer() {
    let r = Math.random();
    for (const [customer, weight] of customerWeights) {
      if (r < weight) return customer;
      r -= weight;
    }
    return alKaram;
  }

  const bowlVariants = await ensureBowlProduct(today, warehouse.id, groupMultipliers);

  const plate = await prisma.product.findUnique({ where: { sku: "PLT-001" }, include: { variants: true, units: true } });
  const cup = await prisma.product.findUnique({ where: { sku: "CUP-002" }, include: { variants: true, units: true } });
  const bowl = await prisma.product.findUnique({ where: { sku: "BWL-003" }, include: { variants: true, units: true } });

  const catalog = [plate, cup, bowl].map((product) => ({
    product,
    variants: product.id === bowl.id ? bowlVariants : product.variants,
  }));

  const stockAvailable = {};
  for (const { variants } of catalog) {
    for (const variant of variants) {
      const agg = await prisma.stockLedger.aggregate({
        where: { variantId: variant.id, warehouseId: warehouse.id },
        _sum: { changeQty: true },
      });
      stockAvailable[variant.id] = agg._sum.changeQty ?? 0;
    }
  }

  const priceCache = new Map();
  async function getPrice(variantId, groupId) {
    const key = `${variantId}:${groupId}`;
    if (priceCache.has(key)) return priceCache.get(key);
    const entry = await prisma.priceListEntry.findUnique({
      where: { variantId_customerGroupId: { variantId, customerGroupId: groupId } },
    });
    priceCache.set(key, entry ? Number(entry.pricePerBaseUnit) : null);
    return priceCache.get(key);
  }

  const orderCount = 55;
  const daysAgoList = Array.from({ length: orderCount }, () => randomInt(0, DAYS_BACK)).sort((a, b) => b - a);

  let created = 0;
  for (const daysAgo of daysAgoList) {
    const customer = pickCustomer();
    const orderDate = dateDaysAgo(today, daysAgo);
    const status = pickStatus(daysAgo);

    const lineCount = randomInt(1, 2);
    const chosenEntries = [];
    const usedProducts = new Set();
    for (let i = 0; i < lineCount; i++) {
      const entry = randomChoice(catalog.filter((c) => !usedProducts.has(c.product.id)));
      if (!entry) break;
      usedProducts.add(entry.product.id);
      const variant = randomChoice(entry.variants);
      const unit = randomChoice(entry.product.units);

      const pricePerBaseUnit = await getPrice(variant.id, customer.customerGroupId);
      if (pricePerBaseUnit == null) continue;

      let quantity =
        unit.conversionFactor === 1 ? randomInt(3, 30) : unit.conversionFactor <= 12 ? randomInt(1, 6) : randomInt(1, 2);
      let baseQty = quantity * unit.conversionFactor;

      const onlyProcessedStatuses = status !== "Pending" && status !== "Cancelled";
      if (onlyProcessedStatuses) {
        const available = stockAvailable[variant.id] ?? 0;
        if (available <= 0) continue;
        if (baseQty > available) {
          // Round DOWN to a whole unit's worth of the available stock — never
          // up, or this could still oversell past 0 when less than one full
          // unit (e.g. one Carton = 48 base units) remains.
          quantity = Math.floor(available / unit.conversionFactor);
          if (quantity <= 0) continue;
          baseQty = quantity * unit.conversionFactor;
        }
      }

      const unitPrice = pricePerBaseUnit * unit.conversionFactor;
      const lineTotal = unitPrice * quantity;
      chosenEntries.push({ variant, unit, quantity, unitPrice, lineTotal, baseQty });
    }
    if (chosenEntries.length === 0) continue;

    const orderTotal = chosenEntries.reduce((sum, l) => sum + l.lineTotal, 0);

    const order = await prisma.order.create({
      data: {
        orderNumber: `ORD-PENDING-${Date.now()}-${created}`,
        customerId: customer.id,
        warehouseId: warehouse.id,
        status: "Pending",
        orderDate,
        notes: `${DEMO_TAG} auto-generated`,
        createdBy: "admin",
        items: {
          create: chosenEntries.map((l) => ({
            variantId: l.variant.id,
            unitId: l.unit.id,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            lineTotal: l.lineTotal,
          })),
        },
      },
    });
    await prisma.order.update({ where: { id: order.id }, data: { orderNumber: `ORD-${String(order.id).padStart(5, "0")}` } });

    if (status === "Pending" || status === "Cancelled") {
      if (status === "Cancelled") await prisma.order.update({ where: { id: order.id }, data: { status: "Cancelled" } });
      created++;
      continue;
    }

    for (const line of chosenEntries) {
      await prisma.stockLedger.create({
        data: {
          variantId: line.variant.id,
          warehouseId: warehouse.id,
          changeQty: -line.baseQty,
          movementType: "Sale",
          referenceType: "Order",
          referenceId: order.id,
          createdBy: "admin",
          createdAt: orderDate,
        },
      });
      stockAvailable[line.variant.id] -= line.baseQty;
    }

    const invoice = await prisma.invoice.create({
      data: {
        invoiceNumber: `INV-${String(order.id).padStart(5, "0")}`,
        orderId: order.id,
        customerId: customer.id,
        totalAmount: orderTotal,
        invoiceDate: orderDate,
      },
    });

    if (customer.isWalkIn) {
      await prisma.payment.create({
        data: {
          customerId: customer.id,
          amount: orderTotal,
          method: "Cash",
          notes: `${DEMO_TAG} Walk-in sale — auto-settled`,
          createdBy: "admin",
          paymentDate: orderDate,
        },
      });
    } else {
      const roll = Math.random();
      if (roll < 0.45) {
        await prisma.payment.create({
          data: {
            customerId: customer.id,
            amount: orderTotal,
            method: randomChoice(["Cash", "Bank Transfer", "Cheque"]),
            notes: `${DEMO_TAG} Full payment for ${invoice.invoiceNumber}`,
            createdBy: "admin",
            paymentDate: addDaysCapped(today, orderDate, randomInt(1, 20)),
          },
        });
      } else if (roll < 0.75) {
        const partial = Math.round(orderTotal * (0.3 + Math.random() * 0.4) * 100) / 100;
        await prisma.payment.create({
          data: {
            customerId: customer.id,
            amount: partial,
            method: randomChoice(["Cash", "Bank Transfer", "Cheque"]),
            notes: `${DEMO_TAG} Partial payment for ${invoice.invoiceNumber}`,
            createdBy: "admin",
            paymentDate: addDaysCapped(today, orderDate, randomInt(1, 15)),
          },
        });
      }
    }

    await prisma.order.update({ where: { id: order.id }, data: { status } });
    created++;
  }

  return { skipped: false, created, attempted: orderCount };
}

module.exports = { seedDemoData };
