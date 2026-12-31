import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import api from "../api/client";
import { AuthProvider, useAuth } from "./AuthContext";

vi.mock("../api/client", () => ({ default: { post: vi.fn() } }));

function Probe() {
  const { user, login, logout } = useAuth();
  return (
    <div>
      <div data-testid="user">{user ? user.username : "none"}</div>
      <button onClick={() => login("admin", "admin123")}>login</button>
      <button onClick={logout}>logout</button>
    </div>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AuthProvider", () => {
  test("starts with no user when localStorage is empty", () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    expect(screen.getByTestId("user")).toHaveTextContent("none");
  });

  test("restores a previously logged-in user from localStorage on mount", () => {
    localStorage.setItem("user", JSON.stringify({ username: "admin", role: "Admin" }));
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    expect(screen.getByTestId("user")).toHaveTextContent("admin");
  });

  test("login stores the token and user, and updates state", async () => {
    api.post.mockResolvedValue({ data: { token: "fake-jwt", user: { username: "admin", role: "Admin" } } });
    const user = userEvent.setup();

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await user.click(screen.getByText("login"));

    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("admin"));
    expect(localStorage.getItem("token")).toBe("fake-jwt");
    expect(JSON.parse(localStorage.getItem("user"))).toMatchObject({ username: "admin" });
    expect(api.post).toHaveBeenCalledWith("/auth/login", { username: "admin", password: "admin123" });
  });

  test("logout clears localStorage and state", async () => {
    localStorage.setItem("token", "fake-jwt");
    localStorage.setItem("user", JSON.stringify({ username: "admin" }));
    const user = userEvent.setup();

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await user.click(screen.getByText("logout"));

    expect(screen.getByTestId("user")).toHaveTextContent("none");
    expect(localStorage.getItem("token")).toBeNull();
    expect(localStorage.getItem("user")).toBeNull();
  });
});
