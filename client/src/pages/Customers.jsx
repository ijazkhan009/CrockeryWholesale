import { useEffect, useState } from "react";
import api, { apiErrorMessage } from "../api/client";

const emptyForm = { name: "", phone: "", address: "", customerGroupId: "", creditLimit: 0 };

export default function Customers() {
  const [customers, setCustomers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");

  function load() {
    api.get("/customers").then((r) => setCustomers(r.data));
    api.get("/customers/groups/all").then((r) => setGroups(r.data));
  }

  useEffect(load, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/customers", {
        ...form,
        customerGroupId: Number(form.customerGroupId),
        creditLimit: Number(form.creditLimit),
      });
      setForm(emptyForm);
      setShowForm(false);
      load();
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  return (
    <div>
      <div className="page-header">
        <h1>Customers</h1>
        <button onClick={() => setShowForm((v) => !v)}>{showForm ? "Cancel" : "+ New Customer"}</button>
      </div>

      {showForm && (
        <form className="card form" onSubmit={handleSubmit}>
          <div className="form-row">
            <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
            <label>Phone<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
            <label>Address<input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
          </div>
          <div className="form-row">
            <label>
              Customer Group
              <select value={form.customerGroupId} onChange={(e) => setForm({ ...form, customerGroupId: e.target.value })} required>
                <option value="">Select…</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </label>
            <label>Credit Limit<input type="number" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} /></label>
          </div>
          {error && <p className="error">{error}</p>}
          <button type="submit">Save Customer</button>
        </form>
      )}

      <table>
        <thead>
          <tr>
            <th>Name</th><th>Group</th><th>Phone</th><th>Credit Limit</th>
            <th>Total Invoiced</th><th>Total Paid</th><th>Balance Remaining</th>
          </tr>
        </thead>
        <tbody>
          {customers.map((c) => (
            <tr key={c.id}>
              <td>{c.name}</td>
              <td>{c.customerGroup?.name}</td>
              <td>{c.phone}</td>
              <td>{Number(c.creditLimit).toFixed(2)}</td>
              <td>{Number(c.totalInvoiced).toFixed(2)}</td>
              <td>{Number(c.totalPaid).toFixed(2)}</td>
              <td className={c.balance > 0 ? "balance-owed" : ""}>{Number(c.balance).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
