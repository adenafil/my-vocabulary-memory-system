import { useEffect, useState } from "react";

/**
 * True when the primary pointer is precise (a mouse or trackpad). Dialogs use
 * this to autofocus text fields on desktop without forcing the soft keyboard
 * open over the content on a phone.
 */
export function useFinePointer() {
  const [fine, setFine] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(pointer: fine)");
    const onChange = () => setFine(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return fine;
}
