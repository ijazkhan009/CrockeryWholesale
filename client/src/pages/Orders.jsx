import { useEffect, useState } from "react";
import api, { apiErrorMessage } from "../api/client";

const NEXT_STATUS = {
  Pending: ["Confirmed", "Cancelled"],
  Confirmed: ["Packed"],
  Packed: ["Dispatched"],
  Dispatched: ["Delivered"],
  Delivered: [],
  Cancelled: [],
};

function NewOrderForm({ customers, warehouses, onCreated }) {
  const [customerId, setCustomerId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [products, setProducts] = useState([]);
  const [lines, setLines] = useState([{ variantId: "", unitId: "", quantity: 1 }]);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  // Stock shown for each product must be at the chosen warehouse, not the
  // sum across all of them — otherwise staff could pick a quantity the
  // order's actual warehouse can't fulfill.
  useEffect(() => {
    if (!warehouseId) {
      setProducts([]);
      return;
    }
    api.get("/products", { params: { warehouseId } }).then((r) => setProducts(r.data));
  }, [warehouseId]);

  const allUnitsByVariant = {};
  for (const product of products) {
    for (const variant of product.variants) {
      allUnitsByVariant[variant.id] = product.units;
    }
  }

  function updateLine(i, field, value) {
    const next = [...lines];
    next[i] = { ...next[i], [field]: value };
    if (field === "variantId") next[i].unitId = ""; // unit choices depend on the variant's product
    setLines(next);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/orders", {
        customerId: Number(customerId),
        warehouseId: Number(warehouseId),
        notes: notes || undefined,
        items: lines.map((l) => ({
          variantId: Number(l.variantId),
          unitId: Number(l.unitId),
          quantity: Number(l.quantity),
        })),
      });
      setCustomerId("");
      setWarehouseId("");
      setLines([{ variantId: "", unitId: "", quantity: 1 }]);
      setNotes("");
      onCreated();
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  return (
    <form className="card form" onSubmit={handleSubmit}>
      <div className="form-row">
        <label>
          Customer
          <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
            <option value="">Select…</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({c.customerGroup?.name})</option>
            ))}
          </select>
        </label>
        <label>
          Fulfilling Warehouse
          <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required>
            <option value="">Select…</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
        </label>
      </div>

      <h3>Items</h3>
      {!warehouseId && <p className="muted">Pick a warehouse above to see what's in stock there.</p>}
      {lines.map((line, i) => (
        <div className="form-row" key={i}>
          <label>
            Product / Variant
            <select
              value={line.variantId}
              onChange={(e) => updateLine(i, "variantId", e.target.value)}
              required
              disabled={!warehouseId}
            >
              <option value="">Select…</option>
              {products.map((p) => (
                <optgroup key={p.id} label={p.name}>
                  {p.variants.map((v) => (
                    <option key={v.id} value={v.id}>{v.name} (stock here: {v.stock})</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            Unit
            <select value={line.unitId} onChange={(e) => updateLine(i, "unitId", e.target.value)} required disabled={!line.variantId}>
              <option value="">Select…</option>
              {(allUnitsByVariant[Number(line.variantId)] ?? []).map((u) => (
                <option key={u.id} value={u.id}>{u.unitName}</option>
              ))}
            </select>
          </label>
          <label>
            Quantity
            <input type="number" min="1" value={line.quantity} onChange={(e) => updateLine(i, "quantity", e.target.value)} required />
          </label>
        </div>
      ))}
      <button type="button" onClick={() => setLines([...lines, { variantId: "", unitId: "", quantity: 1 }])}>
        + Add line
      </button>

      <label>
        Notes
        <input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>

      {error && <p className="error">{error}</p>}
      <button type="submit">Place Order</button>
    </form>
  );
}

function OrderDetail({ order, onChanged }) {
  const [error, setError] = useState("");
  const [returnQty, setReturnQty] = useState({});

  async function changeStatus(status) {
    setError("");
    try {
      await api.patch(`/orders/${order.id}/status`, { status });
      onChanged();
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  async function submitReturn(itemId) {
    setError("");
    try {
      await api.post("/returns", { orderItemId: itemId, quantity: Number(returnQty[itemId] || 0) });
      onChanged();
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  const nextOptions = NEXT_STATUS[order.status] ?? [];

  return (
    <div className="card">
      <h2>{order.orderNumber} — {order.customer?.name}</h2>
      <p>
        Warehouse: <strong>{order.warehouse?.name}</strong> · Status: <strong>{order.status}</strong>
        {order.invoice && <> · Invoice {order.invoice.invoiceNumber} · Total {Number(order.invoice.totalAmount).toFixed(2)}</>}
      </p>

      <table>
        <thead>
          <tr><th>Product</th><th>Qty</th><th>Unit Price</th><th>Line Total</th><th>Returned</th>{order.status !== "Pending" && order.status !== "Cancelled" && <th>Return</th>}</tr>
        </thead>
        <tbody>
          {order.items.map((item) => {
            const returned = item.returns?.reduce((sum, r) => sum + r.quantity, 0) ?? 0;
            const returnable = item.quantity - returned;
            return (
              <tr key={item.id}>
                <td>{item.variant?.product?.name} — {item.variant?.name}</td>
                <td>{item.quantity} {item.unit?.unitName}</td>
                <td>{Number(item.unitPrice).toFixed(2)}</td>
                <td>{Number(item.lineTotal).toFixed(2)}</td>
                <td>{returned}</td>
                {order.status !== "Pending" && order.status !== "Cancelled" && (
                  <td>
                    {returnable > 0 && (
                      <span className="inline-form">
                        <input
                          type="number"
                          min="1"
                          max={returnable}
                          style={{ width: 60 }}
                          value={returnQty[item.id] ?? ""}
                          onChange={(e) => setReturnQty({ ...returnQty, [item.id]: e.target.value })}
                        />
                        <button type="button" onClick={() => submitReturn(item.id)}>Return</button>
                      </span>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>

      {error && <p className="error">{error}</p>}

      <div className="button-row">
        {nextOptions.map((status) => (
          <button key={status} onClick={() => changeStatus(status)}>
            Mark {status}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Orders() {
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [selectedId, setSelectedId] = useState(null);

  function load() {
    api.get("/orders").then((r) => setOrders(r.data));
    api.get("/customers").then((r) => setCustomers(r.data));
    api.get("/inventory/warehouses/all").then((r) => setWarehouses(r.data));
  }

  useEffect(load, []);

  const [selectedOrder, setSelectedOrder] = useState(null);
  useEffect(() => {
    if (selectedId) api.get(`/orders/${selectedId}`).then((r) => setSelectedOrder(r.data));
    else setSelectedOrder(null);
  }, [selectedId, orders]);

  return (
    <div>
      <div className="page-header">
        <h1>Orders</h1>
        <button onClick={() => setShowForm((v) => !v)}>{showForm ? "Cancel" : "+ New Order"}</button>
      </div>

      {showForm && (
        <NewOrderForm
          customers={customers}
          warehouses={warehouses}
          onCreated={() => { setShowForm(false); load(); }}
        />
      )}

      <table>
        <thead>
          <tr><th>Order #</th><th>Customer</th><th>Warehouse</th><th>Status</th><th>Date</th><th></th></tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id} className={selectedId === o.id ? "selected-row" : ""}>
              <td>{o.orderNumber}</td>
              <td>{o.customer?.name}</td>
              <td>{o.warehouse?.name}</td>
              <td><span className={`status-pill status-${o.status.toLowerCase()}`}>{o.status}</span></td>
              <td>{new Date(o.orderDate).toLocaleDateString()}</td>
              <td><button onClick={() => setSelectedId(o.id)}>View</button></td>
            </tr>
          ))}
        </tbody>
      </table>

      {selectedOrder && <OrderDetail order={selectedOrder} onChanged={load} />}
    </div>
  );
}
