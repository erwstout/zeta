import { Icon, type IconName } from "@zeta/ui";
import type { ReactNode } from "react";

export function EmptyState({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl bg-surface px-6 py-12 text-center">
      <Icon name={icon} size={32} className="text-muted" />
      <h2 className="font-display text-heading font-extrabold">{title}</h2>
      {children && <div className="max-w-sm text-muted">{children}</div>}
    </div>
  );
}
