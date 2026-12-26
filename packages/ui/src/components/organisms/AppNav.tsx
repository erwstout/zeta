import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Button } from "../atoms/Button";
import { Icon, type IconName } from "../atoms/Icon";
import { IconButton } from "../atoms/IconButton";
import { Wordmark } from "../atoms/Wordmark";

export type NavDestination = "home" | "library" | "queue" | "discover" | "stats" | "settings";

export const navItems: { id: NavDestination; label: string; icon: IconName }[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "library", label: "Library", icon: "library" },
  { id: "queue", label: "Up next", icon: "queue" },
  { id: "discover", label: "Discover", icon: "discover" },
  { id: "stats", label: "Stats", icon: "stats" },
  { id: "settings", label: "Settings", icon: "settings" },
];

/** Props for one nav item's element. Take `destination` out, spread the rest onto your link. */
export interface NavLinkProps {
  destination: NavDestination;
  className: string;
  "aria-current"?: "page";
  children: ReactNode;
}

/** Items are either real links (preferred) or buttons. One of the two is required. */
type NavItemTarget =
  | {
      /**
       * Render each item as a real link (e.g. a router `<Link>`), so items get URLs,
       * open in a new tab and announce as links.
       */
      renderLink: (props: NavLinkProps) => ReactNode;
      onNavigate?: never;
    }
  | {
      /** Render items as buttons that call this. */
      onNavigate: (destination: NavDestination) => void;
      renderLink?: never;
    };

export type AppNavProps = NavItemTarget & {
  /** Current destination, or null when the page belongs to none (e.g. not found). */
  active: NavDestination | null;
  onAdd: () => void;
  /** Phone: bottom bar + floating Add. Desktop: left sidebar, Add at the top. Default "auto" switches at md. */
  layout?: "bottom" | "sidebar" | "auto";
  className?: string;
};

/** Six destinations and the persistent Add. */
export function AppNav({ active, onNavigate, renderLink, onAdd, layout = "auto", className }: AppNavProps) {
  const item = ({ destination, className, children, ...rest }: NavLinkProps) =>
    renderLink ? (
      renderLink({ destination, className, children, ...rest })
    ) : (
      <button type="button" onClick={() => onNavigate?.(destination)} className={className} {...rest}>
        {children}
      </button>
    );
  const showBottom = layout !== "sidebar";
  const showSidebar = layout !== "bottom";
  return (
    <>
      {showBottom && (
        <div className={cn(layout === "auto" && "md:hidden", className)}>
          <IconButton
            variant="primary"
            icon="plus"
            label="Add game"
            onClick={onAdd}
            className="fixed bottom-[calc(88px+env(safe-area-inset-bottom))] right-[calc(--spacing(5)+env(safe-area-inset-right))] z-40"
          />
          {/* Named, so a cover flying between pages goes under the bar, not over it. */}
          <nav
            aria-label="Main"
            className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur [view-transition-name:app-nav]"
          >
            <ul className="mx-auto flex max-w-lg">
              {navItems.map((it) => (
                <li key={it.id} className="flex-1">
                  {item({
                    destination: it.id,
                    "aria-current": active === it.id ? "page" : undefined,
                    className: cn(
                      "flex min-h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-semibold",
                      active === it.id ? "text-accent" : "text-muted hover:text-fg",
                    ),
                    children: (
                      <>
                        <Icon name={it.icon} size={22} />
                        {it.label}
                      </>
                    ),
                  })}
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
          <Button variant="primary" icon="plus" onClick={onAdd} block>
            Add game
          </Button>
          <ul className="flex flex-col gap-1">
            {navItems.map((it) => (
              <li key={it.id}>
                {item({
                  destination: it.id,
                  "aria-current": active === it.id ? "page" : undefined,
                  className: cn(
                    "flex min-h-touch w-full items-center gap-3 rounded-lg px-3 font-semibold",
                    active === it.id ? "bg-fg/10 text-fg" : "text-muted hover:bg-fg/6 hover:text-fg",
                  ),
                  children: (
                    <>
                      <Icon name={it.icon} className={active === it.id ? "text-accent" : undefined} />
                      {it.label}
                    </>
                  ),
                })}
              </li>
            ))}
          </ul>
        </nav>
      )}
    </>
  );
}
