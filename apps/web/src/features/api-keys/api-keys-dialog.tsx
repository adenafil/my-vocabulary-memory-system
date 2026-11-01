import { Copy, Key } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { ApiKey } from "@/types/api";
import { createApiKey, listApiKeys, revokeApiKey } from "./api-keys-api";

const EXPIRY_OPTIONS = [
  { value: "never", label: "Never" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "365 days" },
] as const;

type ExpiryValue = (typeof EXPIRY_OPTIONS)[number]["value"];
type BadgeVariant = "default" | "secondary" | "outline" | "destructive";

const DATE_FORMAT = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

export function ApiKeysDialog({ open, onOpenChange }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("Termux");
  const [expiry, setExpiry] = useState<ExpiryValue>("never");
  const [createdToken, setCreatedToken] = useState<string | null>(null);

  const keys = useQuery({
    queryKey: ["api-keys"],
    queryFn: listApiKeys,
    enabled: open,
  });
  const keyList = keys.data?.keys ?? [];

  const create = useMutation({
    mutationFn: () => createApiKey({
      name: name.trim(),
      ...(expiry === "never" ? {} : { expiresInDays: Number(expiry) }),
    }),
    onSuccess: async (result) => {
      setCreatedToken(result.token);
      setName("Termux");
      setExpiry("never");
      await queryClient.invalidateQueries({ queryKey: ["api-keys"] });
      toast.success("API key created. Copy the token now.");
    },
    onError: (error) => toast.error(error.message),
  });

  const revoke = useMutation({
    mutationFn: (id: string) => revokeApiKey(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["api-keys"] });
      toast.success("API key revoked.");
    },
    onError: (error) => toast.error(error.message),
  });

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setCreatedToken(null);
      setName("Termux");
      setExpiry("never");
      create.reset();
      revoke.reset();
    }
    onOpenChange(next);
  };

  return <Dialog open={open} onOpenChange={handleOpenChange}>
    <DialogContent className="sm:max-w-[640px]">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Key weight="bold" /> Termux API keys</DialogTitle>
        <DialogDescription>
          Keys let the Termux video importer upload frames without a browser session.
          Each key can only use the video import API.
        </DialogDescription>
      </DialogHeader>

      {createdToken !== null && <section aria-labelledby="new-api-key-token" className="rounded-2xl border-2 border-ink bg-sticker-lime/40 p-4">
        <h3 id="new-api-key-token" className="flex items-center gap-2 text-lg font-black"><Key weight="bold" /> Copy this token now</h3>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          It is shown once. If you lose it, revoke the key and create a new one.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start">
          <code className="min-w-0 flex-1 break-all rounded-xl border-2 border-ink bg-card px-3 py-2 font-mono text-xs">{createdToken}</code>
          <Button type="button" variant="secondary" onClick={() => void copyToken(createdToken)}><Copy weight="bold" /> Copy token</Button>
        </div>
        <p className="mt-3 text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">On the phone</p>
        <code className="mt-1 block break-all rounded-xl border-2 border-ink bg-card px-3 py-2 font-mono text-xs">export WORDKEEP_API_KEY={createdToken}</code>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Set <code className="font-mono">WORDKEEP_API_BASE</code> to your API origin, for example <code className="font-mono">https://api.example.com</code>.
        </p>
      </section>}

      <section className="mt-6">
        <h3 className="text-lg font-black">Create a key</h3>
        <form
          className="mt-3 rounded-2xl border-2 border-dashed border-ink bg-muted/30 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) create.mutate();
          }}
        >
          <p className="text-sm leading-relaxed text-muted-foreground">
            Use one key per device. A label like the phone name makes it easy to revoke later.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <div className="space-y-1.5">
              <Label htmlFor="api-key-name">Label</Label>
              <Input
                id="api-key-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={100}
                placeholder="Pixel 7"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="api-key-expiry">Expiry</Label>
              <Select value={expiry} onValueChange={(value) => setExpiry(value as ExpiryValue)}>
                <SelectTrigger id="api-key-expiry"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {EXPIRY_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <Button type="submit" className="mt-3 w-full sm:w-auto" disabled={create.isPending || name.trim().length === 0}>
            {create.isPending ? "Creating…" : "Create key"}
          </Button>
        </form>
      </section>

      <section className="mt-8">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-black">Your keys</h3>
          {keys.isFetching && <span className="text-xs font-semibold text-muted-foreground">Refreshing…</span>}
        </div>
        {keys.isPending
          ? <div className="mt-3 space-y-3"><Skeleton className="h-20 rounded-xl" /><Skeleton className="h-20 rounded-xl" /></div>
          : keys.isError
            ? <Alert className="mt-3">{keys.error.message}</Alert>
            : keyList.length === 0
              ? <p className="mt-3 rounded-xl border-2 border-dashed border-ink bg-muted/30 p-4 text-sm text-muted-foreground">No API keys yet. Create one above to connect Termux.</p>
              : <ul className="mt-3 space-y-3">{keyList.map((key) => {
                const status = keyStatus(key);
                return <li key={key.id} className="rounded-xl border-2 border-ink/20 bg-muted/30 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="break-words font-bold">{key.name}</p>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </div>
                      <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{key.prefix}…</p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{keyDetails(key)}</p>
                    </div>
                    {key.revokedAt === null && <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="sm" className="text-destructive">Revoke</Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Revoke “{key.name}”?</AlertDialogTitle>
                          <AlertDialogDescription>
                            The Termux importer will stop working immediately. Frames already uploaded stay in your library.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Keep key</AlertDialogCancel>
                          <AlertDialogAction onClick={() => revoke.mutate(key.id)} disabled={revoke.isPending}>Revoke key</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>}
                  </div>
                </li>;
              })}</ul>}
      </section>
    </DialogContent>
  </Dialog>;
}

async function copyToken(token: string) {
  try {
    await navigator.clipboard.writeText(token);
    toast.success("Token copied.");
  } catch {
    toast.error("Could not copy the token. Select it and copy manually.");
  }
}

function keyStatus(key: ApiKey): { label: string; variant: BadgeVariant } {
  if (key.revokedAt !== null) return { label: "Revoked", variant: "outline" };
  if (key.expiresAt !== null && new Date(key.expiresAt).getTime() <= Date.now()) {
    return { label: "Expired", variant: "destructive" };
  }
  return { label: "Active", variant: "default" };
}

function keyDetails(key: ApiKey): string {
  return [
    `Created ${formatDate(key.createdAt)}`,
    key.lastUsedAt === null ? "Never used" : `Last used ${formatDate(key.lastUsedAt)}`,
    key.expiresAt === null ? "No expiry" : `Expires ${formatDate(key.expiresAt)}`,
  ].join(" · ");
}

function formatDate(value: string): string {
  return DATE_FORMAT.format(new Date(value));
}
