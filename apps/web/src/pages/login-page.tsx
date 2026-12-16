import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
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

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Enter your email.")
    .pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password."),
});
type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  usePageTitle("Sign in");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const [showPassword, setShowPassword] = useState(false);
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });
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

  return (
    <main data-page="login" className="login-page paper-grid relative isolate min-h-dvh overflow-hidden bg-background">
      <div className="login-wash" aria-hidden />
      <div className="login-layout">
        <section className="login-copy">
          <SakuraScene />
          <header className="login-brand">
            <BrandTile className="login-brand-mark" />
            <span className="wordmark">Wordkeep</span>
          </header>

          <div className="login-body">
            <div className="login-intro">
              <h1>Every word, kept.</h1>
              <p className="login-subhead">A private archive for the language you meet.</p>
            </div>

            <form
              className="login-card"
              noValidate
              onSubmit={form.handleSubmit(values => mutation.mutate(values), errors => focusFirstError(form, errors))}
            >
              <Sticker tone="pink" className="login-sticker">Private archive</Sticker>

              <div className="login-field">
                <Label htmlFor="email" className="sr-only">Email</Label>
                <Input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="Enter your email"
                  autoFocus
                  {...form.register("email")}
                  {...fieldA11y("email", form.formState.errors.email)}
                />
                <FieldError id="email" error={form.formState.errors.email} />
              </div>

              <div className="login-field">
                <Label htmlFor="password" className="sr-only">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className="pr-12"
                    {...form.register("password")}
                    {...fieldA11y("password", form.formState.errors.password)}
                  />
                  <button
                    type="button"
                    aria-controls="password"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword(value => !value)}
                    className="login-reveal"
                  >
                    {showPassword ? <EyeOff strokeWidth={2.25} aria-hidden /> : <Eye strokeWidth={2.25} aria-hidden />}
                  </button>
                </div>
                <FieldError id="password" error={form.formState.errors.password} />
              </div>

              {mutation.isError && <Alert>That email and password didn&apos;t match. Try again.</Alert>}

              <Button className="login-submit w-full" size="lg" disabled={mutation.isPending}>
                {mutation.isPending ? "Signing in…" : <>Sign in <ArrowRight strokeWidth={2.25} /></>}
              </Button>
              <p className="login-privacy">Private by design. Your archive stays yours.</p>
            </form>
          </div>
        </section>

        <aside className="login-visual" aria-hidden>
          <div className="login-visual-frame">
            {/* Photograph: Hannah Olinger / Unsplash. */}
            <img
              src="/images/login-archive.webp"
              alt=""
              width={1200}
              height={1600}
              loading="eager"
              fetchPriority="high"
              decoding="async"
            />
          </div>
        </aside>
      </div>
    </main>
  );
}
