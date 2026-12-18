import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { HealthIndicator } from "@/components/health/HealthIndicator";
import { AgentSwitcher } from "@/components/ui/agent-switcher";
import { HoldApproveButton } from "@/components/ui/hold-approve-button";
import { MorphingActionButton } from "@/components/ui/morphing-action-button";
import { OdometerCounter } from "@/components/ui/odometer-counter";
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

describe("AgentSwitcher", () => {
  it("renders all 8 DevOps specialists simultaneously and selects on click", () => {
    const onChange = vi.fn();
    render(<AgentSwitcher value="ci_cd" onChange={onChange} />);
    expect(screen.getAllByRole("button")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: /security/i }));
    expect(onChange).toHaveBeenCalledWith("security_scanning");
  });
});

describe("OdometerCounter", () => {
  it("announces the metric label and digit value", () => {
    render(<OdometerCounter label="Awaiting approval" value={12} tone="amber" />);
    expect(screen.getByLabelText("Awaiting approval: 12")).toBeInTheDocument();
  });
});

describe("HealthIndicator", () => {
  it("renders live dependency status when orchestrator is ready", () => {
    render(
      <HealthIndicator
        state={{
          kind: "ready",
          data: {
            status: "ready",
            service: "orchestrator",
            checks: { mongodb: "ok", redis: "ok" },
          },
        }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(/orchestrator ready/i);
  });
});

describe("HoldApproveButton", () => {
  it("triggers onConfirm after holding for holdDurationMs", () => {
    vi.useFakeTimers();
    const onConfirm = vi.fn();
    render(
      <HoldApproveButton
        holdDurationMs={200}
        label="Press & Hold to Approve"
        onConfirm={onConfirm}
      />,
    );

    const btn = screen.getByRole("button", { name: /press & hold to approve/i });
    fireEvent.pointerDown(btn);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
