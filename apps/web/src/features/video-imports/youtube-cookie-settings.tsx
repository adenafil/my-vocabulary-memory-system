import { CircleCheck, ShieldCheck, Trash, Upload, CircleExclamationPoint, SquarePlay } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { clearYouTubeCookies, getYouTubeCookies, uploadYouTubeCookies } from "./video-import-api";

const DATE_FORMAT = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

/**
 * The browser can replace the server's yt-dlp cookie jar, so the owner never
 * has to copy a Netscape export onto the VPS by hand. Cookie values are sent
 * once and never read back; only metadata is displayed.
 */
export function YouTubeCookieSettings() {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);

  const status = useQuery({
    queryKey: ["youtube-cookies"],
    queryFn: getYouTubeCookies,
    staleTime: 30_000,
  });
  const cookies = status.data?.cookies;

  const upload = useMutation({
    mutationFn: uploadYouTubeCookies,
    onSuccess: (result) => {
      queryClient.setQueryData(["youtube-cookies"], result);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      toast.success("YouTube cookies saved. The next import will use them.");
    },
  });

  const clear = useMutation({
    mutationFn: clearYouTubeCookies,
    onSuccess: (result) => {
      queryClient.setQueryData(["youtube-cookies"], result);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      toast.success("YouTube cookies removed.");
    },
  });

  if (status.isPending) return <Skeleton className="h-48 rounded-xl" />;
  if (status.isError) return <Alert>{status.error.message}</Alert>;

  const readOnly = cookies?.writable === false;
  const busy = upload.isPending || clear.isPending;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={cookies?.configured ? "default" : "outline"}>
        {cookies?.configured ? <CircleCheck strokeWidth={2.25} aria-hidden /> : <CircleExclamationPoint strokeWidth={2.25} aria-hidden />}
        {cookies?.configured ? "Cookies uploaded" : "No cookies uploaded"}
      </Badge>
      {readOnly && <Badge variant="destructive">Read-only path</Badge>}
      {cookies?.configured && cookies.updatedAt && <span className="text-xs text-muted-foreground">{formatDate(cookies.updatedAt)}{cookies.sizeBytes ? ` · ${formatSize(cookies.sizeBytes)}` : ""}</span>}
    </div>

    <p className="text-sm leading-relaxed text-muted-foreground">
      YouTube may ask the server to prove it is not a bot. A cookies.txt exported from a signed-in browser lets yt-dlp download the video and captions. The file is stored on this server with owner-only permissions and is never shown again.
    </p>

    {readOnly && <Alert>
      <CircleExclamationPoint strokeWidth={2.25} className="mr-2 inline" />
      The server&apos;s cookie path is read-only. Set <code>YOUTUBE_COOKIES_PATH</code> to a folder the service user can write, then reload this page.
    </Alert>}

    <div className="rounded-xl border-2 border-ink/20 bg-muted/40 p-3 text-sm">
      <p className="flex items-center gap-2 font-bold"><ShieldCheck strokeWidth={2.25} aria-hidden /> How to export cookies</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
        <li>Use a dedicated browser profile and sign in to youtube.com.</li>
        <li>Install a Netscape cookie exporter such as <strong>Get cookies.txt LOCALLY</strong>.</li>
        <li>Open youtube.com and export the cookies for that site as <code>cookies.txt</code>.</li>
        <li>Upload the file below. Export again if YouTube invalidates it.</li>
      </ol>
    </div>

    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="space-y-2">
        <label htmlFor="youtube-cookies-file" className="text-sm font-bold">cookies.txt</label>
        <Input
          ref={inputRef}
          id="youtube-cookies-file"
          type="file"
          accept=".txt,text/plain"
          disabled={busy || readOnly}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            upload.reset();
          }}
          className="h-auto py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:py-1 file:font-heading file:text-sm file:font-bold"
        />
        {file && <p className="text-xs text-muted-foreground">{file.name} · {formatSize(file.size)}</p>}
      </div>
      <Button
        type="button"
        disabled={!file || busy || readOnly}
        onClick={() => { if (file) upload.mutate(file); }}
      >
        <Upload strokeWidth={2.25} aria-hidden />
        {upload.isPending ? "Uploading…" : "Upload cookies"}
      </Button>
    </div>

    {upload.isError && <Alert>{upload.error.message}</Alert>}
    {clear.isError && <Alert>{clear.error.message}</Alert>}

    {cookies?.configured && <div className="flex items-center justify-between gap-3 border-t-2 border-ink/10 pt-3">
      <p className="flex items-center gap-2 text-xs text-muted-foreground"><SquarePlay strokeWidth={2.25} aria-hidden /> Remove the jar to stop using cookies.</p>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={busy || readOnly}>
            <Trash strokeWidth={2.25} aria-hidden /> Remove
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the YouTube cookies?</AlertDialogTitle>
            <AlertDialogDescription>
              Future imports that need a signed-in session will fail until you upload a new cookies.txt. Imports already running are not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep cookies</AlertDialogCancel>
            <AlertDialogAction onClick={() => clear.mutate()} disabled={clear.isPending}>Remove cookies</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>}
  </div>;
}

function formatDate(value: string): string {
  return DATE_FORMAT.format(new Date(value));
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
