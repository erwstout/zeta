import type { ReactNode } from "react";
import { useId } from "react";
import { cn } from "../../lib/utils";

export interface SettingRowProps {
  title: string;
  hint?: ReactNode;
  /** Right-side control: a Switch, Button or ChipGroup. Receives ids for labelling. */
  trailing?: ReactNode | ((ids: { labelId: string; hintId: string }) => ReactNode);
  /** Stack the control under the text (for wide controls like a ChipGroup). */
  stacked?: boolean;
  className?: string;
}

export function SettingRow({ title, hint, trailing, stacked, className }: SettingRowProps) {
  const labelId = useId();
  const hintId = useId();
  const control = typeof trailing === "function" ? trailing({ labelId, hintId }) : trailing;
  return (
    <div className={cn("flex min-h-[62px] gap-4 py-3", stacked ? "flex-col" : "items-center", className)}>
      <div className="min-w-0 flex-1">
        <div id={labelId} className="font-semibold text-fg">
          {title}
        </div>
        {hint && (
          <div id={hintId} className="text-small text-muted">
            {hint}
          </div>
        )}
      </div>
      {control}
    </div>
  );
}
