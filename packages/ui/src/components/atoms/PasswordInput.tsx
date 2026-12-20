import { type InputHTMLAttributes, type Ref, useState } from "react";
import { cn } from "../../lib/utils";
import { Icon } from "./Icon";
import { fieldShell } from "./TextInput";

export interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  ref?: Ref<HTMLInputElement>;
  /** Show the password as text. Leave out to let the eye button manage it. */
  revealed?: boolean;
  onRevealedChange?: (revealed: boolean) => void;
}

/** A password field with a show/hide button. */
export function PasswordInput({ className, ref, revealed, onRevealedChange, ...props }: PasswordInputProps) {
  const [own, setOwn] = useState(false);
  const shown = revealed ?? own;
  const toggle = () => {
    setOwn(!shown);
    onRevealedChange?.(!shown);
  };
  return (
    <div className="relative">
      <input
        ref={ref}
        type={shown ? "text" : "password"}
        // Shown passwords shouldn't be spell-checked or sent to a spelling service.
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        className={cn(fieldShell, "pr-12", className)}
        {...props}
      />
      <button
        type="button"
        onClick={toggle}
        // A fixed name plus aria-pressed: read as "Show password, toggle button, pressed".
        aria-label="Show password"
        aria-pressed={shown}
        title={shown ? "Hide password" : "Show password"}
        disabled={props.disabled}
        className="absolute inset-y-0 right-1 my-auto flex size-10 items-center justify-center rounded-md text-muted transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
      >
        <Icon name={shown ? "hide" : "show"} />
      </button>
    </div>
  );
}
