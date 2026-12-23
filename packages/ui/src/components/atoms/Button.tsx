import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ButtonHTMLAttributes, Ref } from "react";
import { cn } from "../../lib/utils";
import { Icon, type IconName } from "./Icon";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-bold transition-[background-color,opacity,transform] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        /** The one main action on a screen. */
        primary: "bg-accent text-on-accent hover:bg-accent/90",
        /** Everything else. */
        ghost: "bg-fg/12 text-fg hover:bg-fg/18",
        /** Adds or empty-slot actions. */
        dashed: "border border-dashed border-line bg-transparent text-muted hover:text-fg hover:border-muted",
      },
      size: {
        md: "min-h-12 px-5 text-body",
        sm: "min-h-touch px-4 text-small",
      },
      block: { true: "w-full" },
    },
    defaultVariants: { variant: "ghost", size: "md" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Optional leading icon. */
  icon?: IconName;
  /** Render the child element instead (e.g. a router link) with button styles. */
  asChild?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({ variant, size, block, icon, asChild, className, children, type, ...props }: ButtonProps) {
  const cls = cn(buttonVariants({ variant, size, block }), className);
  const iconEl = icon && <Icon name={icon} size={size === "sm" ? 18 : 20} />;
  if (asChild)
    return (
      <Slot.Root className={cls} {...props}>
        {iconEl}
        <Slot.Slottable>{children}</Slot.Slottable>
      </Slot.Root>
    );
  return (
    <button type={type ?? "button"} className={cls} {...props}>
      {iconEl}
      {children}
    </button>
  );
}
