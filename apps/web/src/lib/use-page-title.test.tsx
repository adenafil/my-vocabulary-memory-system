import { render } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { usePageTitle } from "./use-page-title";

function Page({ title }: { title?: string | null }) {
  usePageTitle(title);
  return null;
}

afterEach(() => {
  document.title = "";
});

describe("usePageTitle", () => {
  test("prefixes the page subject with the site name", () => {
    render(<Page title="Inbox" />);
    expect(document.title).toBe("Inbox · Wordkeep");
  });

  test("trims the subject and ignores an empty title", () => {
    const { rerender } = render(<Page title="  The lexicon  " />);
    expect(document.title).toBe("The lexicon · Wordkeep");

    rerender(<Page title="   " />);
    expect(document.title).toBe("Wordkeep — your personal language archive");
  });

  test("updates when a lazy page resolves its subject", () => {
    const { rerender } = render(<Page title="Review history" />);
    expect(document.title).toBe("Review history · Wordkeep");

    rerender(<Page title="Lucid reviews" />);
    expect(document.title).toBe("Lucid reviews · Wordkeep");
  });
});
