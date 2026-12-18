import { Label as LabelPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

/** Field label. `caps` gives the small uppercase "label" type style. */
export function Label({ className, caps, ...props }: ComponentProps<typeof LabelPrimitive.Root> & { caps?: boolean }) {
  return (
    <LabelPrimitive.Root
      className={cn(caps ? "text-label font-bold uppercase text-muted" : "text-small font-semibold text-fg", className)}
      {...props}
    />
  );
}
