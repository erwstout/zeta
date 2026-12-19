import { Link } from "@tanstack/react-router";
import { Button, ScreenHeader } from "@zeta/ui";

export function NotFoundPage() {
  return (
    <div className="flex flex-col items-start gap-6">
      <ScreenHeader title="Page not found" />
      <p className="text-muted">That page doesn't exist.</p>
      <Button asChild>
        <Link to="/">Go home</Link>
      </Button>
    </div>
  );
}
