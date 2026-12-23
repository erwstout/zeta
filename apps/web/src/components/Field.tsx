import type { ReactNode } from "react";

/** What's wrong with a field, in words: a red border alone doesn't say. */
export const FieldError = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="text-small text-status-dropped">
    {children}
  </p>
);

export const BAD_HOURS = "Type the hours as a number, like 12 or 1.5.";
export const BAD_YEAR = "Type the year with four digits, like 2024.";

/**
 * A labelled form field. `label` wraps the control, so clicking the label
 * focuses it. Use `group` for controls that are not one input (chips).
 */
export function Field({ label, children, group }: { label: string; children: ReactNode; group?: boolean }) {
  const text = <span className="text-label font-bold uppercase text-muted">{label}</span>;
  if (group) {
    return (
      <div className="flex flex-col gap-1.5">
        {text}
        {children}
      </div>
    );
  }
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed in as children
    <label className="flex flex-col gap-1.5">
      {text}
      {children}
    </label>
  );
}
