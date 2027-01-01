const express = require("express");
const cors = require("cors");

const authRoutes = require("./routes/auth");
const productRoutes = require("./routes/products");
const customerRoutes = require("./routes/customers");
const inventoryRoutes = require("./routes/inventory");
const orderRoutes = require("./routes/orders");
const invoiceRoutes = require("./routes/invoices");
const paymentRoutes = require("./routes/payments");
const returnRoutes = require("./routes/returns");
const reportRoutes = require("./routes/reports");
const adminSeedRoutes = require("./routes/adminSeed"); // TEMPORARY — see routes/adminSeed.js

const app = express();

// CLIENT_ORIGIN restricts CORS to the deployed frontend's origin in production;
// left unset (e.g. in local dev) it allows any origin.
app.use(cors({ origin: process.env.CLIENT_ORIGIN || "*" }));
app.use(express.json());

app.get("/api/health", (req, res) => res.json({ status: "ok" }));

app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/inventory", inventoryRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/returns", returnRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/admin", adminSeedRoutes); // TEMPORARY — see routes/adminSeed.js

app.use((req, res) => res.status(404).json({ error: "Not found." }));

module.exports = app;
