import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";
import api from "../api/client";
import Dashboard from "./Dashboard";

vi.mock("../api/client", () => ({ default: { get: vi.fn() } }));

function mockEndpoints({ lowStock = [], aging = [], sales = null, orders = [] } = {}) {
  api.get.mockImplementation((path) => {
    if (path === "/inventory/low-stock") return Promise.resolve({ data: lowStock });
    if (path === "/reports/aging") return Promise.resolve({ data: aging });
    if (path === "/reports/sales") return Promise.resolve({ data: sales });
    if (path === "/orders") return Promise.resolve({ data: orders });
    throw new Error(`Unexpected path ${path}`);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>
  );
}

describe("Dashboard", () => {
  test("renders gross sales, order counts, and totals from the four endpoints", async () => {
    mockEndpoints({
      sales: { grossSales: 1234.5, orderCount: 3 },
      orders: [{ status: "Pending" }, { status: "Pending" }, { status: "Confirmed" }],
      aging: [{ customerId: 1, customerName: "Al-Karam", balance: 500, ageDays: 10, bucket: "0-30" }],
      lowStock: [{ productId: 1, sku: "PLT-001", name: "Dinner Plate", currentStock: 5, reorderLevel: 100 }],
    });

    renderDashboard();

    expect(await screen.findByText("1234.50")).toBeInTheDocument(); // Gross Sales
    expect(screen.getByText("3")).toBeInTheDocument(); // Confirmed Orders (sales.orderCount)
    expect(screen.getByText("2")).toBeInTheDocument(); // Pending Orders (computed from the orders list)
    // "500.00" appears twice: once as the Total Receivable stat and once in
    // the aging table row for the same (only) customer — both are correct.
    expect(screen.getAllByText("500.00")).toHaveLength(2);
    expect(screen.getByText("Al-Karam")).toBeInTheDocument();
    expect(screen.getByText("PLT-001")).toBeInTheDocument();
  });

  test("shows the empty states when there's nothing low-stock or owed", async () => {
    mockEndpoints({ sales: { grossSales: 0, orderCount: 0 } });

    renderDashboard();

    expect(await screen.findByText("Nothing below its reorder level.")).toBeInTheDocument();
    expect(screen.getByText("No outstanding balances.")).toBeInTheDocument();
  });
});
