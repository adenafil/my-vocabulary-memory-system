export function SwitchRow(props: {
  label: string;
  help: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return <div className="flex items-start justify-between gap-4 py-3">
    <div className="min-w-0">
      <p className="text-sm font-bold">{props.label}</p>
      <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{props.help}</p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
      className={`mt-1 flex h-7 w-12 shrink-0 items-center rounded-full border-2 border-ink px-0.5 transition-colors disabled:opacity-50 ${props.checked ? "bg-sticker-lime" : "bg-muted"}`}
    >
      <span className={`size-5 rounded-full border-2 border-ink bg-card transition-transform ${props.checked ? "translate-x-5" : "translate-x-0"}`} aria-hidden />
    </button>
  </div>;
}
