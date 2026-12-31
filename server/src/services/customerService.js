const prisma = require("../prismaClient");

// A customer's balance is never stored — it's SUM(invoices) - SUM(payments).
// A return is recorded as a Payment with a positive amount ("Credit Note"),
// since crediting a return is economically identical to the customer having
// paid that much, without needing a separate ledger concept for it.
async function getAccountSummary(customerId, tx = prisma) {
  const [invoiceTotal, paymentTotal] = await Promise.all([
    tx.invoice.aggregate({ where: { customerId }, _sum: { totalAmount: true } }),
    tx.payment.aggregate({ where: { customerId }, _sum: { amount: true } }),
  ]);
  const totalInvoiced = Number(invoiceTotal._sum.totalAmount ?? 0);
  const totalPaid = Number(paymentTotal._sum.amount ?? 0);
  return { totalInvoiced, totalPaid, balance: totalInvoiced - totalPaid }; // balance positive = customer owes us
}

async function computeBalance(customerId, tx = prisma) {
  return (await getAccountSummary(customerId, tx)).balance;
}

module.exports = { computeBalance, getAccountSummary };
