import { useId } from "react";

export function SwitchRow(props: {
  label: string;
  help: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  const id = useId();
  const helpId = `${id}-help`;
  return <div className="flex min-h-14 items-start justify-between gap-4 py-3">
    <div className="min-w-0">
      <label htmlFor={id} className="block cursor-pointer text-sm font-bold">{props.label}</label>
      <p id={helpId} className="mt-0.5 text-xs leading-snug text-muted-foreground">{props.help}</p>
    </div>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-describedby={helpId}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
      className={`mt-1 flex h-11 w-16 shrink-0 items-center rounded-full border-2 border-ink px-0.5 transition-colors disabled:opacity-50 ${props.checked ? "bg-sticker-lime" : "bg-muted"}`}
    >
      <span className={`size-7 rounded-full border-2 border-ink bg-card transition-transform ${props.checked ? "translate-x-7" : "translate-x-0"}`} aria-hidden />
    </button>
  </div>;
}
