"use client";

import type { RunStatus } from "@signet/contracts";
import gsap from "gsap";
import {
  BadgeCheck,
  BadgeX,
  Check,
  Copy,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import {
  ApiError,
  approveRun,
  getApproval,
  mintDevToken,
  rejectRun,
  type ActorRole,
  type ApprovalView,
} from "@/lib/api";
import { DOMAIN_META } from "@/lib/domains";
import { cn } from "@/lib/utils";

interface ApprovalDrawerProps {
  runId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fired after backend confirmation so the scene can transition. */
  onDecision: (status: RunStatus) => void;
}

const ROLES: ActorRole[] = ["viewer", "operator", "admin"];

/**
 * Approval drawer: signed dry-run diff, copyable SHA-256 digest pill
 * with live signature-verification badge, operator role status, and
 * explicit Approve / Reject controls wired to the role-checked
 * backend endpoints. GSAP timeline reveals the diff line by line.
 */
export function ApprovalDrawer({
  runId,
  open,
  onOpenChange,
  onDecision,
}: ApprovalDrawerProps) {
  const [loaded, setLoaded] = useState<{
    key: string;
    view: ApprovalView | null;
    error: string | null;
  }>({ key: "", view: null, error: null });
  const savedActor = useSyncExternalStore(
    () => () => undefined,
    () => window.localStorage.getItem("approval-actor") ?? "darsh",
    () => "darsh",
  );
  const savedRole = useSyncExternalStore(
    () => () => undefined,
    () => {
      const value = window.localStorage.getItem("approval-role");
      return value === "viewer" || value === "admin" ? value : "operator";
    },
    () => "operator",
  );
  const [actorOverride, setActorOverride] = useState<string | null>(null);
  const [roleOverride, setRoleOverride] = useState<ActorRole | null>(null);
  const actor = actorOverride ?? savedActor;
  const role = roleOverride ?? (savedRole as ActorRole);
  const setActor = setActorOverride;
  const setRole = setRoleOverride;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [decided, setDecided] = useState<{
    runId: string;
    status: RunStatus;
  } | null>(null);
  const decidedStatus =
    decided && decided.runId === runId ? decided.status : null;
  const contentRef = useRef<HTMLDivElement>(null);

  const loadKey = open && runId ? runId : "";
  const view = loaded.key === loadKey ? loaded.view : null;
  const loadError = loaded.key === loadKey ? loaded.error : null;

  useEffect(() => {
    if (!open || !runId) return;
    let cancelled = false;
    getApproval(runId)
      .then((data) => {
        if (!cancelled) setLoaded({ key: runId, view: data, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoaded({
            key: runId,
            view: null,
            error:
              err instanceof ApiError
                ? err.message
                : "Could not load approval.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, runId]);

  // GSAP timeline reveal: header, digest pill, then diff lines stagger.
  useLayoutEffect(() => {
    if (!open || !view || !contentRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap
        .timeline({ defaults: { ease: "power3.out" } })
        .fromTo(
          ".approval-head",
          { opacity: 0, y: 16 },
          { opacity: 1, y: 0, duration: 0.45 },
        )
        .fromTo(
          ".digest-pill",
          { opacity: 0, scale: 0.96 },
          { opacity: 1, scale: 1, duration: 0.4 },
          "-=0.2",
        )
        .fromTo(
          ".diff-line",
          { opacity: 0, x: -12 },
          { opacity: 1, x: 0, duration: 0.35, stagger: 0.045 },
          "-=0.15",
        )
        .fromTo(
          ".approval-controls",
          { opacity: 0, y: 14 },
          { opacity: 1, y: 0, duration: 0.45 },
          "-=0.1",
        );
    }, contentRef);
    return () => ctx.revert();
  }, [open, view]);

  const copyDigest = useCallback(async () => {
    if (!view?.dryRun) return;
    await navigator.clipboard.writeText(view.dryRun.digest);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }, [view]);

  const decide = async (decision: "approve" | "reject") => {
    if (!runId) return;
    setBusy(decision);
    setActionError(null);
    try {
      window.localStorage.setItem("approval-actor", actor);
      window.localStorage.setItem("approval-role", role);
      const token = await mintDevToken(actor.trim() || "operator", role);
      const result =
        decision === "approve"
          ? await approveRun(runId, token, note, view?.dryRun?.digest)
          : await rejectRun(runId, token, note, view?.dryRun?.digest);
      setDecided({ runId, status: result.status });
      onDecision(result.status);
      const refreshed = await getApproval(runId);
      setLoaded({ key: runId, view: refreshed, error: null });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Decision failed.",
      );
    } finally {
      setBusy(null);
    }
  };

  const dryRun = view?.dryRun ?? null;
  const alreadyDecided = Boolean(view?.decision) || decidedStatus !== null;
  const canDecide = role === "operator" || role === "admin";

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Approval gate"
      description="Mutating actions are halted. Review the signed dry-run diff before deciding."
    >
      <div ref={contentRef} className="grid gap-5">
        {loadError && (
          <p
            role="alert"
            className="rounded-lg border border-status-failed/50 bg-status-failed/10 px-3.5 py-2.5 text-sm text-status-failed"
          >
            {loadError}
          </p>
        )}
        {!view && !loadError && (
          <p className="text-sm text-muted-foreground">
            Loading signed dry-run diff…
          </p>
        )}

        {view && (
          <>
            <div className="approval-head grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-status-awaiting-approval/60 bg-status-awaiting-approval/15 text-status-awaiting-approval">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold">
                    {DOMAIN_META[view.domain].role}
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {view.runId} · {view.domain} · {view.status}
                  </p>
                </div>
                {view.signatureValid ? (
                  <Badge variant="done" className="ml-auto">
                    <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    signature verified
                  </Badge>
                ) : (
                  <Badge variant="failed" className="ml-auto">
                    <BadgeX className="h-3.5 w-3.5" aria-hidden="true" />
                    signature invalid
                  </Badge>
                )}
              </div>

              {dryRun && (
                <button
                  type="button"
                  onClick={copyDigest}
                  aria-label={`Copy SHA-256 digest ${dryRun.digest}`}
                  className="digest-pill group flex items-center gap-2 rounded-full border border-primary/40 bg-primary/10 py-2 pl-4 pr-3 text-left transition-all duration-300 hover:border-primary/70 hover:shadow-[0_0_24px_rgba(34,211,238,0.3)]"
                >
                  <span className="font-mono text-[11px] uppercase tracking-wider text-primary">
                    sha256
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                    0x{dryRun.digest}
                  </span>
                  {copied ? (
                    <Check className="h-4 w-4 shrink-0 text-status-done" aria-hidden="true" />
                  ) : (
                    <Copy
                      className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary"
                      aria-hidden="true"
                    />
                  )}
                </button>
              )}
              {dryRun && (
                <p className="font-mono text-[11px] text-muted-foreground">
                  {dryRun.algorithm} · sig 0x{dryRun.signature.slice(0, 24)}… ·
                  generated {new Date(dryRun.generatedAt).toLocaleTimeString()}
                </p>
              )}
            </div>

            {dryRun && (
              <section aria-label="Dry-run diff">
                <h3 className="mb-2 text-sm font-semibold">
                  Dry-run diff ({dryRun.actions.length} mutating action
                  {dryRun.actions.length === 1 ? "" : "s"})
                </h3>
                <div className="log-scroll overflow-x-auto rounded-lg border border-border bg-obsidian-950/95 p-4 font-mono text-[12.5px] leading-relaxed">
                  {dryRun.diffText.split("\n").map((line, index) => (
                    <p
                      key={index}
                      className={cn(
                        "diff-line whitespace-pre",
                        line.startsWith("+") && "text-status-done",
                        line.startsWith("-") && "text-status-failed",
                        line.startsWith("@@") && "text-primary",
                        !line.startsWith("+") &&
                          !line.startsWith("-") &&
                          !line.startsWith("@@") &&
                          "text-muted-foreground",
                      )}
                    >
                      {line}
                    </p>
                  ))}
                </div>
                <ul className="mt-3 grid gap-2" aria-label="Mutating actions">
                  {dryRun.actions.map((action) => (
                    <li
                      key={action.actionId}
                      className="glass-soft flex items-center gap-3 rounded-lg px-3.5 py-2.5"
                    >
                      <ShieldAlert
                        className="h-4 w-4 shrink-0 text-status-awaiting-approval"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 text-sm">
                        <span className="font-medium">{action.title}</span>
                        <span className="block font-mono text-[11px] text-muted-foreground">
                          {action.actionId} · {action.kind}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section
              aria-label="Operator decision"
              className="approval-controls grid gap-4 border-t border-border pt-5"
            >
              <div className="flex flex-wrap items-center gap-3">
                <label className="grid gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    Actor
                  </span>
                  <input
                    value={actor}
                    onChange={(event) => setActor(event.target.value)}
                    className="h-9 w-36 rounded-md border border-input bg-obsidian-900/80 px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label="Actor name"
                  />
                </label>
                <div className="grid gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    Role
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Operator role"
                    className="flex gap-1.5"
                  >
                    {ROLES.map((option) => (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={role === option}
                        onClick={() => setRole(option)}
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-xs font-medium capitalize transition-all duration-300",
                          role === option
                            ? "border-primary/70 bg-primary/15 text-primary shadow-[0_0_16px_rgba(34,211,238,0.3)]"
                            : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </div>
                <p
                  role="status"
                  className={cn(
                    "ml-auto inline-flex items-center gap-1.5 text-xs font-medium",
                    canDecide ? "text-status-done" : "text-status-awaiting-approval",
                  )}
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  {canDecide
                    ? `${role} may approve / reject`
                    : "viewer is read-only"}
                </p>
              </div>

              <label className="grid gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Decision note (recorded immutably)
                </span>
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  rows={2}
                  maxLength={2000}
                  placeholder="Why is this safe to apply — or why not?"
                  className="w-full resize-y rounded-lg border border-input bg-obsidian-900/80 px-3.5 py-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>

              {actionError && (
                <p
                  role="alert"
                  className="rounded-lg border border-status-failed/50 bg-status-failed/10 px-3.5 py-2.5 text-sm text-status-failed"
                >
                  {actionError}
                </p>
              )}

              {alreadyDecided ? (
                <p
                  role="status"
                  className={cn(
                    "rounded-lg border px-3.5 py-3 text-sm font-medium",
                    (decidedStatus ?? view.status) === "done"
                      ? "border-primary/50 bg-primary/10 text-primary"
                      : "border-status-failed/50 bg-status-failed/10 text-status-failed",
                  )}
                >
                  {view.decision
                    ? `${view.decision.decision} by ${view.decision.decidedBy} (${view.decision.role}) · decision ${view.decision.decisionId} · immutable`
                    : `Decision recorded · run ${decidedStatus}`}
                </p>
              ) : (
                <div className="flex gap-3">
                  <Button
                    variant="default"
                    size="lg"
                    className="flex-1"
                    disabled={busy !== null || !view.signatureValid}
                    onClick={() => void decide("approve")}
                  >
                    <Check aria-hidden="true" />
                    {busy === "approve" ? "Approving…" : "Approve & resume"}
                  </Button>
                  <Button
                    variant="destructive"
                    size="lg"
                    className="flex-1"
                    disabled={busy !== null}
                    onClick={() => void decide("reject")}
                  >
                    <BadgeX aria-hidden="true" />
                    {busy === "reject" ? "Rejecting…" : "Reject & cancel"}
                  </Button>
                </div>
              )}
              {!view.signatureValid && !alreadyDecided && (
                <p className="text-xs text-status-failed">
                  Signature verification failed — approval is disabled. The
                  backend will refuse this diff with 409.
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </Sheet>
  );
}
