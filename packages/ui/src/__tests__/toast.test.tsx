import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { ToastProvider, useToast } from "../index";

function Demo() {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast({ text: "Asked", duration: 60_000, action: { label: "Do it", onClick: () => toast({ text: "Done" }) } })}>
      Ask
    </button>
  );
}

it("closes a toast raised from another toast's action", async () => {
  render(<ToastProvider duration={100}><Demo /></ToastProvider>);
  await userEvent.click(screen.getByRole("button", { name: "Ask" }));
  // Past the provider's duration: its own, longer one applies.
  await new Promise((r) => setTimeout(r, 200));
  await userEvent.click(screen.getByRole("button", { name: "Do it" }));
  expect(await screen.findByText("Done")).toBeInTheDocument();
  await userEvent.hover(document.body);
  await waitFor(() => expect(screen.queryByText("Done")).not.toBeInTheDocument());
});
