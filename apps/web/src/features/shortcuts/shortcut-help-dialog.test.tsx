import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { ShortcutHelpDialog } from "./shortcut-help-dialog";

afterEach(cleanup);

describe("shortcut help dialog", () => {
  test("lists the capture detail shortcuts on capture detail", () => {
    render(<ShortcutHelpDialog open onOpenChange={() => {}} captureDetail archiveSearch />);
    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });

    expect(within(dialog).getByText("Mark this capture curated")).toBeInTheDocument();
    expect(within(dialog).getByText("Edit curation details")).toBeInTheDocument();
    expect(within(dialog).getByText("Add a term to this capture")).toBeInTheDocument();
    expect(within(dialog).getByText("Delete this capture (asks first)")).toBeInTheDocument();
    expect(within(dialog).getByText("⌘/Ctrl C")).toBeInTheDocument();
    expect(within(dialog).getByText("⌘/Ctrl E")).toBeInTheDocument();
    expect(within(dialog).getByText("⌘/Ctrl A")).toBeInTheDocument();
    expect(within(dialog).getByText("⌘/Ctrl D")).toBeInTheDocument();
    expect(within(dialog).queryByText("Search the archive")).not.toBeInTheDocument();
  });

  test("keeps archive and base rows off capture detail", () => {
    render(<ShortcutHelpDialog open onOpenChange={() => {}} archiveSearch />);
    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });

    expect(within(dialog).getByText("Search the archive")).toBeInTheDocument();
    expect(within(dialog).queryByText("Mark this capture curated")).not.toBeInTheDocument();
  });
});
