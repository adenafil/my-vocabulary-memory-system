import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { MarkdownText } from "./markdown-text";
import { MarkdownTextarea } from "./markdown-textarea";

afterEach(cleanup);

describe("MarkdownText", () => {
  test("renders inline formatting and keeps single line breaks", () => {
    const { container } = render(<MarkdownText value={"**Makna:**\nHarfiah\nKiasan"} />);
    expect(container.querySelector("strong")).toHaveTextContent("Makna:");
    expect(container.querySelectorAll("br")).toHaveLength(2);
  });

  test("renders ordered lists", () => {
    const { container } = render(<MarkdownText value={"1. Harfiah\n2. Kiasan"} />);
    expect(container.querySelector("ol")?.querySelectorAll("li")).toHaveLength(2);
  });

  test("turns a pasted one-line numbered list into paragraphs and a list", () => {
    const { container } = render(<MarkdownText value={"Makna:1. Harfiah: membawa.] (misalnya arus).2. Kiasan: memikat."} />);
    expect(container.querySelector("ol")?.querySelectorAll("li")).toHaveLength(2);
  });

  test("renders links, tables, and code without executing raw HTML", () => {
    const { container } = render(<MarkdownText value={"**[docs](https://example.com)**\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n`code` <script>alert(1)</script>"} />);
    expect(screen.getByRole("link", { name: "docs" })).toHaveAttribute("href", "https://example.com");
    expect(container.querySelector("table")).not.toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container).toHaveTextContent("<script>alert(1)</script>");
  });

  test("renders the vocabulary archive shape as headings, bold labels, and nested lists", () => {
    const { container } = render(<MarkdownText value={[
      "## 2. Bedah Kosakata dan Frasa Penting",
      "",
      "### set aside",
      "- **Canonical form:** set aside",
      "- **Makna Kamus:**",
      "  - **Cambridge:** “to save something” → menyisihkan",
      "  - **Merriam-Webster:** “to put to one side : discard” → menyingkirkan",
      "- **Status Kamus:** tidak ditemukan",
    ].join("\n")} />);

    expect(container.querySelector("h2")).toHaveTextContent("2. Bedah Kosakata dan Frasa Penting");
    expect(container.querySelector("h3")).toHaveTextContent("set aside");
    expect(container.querySelectorAll("ul ul li")).toHaveLength(2);
    const labels = [...container.querySelectorAll("strong")].map(node => node.textContent);
    expect(labels).toContain("Canonical form:");
    expect(labels).toContain("Makna Kamus:");
    expect(labels).toContain("Status Kamus:");
  });

  test("unwraps markdown transport fences before rendering", () => {
    const { container } = render(<MarkdownText value={"```markdown\n## 2. Bedah Kosakata\n\n### set aside\n- **Makna Kamus:** ...\n```"} />);
    expect(container.querySelector("h2")).toHaveTextContent("2. Bedah Kosakata");
    expect(container.querySelector("h3")).toHaveTextContent("set aside");
    expect(container.querySelector("pre")).toBeNull();
  });

  test("unwraps one fence per vocabulary item before rendering", () => {
    const { container } = render(<MarkdownText value={[
      "```markdown",
      "### set aside",
      "- **Makna Kamus:** ...",
      "```",
      "```markdown",
      "### put up with",
      "- **Makna Kamus:** ...",
      "```",
    ].join("\n")} />);
    const headings = [...container.querySelectorAll("h3")].map(node => node.textContent);
    expect(headings).toEqual(["set aside", "put up with"]);
    expect(container.querySelector("pre")).toBeNull();
  });

  test("shows JSX-looking MDX as text instead of executing it", () => {
    const { container } = render(<MarkdownText value={"<Callout tone=\"warning\">Hello</Callout>"} />);
    expect(container.querySelector("Callout")).toBeNull();
    expect(container).toHaveTextContent("<Callout tone=\"warning\">Hello</Callout>");
  });

  test("blocks unsafe link protocols", () => {
    const { container } = render(<MarkdownText value={"[click](javascript:alert(1))"} />);
    expect(container.querySelector("a")).not.toHaveAttribute("href", "javascript:alert(1)");
  });

  test("uses the fallback for an empty value", () => {
    render(<MarkdownText value="   " fallback="No contextual meaning added." />);
    expect(screen.getByText("No contextual meaning added.")).toBeInTheDocument();
  });
});

