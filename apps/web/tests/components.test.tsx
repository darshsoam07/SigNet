import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MorphingActionButton } from "@/components/ui/morphing-action-button";
import { Sheet } from "@/components/ui/sheet";
import { StatusPicker } from "@/components/ui/status-picker";
import { StepIndicator } from "@/components/ui/step-indicator";

describe("StepIndicator", () => {
  it("marks awaiting_approval as the current step", () => {
    render(<StepIndicator status="awaiting_approval" />);
    const step = screen.getByText("Awaiting approval").closest("li");
    expect(step?.querySelector('[aria-current="step"]')).not.toBeNull();
  });

  it("shows the failed branch", () => {
    render(<StepIndicator status="failed" />);
    expect(screen.getByText("Failed")).toBeInTheDocument();
  });
});

describe("StatusPicker", () => {
  it("is a radiogroup with arrow-key navigation", () => {
    const onChange = vi.fn();
    render(<StatusPicker value="all" onChange={onChange} />);
    const all = screen.getByRole("radio", { name: /all/i });
    expect(all).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(all, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("queued");
  });
});

describe("MorphingActionButton", () => {
  it("disables itself while running and announces state", () => {
    render(
      <MorphingActionButton
        state="running"
        idleLabel="Run agent"
        onClick={() => undefined}
      />,
    );
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("shows the approval lock state", () => {
    render(
      <MorphingActionButton
        state="awaiting"
        idleLabel="Run agent"
        onClick={() => undefined}
      />,
    );
    expect(screen.getByRole("button")).toHaveTextContent(/awaiting approval/i);
  });
});

describe("Sheet", () => {
  it("renders a modal dialog and closes on Escape", () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange} title="Approval gate">
        <p>diff</p>
      </Sheet>,
    );
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("renders nothing when closed", () => {
    render(
      <Sheet open={false} onOpenChange={() => undefined} title="Approval gate">
        <p>diff</p>
      </Sheet>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
