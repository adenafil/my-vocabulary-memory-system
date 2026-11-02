import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { AlertDialogFooter, AlertDialogHeader } from "./alert-dialog";

afterEach(cleanup);

describe("alert dialog layout", () => {
  test("keeps the flex footer layout when a custom class is passed", () => {
    const { container } = render(<AlertDialogFooter className="gap-6" />);
    const footer = container.firstElementChild;

    expect(footer).toHaveClass("flex", "gap-6");
    expect(footer).not.toHaveClass("gap-3");
  });

  test("keeps the header spacing when a custom class is passed", () => {
    const { container } = render(<AlertDialogHeader className="space-y-4" />);
    const header = container.firstElementChild;

    expect(header).toHaveClass("space-y-4");
    expect(header).not.toHaveClass("space-y-2");
  });
});
