import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "../src/ui/App";

test("every screen carries the synthetic label", () => {
  render(<App />);
  expect(screen.getByText(/Synthetic demo/)).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Co-op City Parking" })).toBeTruthy();
});
