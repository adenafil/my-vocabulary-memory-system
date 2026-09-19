import { Toaster as Sonner, type ToasterProps } from "sonner";

export function Toaster(props: ToasterProps) {
  return <Sonner position="bottom-right" toastOptions={{ classNames: { toast: "!rounded-none !border-2 !border-ink !bg-card !text-foreground !shadow-hard", title: "!font-bold", description: "!text-muted-foreground" } }} {...props} />;
}
