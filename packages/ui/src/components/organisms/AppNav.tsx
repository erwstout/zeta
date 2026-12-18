import { cn } from "../../lib/utils";
import { Button } from "../atoms/Button";
import { Icon, type IconName } from "../atoms/Icon";
import { IconButton } from "../atoms/IconButton";
import { Wordmark } from "../atoms/Wordmark";

export type NavDestination = "home" | "library" | "queue" | "stats" | "settings";

export const navItems: { id: NavDestination; label: string; icon: IconName }[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "library", label: "Library", icon: "library" },
  { id: "queue", label: "Up next", icon: "queue" },
  { id: "stats", label: "Stats", icon: "stats" },
  { id: "settings", label: "Settings", icon: "settings" },
];

export interface AppNavProps {
  active: NavDestination;
  onNavigate: (id: NavDestination) => void;
  onAdd: () => void;
  /** Phone: bottom bar + floating Add. Desktop: left sidebar, Add at the top. Default "auto" switches at md. */
  layout?: "bottom" | "sidebar" | "auto";
  className?: string;
}

/** Five destinations and the persistent Add. */
export function AppNav({ active, onNavigate, onAdd, layout = "auto", className }: AppNavProps) {
  const showBottom = layout !== "sidebar";
  const showSidebar = layout !== "bottom";
  return (
    <>
      {showBottom && (
        <div className={cn(layout === "auto" && "md:hidden", className)}>
          <IconButton variant="primary" icon="plus" label="Add game" onClick={onAdd} className="fixed bottom-[88px] right-5 z-40" />
          <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
            <ul className="mx-auto flex max-w-lg">
              {navItems.map((it) => (
                <li key={it.id} className="flex-1">
                  <button
                    type="button"
                    aria-current={active === it.id ? "page" : undefined}
                    onClick={() => onNavigate(it.id)}
                    className={cn(
                      "flex min-h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-semibold",
                      active === it.id ? "text-accent" : "text-muted hover:text-fg",
                    )}
                  >
                    <Icon name={it.icon} size={22} />
                    {it.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      )}
      {showSidebar && (
        <nav
          aria-label="Main sidebar"
          className={cn(
            "sticky top-0 h-dvh w-60 shrink-0 flex-col gap-6 border-r border-line bg-bg p-5",
            layout === "auto" ? "hidden md:flex" : "flex",
            className,
          )}
        >
          <Wordmark size={20} className="px-2 pt-1" />
          <Button variant="primary" icon="plus" onClick={onAdd} block>Add game</Button>
          <ul className="flex flex-col gap-1">
            {navItems.map((it) => (
              <li key={it.id}>
                <button
                  type="button"
                  aria-current={active === it.id ? "page" : undefined}
                  onClick={() => onNavigate(it.id)}
                  className={cn(
                    "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 font-semibold",
                    active === it.id ? "bg-fg/10 text-fg" : "text-muted hover:bg-fg/6 hover:text-fg",
                  )}
                >
                  <Icon name={it.icon} className={active === it.id ? "text-accent" : undefined} />
                  {it.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </>
  );
}
