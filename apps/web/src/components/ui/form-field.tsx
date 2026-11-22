import type { FieldError, FieldErrors, FieldValues, Path, UseFormReturn } from "react-hook-form";

/** The id a field's inline error is rendered with. */
export function fieldErrorId(id: string) {
  return `${id}-error`;
}

/**
 * Programmatic error state for a form control. Pass the same id the control
 * and its FieldError use so aria-describedby points at the message.
 *
 * `aria-invalid` is always present (false when valid): Firefox and Safari
 * expose a required empty field as invalid from page load, and an unset
 * attribute still produces a premature "invalid entry" announcement.
 */
export function fieldA11y(id: string, error?: FieldError) {
  return {
    "aria-invalid": error ? true : false,
    "aria-describedby": error?.message ? fieldErrorId(id) : undefined,
  } as const;
}

/**
 * The inline message itself is not a live region: it is described by its
 * control, and after a failed submit focus moves there, so screen readers
 * announce it without a second, competing announcement.
 */
export function FieldError({ id, error }: { id: string; error?: FieldError | undefined }) {
  if (!error?.message) return null;
  return <p id={fieldErrorId(id)} className="text-sm font-semibold text-destructive">{error.message}</p>;
}

/** Move focus to the first field the resolver rejected after a submit. */
export function focusFirstError<T extends FieldValues>(form: UseFormReturn<T>, errors: FieldErrors<T>) {
  const first = Object.keys(errors)[0] as Path<T> | undefined;
  if (first) form.setFocus(first);
}
