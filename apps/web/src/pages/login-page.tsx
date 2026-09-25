import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, LockKey, Sparkle } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login, sessionQuery } from "@/features/auth/auth";

const loginSchema = z.object({ username: z.string().trim().min(1, "Enter your username."), password: z.string().min(1, "Enter your password.") });
type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { username: "", password: "" } });
  const mutation = useMutation({
    mutationFn: login,
    onSuccess: async data => {
      queryClient.setQueryData(sessionQuery.queryKey, data);
      const next = params.get("next");
      await navigate(next?.startsWith("/") && !next.startsWith("//") ? next : "/inbox", { replace: true });
    },
  });
  useEffect(() => {
    const next = params.get("next");
    const destination = next?.startsWith("/") && !next.startsWith("//") ? next : "/inbox";
    queryClient.fetchQuery(sessionQuery).then(() => navigate(destination, { replace: true })).catch(() => undefined);
  }, [navigate, queryClient, params]);

  return <main className="grid min-h-dvh lg:grid-cols-[1.08fr_0.92fr]">
    <section className="relative flex min-h-[45dvh] flex-col justify-between overflow-hidden border-b-2 border-ink bg-primary p-6 text-primary-foreground lg:min-h-dvh lg:border-b-0 lg:border-r-2 lg:p-12 xl:p-16">
      <div className="absolute -right-20 -top-20 size-64 rotate-12 border-2 border-ink bg-secondary opacity-35" aria-hidden="true" />
      <div className="relative flex items-center gap-3 font-black"><span className="grid size-10 place-items-center overflow-hidden border-2 border-ink bg-primary shadow-hard-sm"><img src="/icons/wordkeep-mark.svg" alt="" className="size-10" /></span>WORDKEEP</div>
      <div className="relative max-w-3xl py-14 lg:py-0"><p className="font-mono text-xs font-bold uppercase tracking-[0.18em]">Personal language archive / 001</p><h1 className="mt-5 max-w-[12ch] text-[clamp(3rem,6.6vw,6rem)] font-black leading-[0.92] tracking-[-0.04em]">Keep the moment a word became yours.</h1><p className="mt-7 max-w-[52ch] text-base font-medium leading-relaxed text-primary-foreground/80 lg:text-lg">Save the screenshots, surrounding phrases, and personal notes that make vocabulary worth remembering.</p></div>
      <div className="relative flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.14em]"><LockKey weight="fill" /> Private by design <Sparkle weight="fill" className="ml-3" /> No background AI</div>
    </section>
    <section className="paper-grid grid place-items-center p-6 py-14 lg:p-14">
      <form className="w-full max-w-md border-2 border-ink bg-card p-6 shadow-hard-xl sm:p-9" onSubmit={form.handleSubmit(values => mutation.mutate(values))}>
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-primary">Authorized keeper only</p><h2 className="mt-3 text-4xl font-black tracking-[-0.04em]">Welcome back.</h2><p className="mt-3 max-w-sm leading-relaxed text-muted-foreground">Sign in to continue curating your private archive.</p>
        <div className="mt-9 space-y-5">
          <div className="space-y-2"><Label htmlFor="username">Username</Label><Input id="username" autoComplete="username" autoFocus {...form.register("username")} />{form.formState.errors.username && <p className="text-sm font-semibold text-destructive">{form.formState.errors.username.message}</p>}</div>
          <div className="space-y-2"><Label htmlFor="password">Password</Label><Input id="password" type="password" autoComplete="current-password" {...form.register("password")} />{form.formState.errors.password && <p className="text-sm font-semibold text-destructive">{form.formState.errors.password.message}</p>}</div>
          {mutation.isError && <Alert>The username or password is incorrect.</Alert>}
          <Button className="w-full" size="lg" disabled={mutation.isPending}>{mutation.isPending ? "Opening archive…" : <>Enter the archive <ArrowRight weight="bold" /></>}</Button>
        </div>
      </form>
    </section>
  </main>;
}
