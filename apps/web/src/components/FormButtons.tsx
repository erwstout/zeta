import { Button } from "@zeta/ui";

export interface FormButtonsProps {
  /** The submit button. */
  label: string;
  disabled: boolean;
  /** Left out: no Cancel. */
  onCancel?: () => void;
}

/** Submit and Cancel, under a small form in Settings. */
export function FormButtons({ label, disabled, onCancel }: FormButtonsProps) {
  return (
    <div className="flex gap-2">
      <Button type="submit" variant="primary" size="sm" disabled={disabled}>
        {label}
      </Button>
      {onCancel && (
        <Button type="button" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      )}
    </div>
  );
}
