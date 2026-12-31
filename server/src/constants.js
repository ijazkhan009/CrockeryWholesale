// Single source of truth for the string-enum values used across the schema
// (SQLite's Prisma connector has no native enum type — see schema.prisma).

const ROLES = ["Admin", "Sales", "Warehouse", "Delivery"];

const ORDER_STATUSES = ["Pending", "Confirmed", "Packed", "Dispatched", "Delivered", "Cancelled"];

const MOVEMENT_TYPES = ["Purchase", "Sale", "ReturnIn", "Damage", "Adjustment"];

module.exports = { ROLES, ORDER_STATUSES, MOVEMENT_TYPES };
