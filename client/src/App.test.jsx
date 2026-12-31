import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, test, vi } from "vitest";
import App from "./App";

const mockUseAuth = vi.fn();
vi.mock("./context/AuthContext", () => ({ useAuth: () => mockUseAuth() }));

// Every page under the protected Layout fetches from the API on mount; stub
// them all out so this test only exercises routing, not page internals.
vi.mock("./pages/Dashboard", () => ({ default: () => <div>Dashboard Page</div> }));
vi.mock("./pages/Products", () => ({ default: () => <div>Products Page</div> }));
vi.mock("./pages/Customers", () => ({ default: () => <div>Customers Page</div> }));
vi.mock("./pages/Orders", () => ({ default: () => <div>Orders Page</div> }));
vi.mock("./pages/Inventory", () => ({ default: () => <div>Inventory Page</div> }));
vi.mock("./pages/Payments", () => ({ default: () => <div>Payments Page</div> }));
vi.mock("./pages/Reports", () => ({ default: () => <div>Reports Page</div> }));
vi.mock("./pages/Layout", async () => {
  const { Outlet } = await import("react-router-dom");
  return { default: () => <Outlet /> };
});

describe("App routing", () => {
  test("redirects to /login when there is no logged-in user", () => {
    mockUseAuth.mockReturnValue({ user: null });
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>
    );
    expect(screen.getByText("Crockery Wholesale")).toBeInTheDocument(); // Login page heading
  });

  test("renders the protected Dashboard when a user is logged in", () => {
    mockUseAuth.mockReturnValue({ user: { username: "admin", role: "Admin" } });
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>
    );
    expect(screen.getByText("Dashboard Page")).toBeInTheDocument();
  });

  test("still shows the login page directly when navigating to /login, even if logged in", () => {
    mockUseAuth.mockReturnValue({ user: { username: "admin", role: "Admin" } });
    render(
      <MemoryRouter initialEntries={["/login"]}>
        <App />
      </MemoryRouter>
    );
    expect(screen.getByText("Crockery Wholesale")).toBeInTheDocument();
  });
});
