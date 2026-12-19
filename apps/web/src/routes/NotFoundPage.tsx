import { Link } from "@tanstack/react-router";
import { Button } from "@zeta/ui";
import { Page } from "../components/Page.tsx";

export function NotFoundPage() {
  return (
    <Page title="Page not found">
      <p className="text-muted">That page doesn't exist.</p>
      <div>
        <Button asChild>
          <Link to="/">Go home</Link>
        </Button>
      </div>
    </Page>
  );
}
