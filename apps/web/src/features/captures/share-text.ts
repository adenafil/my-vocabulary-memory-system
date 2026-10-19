import { copyTextToClipboard } from "@/features/captures/ai-prompt";

type ShareNavigator = Navigator & {
  share?: (data: { text: string }) => Promise<void>;
};

export type TextShareOutcome = "shared" | "dismissed" | "copied";

/**
 * Share a prepared text payload through the system share sheet.
 * Falls back to the clipboard on browsers without the Web Share API, and
 * treats a dismissed sheet as a cancel instead of an error.
 */
export async function shareTextContent(text: string): Promise<TextShareOutcome> {
  const navigatorWithShare = navigator as ShareNavigator;
  if (typeof navigatorWithShare.share !== "function") {
    await copyTextToClipboard(text);
    return "copied";
  }
  try {
    await navigatorWithShare.share({ text });
    return "shared";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "dismissed";
    throw error;
  }
}
