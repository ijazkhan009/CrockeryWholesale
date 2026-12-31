import { useEffect, useState } from "react";
import api, { apiErrorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";

const emptyForm = {
  sku: "",
  name: "",
  category: "",
  baseUnit: "Piece",
  reorderLevel: 0,
  units: [{ unitName: "Piece", conversionFactor: 1 }],
  variants: [{ sku: "", name: "Default", costPrice: 0 }],
};

export default function Products() {
  const { user } = useAuth();
  const isAdmin = user?.role === "Admin";

  const [products, setProducts] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");

  function load() {
    api.get("/products").then((r) => setProducts(r.data));
  }

  useEffect(load, []);

  function updateUnit(index, field, value) {
    const units = [...form.units];
    units[index] = { ...units[index], [field]: value };
    setForm({ ...form, units });
  }

  function updateVariant(index, field, value) {
    const variants = [...form.variants];
    variants[index] = { ...variants[index], [field]: value };
    setForm({ ...form, variants });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/products", {
        ...form,
        reorderLevel: Number(form.reorderLevel),
        units: form.units.map((u) => ({ ...u, conversionFactor: Number(u.conversionFactor) })),
        variants: form.variants.map((v) => ({ ...v, costPrice: Number(v.costPrice) })),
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
        <h1>Products</h1>
        {isAdmin && (
          <button onClick={() => setShowForm((v) => !v)}>
            {showForm ? "Cancel" : "+ New Product"}
          </button>
        )}
      </div>

      {showForm && (
        <form className="card form" onSubmit={handleSubmit}>
          <div className="form-row">
            <label>SKU<input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} required /></label>
            <label>Name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
            <label>Category<input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></label>
            <label>Reorder Level<input type="number" value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })} /></label>
          </div>

          <h3>Units of Measure</h3>
          {form.units.map((u, i) => (
            <div className="form-row" key={i}>
              <label>Unit Name<input value={u.unitName} onChange={(e) => updateUnit(i, "unitName", e.target.value)} required /></label>
              <label>Base-unit factor<input type="number" value={u.conversionFactor} onChange={(e) => updateUnit(i, "conversionFactor", e.target.value)} required /></label>
            </div>
          ))}
          <button type="button" onClick={() => setForm({ ...form, units: [...form.units, { unitName: "", conversionFactor: 1 }] })}>
            + Add unit
          </button>

          <h3>Variants</h3>
          {form.variants.map((v, i) => (
            <div className="form-row" key={i}>
              <label>Variant SKU<input value={v.sku} onChange={(e) => updateVariant(i, "sku", e.target.value)} required /></label>
              <label>Variant Name<input value={v.name} onChange={(e) => updateVariant(i, "name", e.target.value)} required /></label>
              <label>Cost Price<input type="number" value={v.costPrice} onChange={(e) => updateVariant(i, "costPrice", e.target.value)} required /></label>
            </div>
          ))}
          <button type="button" onClick={() => setForm({ ...form, variants: [...form.variants, { sku: "", name: "", costPrice: 0 }] })}>
            + Add variant
          </button>

          {error && <p className="error">{error}</p>}
          <button type="submit">Save Product</button>
        </form>
      )}

      <table>
        <thead>
          <tr><th>SKU</th><th>Name</th><th>Category</th><th>Reorder Lvl</th><th>Variants (stock)</th></tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.id}>
              <td>{p.sku}</td>
              <td>{p.name}</td>
              <td>{p.category}</td>
              <td>{p.reorderLevel}</td>
              <td>{p.variants.map((v) => `${v.name} (${v.stock})`).join(", ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
