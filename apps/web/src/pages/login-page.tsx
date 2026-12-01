import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Eye, EyeSlash } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { BrandTile } from "@/components/brand/sakura-mark";
import { SakuraScene } from "@/components/brand/sakura-atmosphere";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldError, fieldA11y, focusFirstError } from "@/components/ui/form-field";
import { Label } from "@/components/ui/label";
import { Sticker } from "@/components/ui/sticker";
import { login, sessionQuery } from "@/features/auth/auth";
import { usePageTitle } from "@/lib/use-page-title";

const loginSchema = z.object({ username: z.string().trim().min(1, "Enter your username."), password: z.string().min(1, "Enter your password.") });
type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  usePageTitle("Sign in");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const [showPassword, setShowPassword] = useState(false);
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

  return <main data-page="login" className="sakura-login relative isolate grid min-h-dvh place-items-center overflow-hidden bg-background p-6">
      <SakuraScene />
      <div aria-hidden className="rainbow-strip fixed inset-x-0 top-0 h-1.5 border-b-2 border-ink" />
      <form className="sakura-login-card relative z-10 w-full max-w-sm rounded-2xl border-2 border-ink bg-card p-6 shadow-hard-lg sm:p-8" onSubmit={form.handleSubmit(values => mutation.mutate(values), errors => focusFirstError(form, errors))}>
        <Sticker tone="pink" className="absolute -top-3.5 right-6">Private archive</Sticker>
        <div className="wordmark flex items-center justify-center gap-2 text-lg font-bold tracking-[-0.03em]"><BrandTile className="size-9" />Wordkeep</div>
        <h1 className="mt-6 text-center text-3xl font-black tracking-[-0.04em]">Welcome back.</h1><p className="mt-2 text-center leading-relaxed text-muted-foreground">Good to see you again. Sign in to pick up where you left off.</p>
        <p className="broadsheet-login-tagline">All the words fit to print</p>
        <div className="mt-8 space-y-5">
          <div className="space-y-2"><Label htmlFor="username">Username</Label><Input id="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus {...form.register("username")} {...fieldA11y("username", form.formState.errors.username)} /><FieldError id="username" error={form.formState.errors.username} /></div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" className="pr-12" {...form.register("password")} {...fieldA11y("password", form.formState.errors.password)} />
              <button
                type="button"
                aria-controls="password"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword(value => !value)}
                className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40"
              >
                {showPassword ? <EyeSlash weight="bold" aria-hidden /> : <Eye weight="bold" aria-hidden />}
              </button>
            </div>
            <FieldError id="password" error={form.formState.errors.password} />
          </div>
          {mutation.isError && <Alert>That username and password didn&apos;t match. Try again.</Alert>}
          <Button className="w-full" size="lg" disabled={mutation.isPending}>{mutation.isPending ? "Signing in…" : <>Sign in <ArrowRight weight="bold" /></>}</Button>
        </div>
      </form>
    </main>;
}
