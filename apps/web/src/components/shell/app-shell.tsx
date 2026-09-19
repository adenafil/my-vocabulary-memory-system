import { BookOpenText, Moon, SignOut, Sun } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { logout } from "@/features/auth/auth";
import { useTheme } from "@/features/theme/theme-provider";

export function AppShell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: async () => {
      queryClient.clear();
      await navigate("/login", { replace: true });
    },
    onError: () => toast.error("Could not end the session."),
  });

  return <div className="min-h-dvh">
    <header className="sticky top-0 z-30 flex h-[70px] items-center justify-between border-b-2 border-ink bg-background px-4 md:px-8">
      <Link to="/inbox" className="group flex items-center gap-3 font-black tracking-[-0.035em]" aria-label="Wordkeep inbox">
        <span className="grid size-9 place-items-center border-2 border-ink bg-primary text-primary-foreground shadow-hard-sm transition-transform group-active:translate-x-0.5 group-active:translate-y-0.5 group-active:shadow-none"><BookOpenText size={20} weight="fill" /></span>
        <span className="text-lg">WORDKEEP</span>
      </Link>
      <div className="flex items-center gap-2">
        <span className="mr-2 hidden font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground md:inline">Private vocabulary archive</span>
        <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={`Use ${theme === "dark" ? "light" : "dark"} theme`}>
          {theme === "dark" ? <Sun weight="bold" /> : <Moon weight="bold" />}
        </Button>
        <Button variant="ghost" size="icon" onClick={() => logoutMutation.mutate()} disabled={logoutMutation.isPending} aria-label="Log out"><SignOut weight="bold" /></Button>
      </div>
    </header>
    <Outlet />
  </div>;
}
