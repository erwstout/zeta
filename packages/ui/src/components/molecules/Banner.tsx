import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Button } from "../atoms/Button";
import { Icon } from "../atoms/Icon";

export interface BannerProps {
  tone?: "info" | "warn";
  title?: string;
  children: ReactNode;
  action?: { label: string; onClick: () => void };
  className?: string;
}

export function Banner({ tone = "info", title, children, action, className }: BannerProps) {
  return (
    <div
      role={tone === "warn" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-xl p-4",
        tone === "warn" ? "bg-status-paused/12 text-fg" : "bg-surface text-fg",
        className,
      )}
    >
      <Icon name={tone === "warn" ? "warn" : "info"} className={tone === "warn" ? "text-status-paused" : "text-accent"} />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        <div className="text-small text-muted">{children}</div>
      </div>
      {action && (
        <Button size="sm" onClick={action.onClick} className="-my-1">
          {action.label}
        </Button>
      )}
    </div>
  );
}
