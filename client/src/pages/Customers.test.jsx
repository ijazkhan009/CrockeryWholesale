import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import api from "../api/client";
import Customers from "./Customers";

vi.mock("../api/client", () => ({
  default: { get: vi.fn(), post: vi.fn() },
  apiErrorMessage: (err) => err?.response?.data?.error ?? "Something went wrong.",
}));

const customers = [
  { id: 1, name: "Al-Karam Crockery House", customerGroup: { name: "Retail Shop" }, phone: "0300-1111111", creditLimit: 50000, totalInvoiced: 1500, totalPaid: 300, balance: 1200 },
  { id: 2, name: "Pearl Continental Hotel", customerGroup: { name: "Hotel/Restaurant" }, phone: "0300-2222222", creditLimit: 200000, totalInvoiced: 500, totalPaid: 500, balance: 0 },
];
const groups = [{ id: 1, name: "Retail Shop" }, { id: 2, name: "Hotel/Restaurant" }];

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation((path) => {
    if (path === "/customers") return Promise.resolve({ data: customers });
    if (path === "/customers/groups/all") return Promise.resolve({ data: groups });
    throw new Error(`Unexpected path ${path}`);
  });
});

describe("Customers page", () => {
  test("marks a customer with a positive balance as owing, but not a settled one", async () => {
    render(<Customers />);

    const owedCell = await screen.findByText("1200.00");
    expect(owedCell).toHaveClass("balance-owed");

    const settledCell = screen.getByText("0.00");
    expect(settledCell).not.toHaveClass("balance-owed");
  });

  test("submitting the new-customer form posts numeric group id and credit limit", async () => {
    api.post.mockResolvedValue({ data: {} });
    const user = userEvent.setup();
    render(<Customers />);

    await user.click(await screen.findByText("+ New Customer"));
    await user.type(screen.getByLabelText("Name"), "New Shop");
    await user.selectOptions(screen.getByLabelText("Customer Group"), "2");
    await user.clear(screen.getByLabelText("Credit Limit"));
    await user.type(screen.getByLabelText("Credit Limit"), "7500");
    await user.click(screen.getByText("Save Customer"));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        "/customers",
        expect.objectContaining({ name: "New Shop", customerGroupId: 2, creditLimit: 7500 })
      )
    );
  });

  test("shows the server's error message when creating a customer fails", async () => {
    api.post.mockRejectedValue({ response: { data: { error: "Name is required." } } });
    const user = userEvent.setup();
    render(<Customers />);

    await user.click(await screen.findByText("+ New Customer"));
    await user.type(screen.getByLabelText("Name"), "Some Shop");
    await user.selectOptions(screen.getByLabelText("Customer Group"), "1");
    await user.click(screen.getByText("Save Customer"));

    expect(await screen.findByText("Name is required.")).toBeInTheDocument();
  });
});
