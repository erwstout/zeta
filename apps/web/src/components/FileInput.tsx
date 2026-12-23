import { cn } from "@zeta/ui";
import type { InputHTMLAttributes } from "react";

export interface FileInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "onChange" | "value"> {
  onPick: (file: File | null) => void;
}

/** The browser's file picker, with its button styled like ours. */
export function FileInput({ onPick, className, ...props }: FileInputProps) {
  return (
    <input
      type="file"
      onChange={(e) => onPick(e.target.files?.[0] ?? null)}
      className={cn(
        "min-w-0 max-w-full text-small text-muted file:mr-3 file:min-h-touch file:rounded-full file:border-0 file:bg-fg/12 file:px-4 file:font-bold file:text-fg",
        className,
      )}
      {...props}
    />
  );
}