describe("MarkdownTextarea", () => {
  test("previews the live value and keeps the textarea mounted when switching back", async () => {
    const user = userEvent.setup();
    function Harness() {
      const [value, setValue] = useState("**Makna:**\n1. Harfiah");
      return <MarkdownTextarea id="meaning" value={value} previewValue={value} onChange={event => setValue(event.target.value)} />;
    }

    render(<Harness />);
    expect(screen.getByRole("textbox")).toHaveValue("**Makna:**\n1. Harfiah");

    await user.click(screen.getByRole("tab", { name: "Preview" }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Makna:");
    expect(screen.getByRole("tabpanel").querySelector("strong")).toHaveTextContent("Makna:");
    expect(screen.getByRole("tabpanel").querySelectorAll("li")).toHaveLength(1);

    await user.click(screen.getByRole("tab", { name: "Write" }));
    expect(screen.getByRole("textbox")).toHaveValue("**Makna:**\n1. Harfiah");
  });

  test("starts in Preview when asked and still allows switching to Write", async () => {
    const user = userEvent.setup();
    render(<MarkdownTextarea id="meaning" initialMode="preview" value="**Makna:** rahasia" previewValue="**Makna:** rahasia" />);

    expect(screen.getByRole("tab", { name: "Preview" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Write" })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Makna: rahasia");
    expect(screen.getByRole("tabpanel").querySelector("strong")).toHaveTextContent("Makna:");

    await user.click(screen.getByRole("tab", { name: "Write" }));
    expect(screen.getByRole("textbox")).toHaveValue("**Makna:** rahasia");
  });

  test("switches modes with the arrow keys and keeps one tab stop", async () => {
    const user = userEvent.setup();
    render(<MarkdownTextarea id="meaning" defaultValue="**Makna:**" />);

    const write = screen.getByRole("tab", { name: "Write" });
    const preview = screen.getByRole("tab", { name: "Preview" });
    write.focus();
    await user.keyboard("{ArrowRight}");

    expect(preview).toHaveFocus();
    expect(preview).toHaveAttribute("aria-selected", "true");
    expect(write).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Makna:");

    await user.keyboard("{ArrowLeft}");
    expect(write).toHaveFocus();
    expect(write).toHaveAttribute("aria-selected", "true");
  });

  test("does not let tab arrow keys reach page-level shortcuts", async () => {
    const user = userEvent.setup();
    const onWindowKeyDown = vi.fn();
    window.addEventListener("keydown", onWindowKeyDown);
    try {
      render(<MarkdownTextarea id="meaning" defaultValue="**Makna:**" />);
      screen.getByRole("tab", { name: "Write" }).focus();
      await user.keyboard("{ArrowRight}");

      expect(screen.getByRole("tab", { name: "Preview" })).toHaveAttribute("aria-selected", "true");
      expect(onWindowKeyDown).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", onWindowKeyDown);
    }
  });

  test("strips a pasted outer markdown fence and updates the value", () => {
    function Harness() {
      const [value, setValue] = useState("");
      return <MarkdownTextarea id="meaning" value={value} previewValue={value} onChange={event => setValue(event.target.value)} />;
    }

    render(<Harness />);
    const textarea = screen.getByRole("textbox");
    fireEvent.paste(textarea, {
      clipboardData: {
        getData: () => "```markdown\n## 2. Bedah\n- **Makna:** ...\n```",
      },
    });

    expect(textarea).toHaveValue("## 2. Bedah\n- **Makna:** ...");
  });

  test("strips every pasted markdown fence from a multi-block answer", () => {
    function Harness() {
      const [value, setValue] = useState("");
      return <MarkdownTextarea id="meaning" value={value} previewValue={value} onChange={event => setValue(event.target.value)} />;
    }

    render(<Harness />);
    const textarea = screen.getByRole("textbox");
    fireEvent.paste(textarea, {
      clipboardData: {
        getData: () => [
          "```markdown",
          "## 1. Terjemahan Bahasa Indonesia",
          "```",
          "```markdown",
          "### capable of",
          "- **Makna:** ...",
          "```",
        ].join("\n"),
      },
    });

    expect(textarea).toHaveValue([
      "## 1. Terjemahan Bahasa Indonesia",
      "### capable of",
      "- **Makna:** ...",
    ].join("\n"));
  });
});
