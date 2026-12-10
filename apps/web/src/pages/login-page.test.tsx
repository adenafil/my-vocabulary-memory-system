import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { LoginPage } from "./login-page";

vi.mock("@/features/auth/auth", () => ({
  sessionQuery: { queryKey: ["session"], queryFn: () => Promise.reject(new Error("No session")), retry: false },
  login: vi.fn().mockRejectedValue(new Error("Invalid credentials")),
}));

function renderLogin() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: "/login", Component: LoginPage }], { initialEntries: ["/login"] });
  return render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>);
}

describe("login page", () => {
  afterEach(() => {
    cleanup();
  });

  test("validates required credentials before submitting", async () => {
    renderLogin();
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(await screen.findByText("Enter your email.")).toBeInTheDocument();
    expect(await screen.findByText("Enter your password.")).toBeInTheDocument();
  });

  test("rejects a malformed email before submitting", async () => {
    renderLogin();
    await userEvent.type(screen.getByLabelText("Email"), "owner");
    await userEvent.type(screen.getByLabelText("Password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
  });

  test("reveals the password on request without submitting", async () => {
    renderLogin();

    const password = screen.getByLabelText("Password");
    expect(password).toHaveAttribute("type", "password");

    const toggle = screen.getByRole("button", { name: "Show password" });
    await userEvent.click(toggle);

    expect(password).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute("aria-pressed", "true");
    expect(toggle).toHaveAttribute("aria-controls", "password");
  });

  test("opens with the archive statement and one privacy note", async () => {
    const { container } = renderLogin();
    expect(await screen.findByRole("heading", { name: /every word, kept/i })).toBeInTheDocument();
    expect(screen.getByText(/a private archive for the language you meet/i)).toBeInTheDocument();
    expect(screen.getByText(/private by design/i)).toBeInTheDocument();
    expect(screen.queryByText(/no background ai/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/authorized keeper only/i)).not.toBeInTheDocument();

    const image = container.querySelector("img");
    expect(image).toHaveAttribute("src", "/images/login-archive.webp");
    expect(image).toHaveAttribute("alt", "");
  });
});
