import { Select as SelectPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";
import { useThemeStyle } from "../../theme/ThemeProvider";
import { Icon } from "./Icon";
import { fieldShell } from "./TextInput";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

/** The compact toolbar look, shared with NativeSelect. */
export const selectPill = "min-h-touch rounded-full bg-fg/10 px-4 text-small font-semibold text-fg hover:bg-fg/16";

type RootProps = Omit<ComponentProps<typeof SelectPrimitive.Root>, "children" | "value" | "defaultValue" | "onValueChange">;

/** `T` is the options' value type: onValueChange only ever gets one of them. */
export interface SelectProps<T extends string = string> extends RootProps {
  options: readonly SelectOption<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  placeholder?: string;
  /** sm: compact pill for toolbars (44px). md: full form field (48px). */
  size?: "sm" | "md";
  "aria-label"?: string;
  className?: string;
}

export function Select<T extends string = string>({
  options,
  onValueChange,
  placeholder,
  size = "md",
  className,
  "aria-label": ariaLabel,
  ...props
}: SelectProps<T>) {
  const themeStyle = useThemeStyle();
  // Radix hands back a plain string: map it to the option it came from.
  const change =
    onValueChange &&
    ((v: string) => {
      const option = options.find((o) => o.value === v);
      if (option) onValueChange(option.value);
    });
  return (
    <SelectPrimitive.Root {...props} onValueChange={change}>
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        className={cn(
          size === "md"
            ? cn(fieldShell, "flex items-center justify-between gap-2 text-left data-[placeholder]:text-muted")
            : cn(selectPill, "inline-flex items-center gap-1.5"),
          className,
        )}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon>
          <Icon name="chevron-down" size={16} className="text-muted" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={6}
          collisionPadding={8}
          style={themeStyle}
          className="z-50 font-body max-h-(--radix-select-content-available-height) max-w-(--radix-select-content-available-width) min-w-(--radix-select-trigger-width) overflow-hidden rounded-lg border border-line bg-raised p-1 text-fg shadow-float animate-fade-in"
        >
          <SelectPrimitive.Viewport>
            {options.map((o) => (
              <SelectPrimitive.Item
                key={o.value}
                value={o.value}
                className="relative flex min-h-touch cursor-pointer select-none items-center rounded-md py-2 pl-3 pr-9 text-body outline-none data-[highlighted]:bg-fg/10"
              >
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-3 text-accent">
                  <Icon name="check" size={16} />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
