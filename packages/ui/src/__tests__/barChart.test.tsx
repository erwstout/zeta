import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { BarChart } from "../components/molecules/BarChart";

const bars = [
  { label: "J", name: "January", value: 5 },
  { label: "F", name: "February", value: 20 },
  { label: "M", name: "March", value: 0 },
];

it("starts on the tallest bar and moves by click and arrow keys", async () => {
  render(<BarChart title="Playtime" bars={bars} format={(v) => `${v}h`} />);
  expect(screen.getByRole("group", { name: "Playtime" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "February: 20h" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("20h")).toBeInTheDocument();
  await userEvent.tab();
  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  const march = screen.getByRole("button", { name: "March: 0h" });
  expect(march).toHaveFocus();
  expect(march).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "January: 5h" }));
  expect(screen.getByText("5h")).toBeInTheDocument();
});

it("follows the arrow keys with the mouse on the chart, and leaves Alt+Left to the browser", async () => {
  render(<BarChart title="Playtime" bars={bars} format={(v) => `${v}h`} />);
  await userEvent.click(screen.getByRole("button", { name: "January: 5h" }));
  await userEvent.keyboard("{ArrowRight}");
  expect(screen.getByText("20h")).toBeInTheDocument();
  await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
  expect(screen.getByRole("button", { name: "February: 20h" })).toHaveFocus();
});

it("draws no bar for zero", () => {
  const { container } = render(<BarChart title="Playtime" bars={bars} format={String} />);
  expect(container.querySelectorAll("[data-bar]")).toHaveLength(2);
});
