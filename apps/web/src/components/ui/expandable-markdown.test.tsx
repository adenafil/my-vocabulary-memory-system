import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test } from "vitest";
import { ExpandableMarkdown } from "./expandable-markdown";

afterEach(cleanup);

const longMeaning = Array.from({ length: 24 }, (_, index) => `Dictionary sense ${index + 1}: a long explanation that keeps going.`).join("\n\n");

describe("ExpandableMarkdown", () => {
  test("renders a plain preview until Markdown is enabled", () => {
    const { rerender } = render(<ExpandableMarkdown value="A **bold** meaning." renderMarkdown={false} />);
    expect(document.querySelector("[data-markdown]")).not.toBeInTheDocument();
    expect(screen.getByText("A bold meaning.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show full meaning" })).not.toBeInTheDocument();

    rerender(<ExpandableMarkdown value="A **bold** meaning." />);
    expect(screen.getByText("bold").tagName).toBe("STRONG");
  });

  test("renders short content without a toggle", () => {
    render(<ExpandableMarkdown value="A short meaning." />);

    expect(screen.getByText("A short meaning.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show full meaning" })).not.toBeInTheDocument();
  });

  test("expands long content and collapses it from the top", async () => {
    const user = userEvent.setup();
    render(<ExpandableMarkdown value={longMeaning} label={<span>Meaning here</span>} />);

    const show = await screen.findByRole("button", { name: "Show full meaning" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    const content = document.getElementById(show.getAttribute("aria-controls") ?? "");
    expect(content).toHaveAttribute("inert");

    await user.click(show);

    const hide = screen.getByRole("button", { name: "Show less" });
    expect(hide).toHaveAttribute("aria-expanded", "true");
    expect(content).not.toHaveAttribute("inert");
    expect(screen.queryByRole("button", { name: "Show full meaning" })).not.toBeInTheDocument();

    await user.click(hide);

    expect(screen.getByRole("button", { name: "Show full meaning" })).toHaveAttribute("aria-expanded", "false");
    expect(content).toHaveAttribute("inert");
  });

  test("accepts custom expand and collapse labels", async () => {
    const user = userEvent.setup();
    render(<ExpandableMarkdown value={longMeaning} expandLabel="Show full translation" collapseLabel="Hide translation" />);

    const show = await screen.findByRole("button", { name: "Show full translation" });
    await user.click(show);

    expect(screen.getByRole("button", { name: "Hide translation" })).toHaveAttribute("aria-expanded", "true");
  });

  test("keeps the label and fallback for an empty meaning", () => {
    render(<ExpandableMarkdown value="   " label={<span>Meaning here</span>} fallback={<p>No contextual meaning added.</p>} />);

    expect(screen.getByText("Meaning here")).toBeInTheDocument();
    expect(screen.getByText("No contextual meaning added.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show full meaning" })).not.toBeInTheDocument();
  });
});
