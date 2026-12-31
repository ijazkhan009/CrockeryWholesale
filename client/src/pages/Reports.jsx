import { useEffect, useState } from "react";
import api from "../api/client";

export default function Reports() {
  const [sales, setSales] = useState(null);
  const [aging, setAging] = useState([]);

  useEffect(() => {
    api.get("/reports/sales").then((r) => setSales(r.data));
    api.get("/reports/aging").then((r) => setAging(r.data));
  }, []);

  return (
    <div>
      <h1>Reports</h1>

      <section className="card">
        <h2>Sales Summary</h2>
        {sales && (
          <div className="stat-row">
            <div className="stat-card">
              <div className="stat-label">Gross Sales</div>
              <div className="stat-value">{sales.grossSales.toFixed(2)}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Confirmed Orders</div>
              <div className="stat-value">{sales.orderCount}</div>
            </div>
          </div>
        )}
        <h3>Top Sellers</h3>
        <table>
          <thead><tr><th>Product</th><th>Qty Sold</th><th>Revenue</th></tr></thead>
          <tbody>
            {sales?.topSellers.map((row) => (
              <tr key={row.variantId}>
                <td>{row.name}</td>
                <td>{row.quantitySold}</td>
                <td>{row.revenue.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Receivables Aging</h2>
        <table>
          <thead><tr><th>Customer</th><th>Balance</th><th>Age</th><th>Bucket</th></tr></thead>
          <tbody>
            {aging.map((row) => (
              <tr key={row.customerId}>
                <td>{row.customerName}</td>
                <td>{row.balance.toFixed(2)}</td>
                <td>{row.ageDays}d</td>
                <td><span className={`status-pill bucket-${row.bucket.replace(/[^0-9a-z]/gi, "")}`}>{row.bucket}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
