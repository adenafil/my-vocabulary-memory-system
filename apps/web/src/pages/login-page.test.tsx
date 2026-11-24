import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ThemeProvider } from "@/features/theme/theme-provider";
import { LoginPage } from "./login-page";

vi.mock("@/features/auth/auth", () => ({
  sessionQuery: { queryKey: ["session"], queryFn: () => Promise.reject(new Error("No session")), retry: false },
  login: vi.fn().mockRejectedValue(new Error("Invalid credentials")),
}));

describe("login page", () => {
  afterEach(() => {
    cleanup();
  });

  test("validates required credentials before submitting", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/login", Component: LoginPage }], { initialEntries: ["/login"] });
    render(<ThemeProvider><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></ThemeProvider>);
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(await screen.findByText("Enter your username.")).toBeInTheDocument();
    expect(await screen.findByText("Enter your password.")).toBeInTheDocument();
  });

  test("renders a single minimal card without marketing copy", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const router = createMemoryRouter([{ path: "/login", Component: LoginPage }], { initialEntries: ["/login"] });
    render(<ThemeProvider><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></ThemeProvider>);
    expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
    expect(screen.queryByText(/private by design/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/no background ai/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/authorized keeper only/i)).not.toBeInTheDocument();
  });
});
