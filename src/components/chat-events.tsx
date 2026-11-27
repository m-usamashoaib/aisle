import type { ChatEvent } from "@/lib/agent/events";
import type { Proposal, Ticket } from "@/lib/store/types";
import { RichText } from "./rich-text";

type ToolEvent = Extract<ChatEvent, { type: "tool" }>;

const formatArgs = (args: Record<string, unknown>) =>
  Object.entries(args)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
    .join(" · ");

/** Consecutive tool calls, shown as the agent's working steps. */
export function ToolSteps({ steps }: { steps: ToolEvent[] }) {
  return (
    <div className="ml-10 rounded-lg border border-agent/15 bg-agent-soft/60 px-3 py-2">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-agent/80">Agent steps</p>
      <ol className="space-y-1">
        {steps.map((s) => (
          <li key={s.id} className="flex items-start gap-2 font-mono text-[11.5px] leading-5">
            <span className={s.ok ? "text-agent" : "text-bad"} aria-label={s.ok ? "succeeded" : "refused"}>
              {s.ok ? "✓" : "✕"}
            </span>
            <span className="min-w-0">
              <span className="font-semibold text-agent">{s.name}</span>
              {Object.keys(s.args).length > 0 && <span className="text-muted">({formatArgs(s.args)})</span>}
              <span className="text-muted"> → </span>
              <span className={s.ok ? "text-ink" : "text-bad"}>{s.summary}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-[14.5px] leading-relaxed text-white">
        {text}
      </p>
    </div>
  );
}

export function AgentAvatar() {
  return (
    <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-bold text-white" aria-hidden>
      J&amp;
    </span>
  );
}

export function AssistantBubble({ text, streaming }: { text: string; streaming?: boolean }) {
  return (
    <div className="flex gap-3">
      <AgentAvatar />
      <div className="min-w-0 max-w-[85%] text-[14.5px] leading-relaxed text-stone-800">
        <RichText text={text} />
        {streaming && <span className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse bg-accent/60" />}
      </div>
    </div>
  );
}

export function Typing() {
  return (
    <div className="flex gap-3">
      <AgentAvatar />
      <p className="typing flex items-center gap-1 pt-2 text-accent" aria-label="The assistant is working">
        <span className="size-1.5 rounded-full bg-current" />
        <span className="size-1.5 rounded-full bg-current" />
        <span className="size-1.5 rounded-full bg-current" />
      </p>
    </div>
  );
}

const KIND_LABEL: Record<Proposal["kind"], string> = { return: "Return", exchange: "Exchange", cancel: "Cancellation" };

export function ProposalCard({
  proposal,
  onDecide,
  deciding,
}: {
  proposal: Proposal;
  onDecide: (id: string, decision: "confirm" | "decline") => void;
  deciding: boolean;
}) {
  const pending = proposal.status === "pending";
  const badge = {
    pending: "bg-warn-soft text-warn",
    confirmed: "bg-ok-soft text-ok",
    declined: "bg-stone-100 text-muted",
    failed: "bg-bad-soft text-bad",
  }[proposal.status];
  const label = { pending: "Needs your OK", confirmed: "Confirmed", declined: "Declined", failed: "Couldn't complete" }[proposal.status];

  return (
    <div className={`ml-10 max-w-md rounded-xl border bg-white p-4 shadow-sm ${pending ? "border-accent/40" : "border-line"}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">{KIND_LABEL[proposal.kind]} request</p>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge}`}>{label}</span>
      </div>
      <p className="mt-1.5 font-semibold leading-snug">{proposal.title}</p>
      <ul className="mt-2 space-y-1 text-[13px] text-stone-700">
        {proposal.details.map((d) => (
          <li key={d} className="flex gap-2">
            <span className="text-muted">•</span>
            {d}
          </li>
        ))}
      </ul>
      {pending ? (
        <div className="mt-3.5 flex gap-2">
          <button
            type="button"
            disabled={deciding}
            onClick={() => onDecide(proposal.id, "confirm")}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-strong disabled:opacity-50"
          >
            Confirm
          </button>
          <button
            type="button"
            disabled={deciding}
            onClick={() => onDecide(proposal.id, "decline")}
            className="rounded-lg border border-line-strong px-4 py-2 text-sm font-medium transition hover:bg-stone-50 disabled:opacity-50"
          >
            Decline
          </button>
        </div>
      ) : null}
      <p className="mt-3 border-t border-line pt-2 text-[11px] text-muted">
        The assistant can only propose this. Nothing changes until you press Confirm, and the store re-checks its rules when you do.
      </p>
    </div>
  );
}

export function ActionResult({ ok, declined, text }: { ok: boolean; declined?: boolean; text: string }) {
  const tone = declined ? "bg-stone-100 text-muted" : ok ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad";
  return (
    <div className={`ml-10 flex max-w-md gap-2 rounded-lg px-3 py-2 text-[13px] leading-snug ${tone}`}>
      <span aria-hidden>{declined ? "–" : ok ? "✓" : "!"}</span>
      <span className="text-stone-800">{text}</span>
    </div>
  );
}

export function HandoffCard({ ticket }: { ticket: Ticket }) {
  return (
    <div className="ml-10 max-w-md rounded-xl border border-agent/25 bg-agent-soft/50 p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-agent">Handed to a person · {ticket.id}</p>
      <p className="mt-1.5 text-[13px] leading-snug text-stone-700">{ticket.summary}</p>
      <p className="mt-2 text-[11px] text-muted">A teammate replies by email within one business day. It shows up in the store owner view.</p>
    </div>
  );
}
