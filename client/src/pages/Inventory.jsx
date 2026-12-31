import { useEffect, useState } from "react";
import api, { apiErrorMessage } from "../api/client";

const MOVEMENT_ENDPOINTS = {
  Purchase: "/inventory/purchase",
  Damage: "/inventory/damage",
};

function MovementForm({ type, products, warehouses, onDone }) {
  const [variantId, setVariantId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      const endpoint = MOVEMENT_ENDPOINTS[type];
      const payload = { variantId: Number(variantId), warehouseId: Number(warehouseId), quantity: Number(quantity), notes };
      if (type === "Adjustment") {
        await api.post("/inventory/adjustment", {
          variantId: Number(variantId),
          warehouseId: Number(warehouseId),
          changeQty: Number(quantity),
          notes,
        });
      } else {
        await api.post(endpoint, payload);
      }
      setVariantId("");
      setQuantity(1);
      setNotes("");
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  return (
    <form className="card form" onSubmit={handleSubmit}>
      <h3>{type}</h3>
      <div className="form-row">
        <label>
          Variant
          <select value={variantId} onChange={(e) => setVariantId(e.target.value)} required>
            <option value="">Select…</option>
            {products.map((p) => (
              <optgroup key={p.id} label={p.name}>
                {p.variants.map((v) => (
                  <option key={v.id} value={v.id}>{v.name} (stock: {v.stock})</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Warehouse
          <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required>
            <option value="">Select…</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
        </label>
        <label>
          {type === "Adjustment" ? "Change (+/-)" : "Quantity"}
          <input type="number" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
        </label>
      </div>
      <label>
        Notes {type === "Adjustment" && "(reason required)"}
        <input value={notes} onChange={(e) => setNotes(e.target.value)} required={type === "Adjustment"} />
      </label>
      {error && <p className="error">{error}</p>}
      <button type="submit">Record {type}</button>
    </form>
  );
}

function NewWarehouseForm({ onDone }) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/inventory/warehouses", { name, address: address || undefined });
      setName("");
      setAddress("");
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  }

  return (
    <form className="card form" onSubmit={handleSubmit}>
      <h3>New Warehouse</h3>
      <div className="form-row">
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label>Address<input value={address} onChange={(e) => setAddress(e.target.value)} /></label>
      </div>
      {error && <p className="error">{error}</p>}
      <button type="submit">Save Warehouse</button>
    </form>
  );
}

export default function Inventory() {
  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [lowStock, setLowStock] = useState([]);
  const [activeForm, setActiveForm] = useState(null);
  const [stockFilterWarehouseId, setStockFilterWarehouseId] = useState("");

  function load() {
    api.get("/products", { params: stockFilterWarehouseId ? { warehouseId: stockFilterWarehouseId } : {} }).then((r) => setProducts(r.data));
    api.get("/inventory/warehouses/all").then((r) => setWarehouses(r.data));
    api.get("/inventory/low-stock").then((r) => setLowStock(r.data));
  }

  useEffect(load, [stockFilterWarehouseId]);

  return (
    <div>
      <div className="page-header">
        <h1>Inventory</h1>
        <div className="button-row">
          <button onClick={() => setActiveForm(activeForm === "Purchase" ? null : "Purchase")}>+ Record Purchase</button>
          <button onClick={() => setActiveForm(activeForm === "Damage" ? null : "Damage")}>+ Record Damage</button>
          <button onClick={() => setActiveForm(activeForm === "Adjustment" ? null : "Adjustment")}>+ Manual Adjustment</button>
          <button onClick={() => setActiveForm(activeForm === "Warehouse" ? null : "Warehouse")}>+ New Warehouse</button>
        </div>
      </div>

      {activeForm === "Warehouse" ? (
        <NewWarehouseForm onDone={() => { setActiveForm(null); load(); }} />
      ) : activeForm ? (
        <MovementForm
          type={activeForm}
          products={products}
          warehouses={warehouses}
          onDone={() => { setActiveForm(null); load(); }}
        />
      ) : null}

      {lowStock.length > 0 && (
        <section className="card warning-card">
          <h2>Low Stock</h2>
          <p className="muted">Total stock across all warehouses, compared to each product's reorder level.</p>
          <table>
            <thead><tr><th>SKU</th><th>Name</th><th>Stock</th><th>Reorder Level</th></tr></thead>
            <tbody>
              {lowStock.map((p) => (
                <tr key={p.productId}><td>{p.sku}</td><td>{p.name}</td><td>{p.currentStock}</td><td>{p.reorderLevel}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="card">
        <div className="page-header">
          <h2>Current Stock</h2>
          <label>
            Warehouse
            <select value={stockFilterWarehouseId} onChange={(e) => setStockFilterWarehouseId(e.target.value)}>
              <option value="">All warehouses (total)</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
          </label>
        </div>
        <table>
          <thead><tr><th>SKU</th><th>Product</th><th>Variant</th><th>Stock (base units)</th></tr></thead>
          <tbody>
            {products.flatMap((p) =>
              p.variants.map((v) => (
                <tr key={v.id}><td>{v.sku}</td><td>{p.name}</td><td>{v.name}</td><td>{v.stock}</td></tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
