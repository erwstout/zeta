import { Switch as SwitchPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

/** On is always accent. */
export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        // 50x30 track inside a 44px-tall hit area via the ::before trick
        "relative inline-flex h-[30px] w-[50px] shrink-0 cursor-pointer items-center rounded-full p-[3px] transition-colors",
        "before:absolute before:-inset-y-[7px] before:inset-x-0 before:content-['']",
        "bg-fg/20 data-[state=checked]:bg-accent disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-6 rounded-full bg-bg transition-transform data-[state=checked]:translate-x-5" />
    </SwitchPrimitive.Root>
  );
}
