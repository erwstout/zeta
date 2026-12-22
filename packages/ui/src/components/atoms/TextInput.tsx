import type { InputHTMLAttributes, Ref, TextareaHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

/**
 * Raised fill, accent border on focus. Shared by TextInput, Textarea and Select.
 * 16px on touch screens: iOS zooms the page into any smaller field when it gets focus.
 */
export const fieldShell =
  "w-full min-h-12 rounded-lg border border-line bg-raised px-3.5 py-3 text-body text-fg pointer-coarse:text-[16px] placeholder:text-muted outline-none transition-colors focus:border-accent focus-visible:outline-none aria-[invalid=true]:border-status-dropped disabled:opacity-50";

export function TextInput({ className, ref, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} className={cn(fieldShell, className)} {...props} />;
}

export function Textarea({ className, ref, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return <textarea ref={ref} rows={3} className={cn(fieldShell, "min-h-24 resize-y", className)} {...props} />;
}
