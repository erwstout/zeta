import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes, Ref } from "react";
import { cn } from "../../lib/utils";
import { Icon, type IconName } from "./Icon";

export const iconButtonVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-full transition-[background-color,transform] active:scale-95 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        ghost: "size-touch bg-fg/12 text-fg hover:bg-fg/18",
        /** On game art: dark glass so it reads over any image. */
        overlay: "size-touch bg-shade/45 text-on-art backdrop-blur-sm hover:bg-shade/60",
        /** The floating Add button (FAB). */
        primary: "size-[58px] bg-accent text-on-accent shadow-float hover:bg-accent/90",
      },
      /** Looks smaller, for tight spots. Its hit area stays 44px. */
      compact: { true: "relative size-9 before:absolute before:-inset-[6px] before:content-['']" },
    },
    defaultVariants: { variant: "ghost" },
  },
);

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">, VariantProps<typeof iconButtonVariants> {
  icon: IconName;
  /** Spins the icon while something runs. Still for people who ask for less motion. */
  spinning?: boolean;
  /** Required: icon-only buttons need an accessible name. */
  label: string;
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({ icon, label, variant, compact, spinning, className, type, ...props }: IconButtonProps) {
  return (
    <button type={type ?? "button"} aria-label={label} title={label} className={cn(iconButtonVariants({ variant, compact }), className)} {...props}>
      <Icon name={icon} size={variant === "primary" ? 26 : 20} className={spinning ? "animate-spin motion-reduce:animate-none" : undefined} />
    </button>
  );
}
