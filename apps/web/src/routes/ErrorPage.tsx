import type { ErrorComponentProps } from "@tanstack/react-router";
import { errorMessage } from "@zeta/shared";
import { Button } from "@zeta/ui";
import { EmptyState } from "../components/EmptyState.tsx";
import { Page } from "../components/Page.tsx";

/** Shown in place of a page that crashed or couldn't be downloaded. The nav around it keeps working. */
export function ErrorPage({ error }: ErrorComponentProps) {
  return (
    <Page title="Something went wrong">
      <EmptyState icon="warn" title="This page couldn't be shown">
        <p>Your data is safe on your server. Reloading usually fixes this.</p>
        <Button variant="primary" icon="refresh" className="mt-4" onClick={() => window.location.reload()}>
          Reload
        </Button>
        <p className="mt-4 text-small">{errorMessage(error)}</p>
      </EmptyState>
    </Page>
  );
}
