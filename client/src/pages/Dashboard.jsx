import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api/client";

export default function Dashboard() {
  const [lowStock, setLowStock] = useState([]);
  const [aging, setAging] = useState([]);
  const [sales, setSales] = useState(null);
  const [orders, setOrders] = useState([]);

  useEffect(() => {
    api.get("/inventory/low-stock").then((r) => setLowStock(r.data));
    api.get("/reports/aging").then((r) => setAging(r.data));
    api.get("/reports/sales").then((r) => setSales(r.data));
    api.get("/orders").then((r) => setOrders(r.data));
  }, []);

  const pendingOrders = orders.filter((o) => o.status === "Pending").length;
  const totalReceivable = aging.reduce((sum, row) => sum + row.balance, 0);

  return (
    <div>
      <h1>Dashboard</h1>

      <div className="stat-row">
        <div className="stat-card">
          <div className="stat-label">Gross Sales</div>
          <div className="stat-value">{sales ? sales.grossSales.toFixed(2) : "…"}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Confirmed Orders</div>
          <div className="stat-value">{sales ? sales.orderCount : "…"}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pending Orders</div>
          <div className="stat-value">{pendingOrders}</div>
        </div>
        <div className="stat-card warning">
          <div className="stat-label">Low Stock Items</div>
          <div className="stat-value">{lowStock.length}</div>
        </div>
        <div className="stat-card danger">
          <div className="stat-label">Total Receivable</div>
          <div className="stat-value">{totalReceivable.toFixed(2)}</div>
        </div>
      </div>

      <div className="two-column">
        <section className="card">
          <h2>Low Stock Products</h2>
          {lowStock.length === 0 ? (
            <p className="muted">Nothing below its reorder level.</p>
          ) : (
            <table>
              <thead>
                <tr><th>SKU</th><th>Name</th><th>Stock</th><th>Reorder Level</th></tr>
              </thead>
              <tbody>
                {lowStock.map((p) => (
                  <tr key={p.productId}>
                    <td>{p.sku}</td>
                    <td>{p.name}</td>
                    <td>{p.currentStock}</td>
                    <td>{p.reorderLevel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Link to="/inventory">Go to Inventory →</Link>
        </section>

        <section className="card">
          <h2>Receivables Aging</h2>
          {aging.length === 0 ? (
            <p className="muted">No outstanding balances.</p>
          ) : (
            <table>
              <thead>
                <tr><th>Customer</th><th>Balance</th><th>Age</th><th>Bucket</th></tr>
              </thead>
              <tbody>
                {aging.map((row) => (
                  <tr key={row.customerId}>
                    <td>{row.customerName}</td>
                    <td>{row.balance.toFixed(2)}</td>
                    <td>{row.ageDays}d</td>
                    <td>{row.bucket}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Link to="/reports">Go to Reports →</Link>
        </section>
      </div>
    </div>
  );
}
