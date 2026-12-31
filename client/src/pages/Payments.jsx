import { useEffect, useState } from "react";
import api, { apiErrorMessage } from "../api/client";

export default function Payments() {
  const [payments, setPayments] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ customerId: "", amount: "", method: "Cash", notes: "" });
  const [error, setError] = useState("");
  const selectedCustomer = customers.find((c) => c.id === Number(form.customerId));

  function load() {
    api.get("/payments").then((r) => setPayments(r.data));
    api.get("/customers").then((r) => setCustomers(r.data));
  }

  useEffect(load, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/payments", { ...form, customerId: Number(form.customerId), amount: Number(form.amount) });
      setForm({ customerId: "", amount: "", method: "Cash", notes: "" });
      setShowForm(false);
      load();
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  return (
    <div>
      <div className="page-header">
        <h1>Payments</h1>
        <button onClick={() => setShowForm((v) => !v)}>{showForm ? "Cancel" : "+ Record Payment"}</button>
      </div>

      {showForm && (
        <form className="card form" onSubmit={handleSubmit}>
          <div className="form-row">
            <label>
              Customer
              <select value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })} required>
                <option value="">Select…</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} (owes {Number(c.balance).toFixed(2)})</option>
                ))}
              </select>
            </label>
            <label>Amount<input type="number" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required /></label>
            <label>
              Method
              <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                <option>Cash</option>
                <option>Bank Transfer</option>
                <option>Cheque</option>
              </select>
            </label>
          </div>
          {selectedCustomer && (
            <p className="muted">
              {selectedCustomer.name}: invoiced {Number(selectedCustomer.totalInvoiced).toFixed(2)}, already paid{" "}
              {Number(selectedCustomer.totalPaid).toFixed(2)}, remaining {Number(selectedCustomer.balance).toFixed(2)}.
            </p>
          )}
          <label>Notes<input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          {error && <p className="error">{error}</p>}
          <button type="submit">Save Payment</button>
        </form>
      )}

      <table>
        <thead><tr><th>Date</th><th>Customer</th><th>Amount</th><th>Method</th><th>Notes</th></tr></thead>
        <tbody>
          {payments.map((p) => (
            <tr key={p.id}>
              <td>{new Date(p.paymentDate).toLocaleDateString()}</td>
              <td>{p.customer?.name}</td>
              <td className={Number(p.amount) < 0 ? "balance-owed" : ""}>{Number(p.amount).toFixed(2)}</td>
              <td>{p.method}</td>
              <td>{p.notes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
