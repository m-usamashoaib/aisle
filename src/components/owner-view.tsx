"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { ChatEvent } from "@/lib/agent/events";
import type { Proposal, PublicSandbox } from "@/lib/store/types";

type ConversationSummary = {
  id: string;
  events: ChatEvent[];
  usage: { modelCalls: number; inputTokens: number; outputTokens: number };
  createdAt: string;
  updatedAt: string;
};

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

function Transcript({ events, proposals }: { events: ChatEvent[]; proposals: Map<string, Proposal> }) {
  return (
    <ol className="space-y-2 text-[13px] leading-snug">
      {events.map((ev) => {
        if (ev.type === "user")
          return (
            <li key={ev.id} className="flex gap-2">
              <span className="w-20 shrink-0 font-semibold">Customer</span>
              <span className="whitespace-pre-wrap">{ev.text}</span>
            </li>
          );
        if (ev.type === "assistant")
          return (
            <li key={ev.id} className="flex gap-2">
              <span className="w-20 shrink-0 font-semibold text-accent">Assistant</span>
              <span className="whitespace-pre-wrap text-stone-700">{ev.text.replace(/\*\*/g, "")}</span>
            </li>
          );
        if (ev.type === "tool")
          return (
            <li key={ev.id} className="flex gap-2 font-mono text-[11.5px]">
              <span className="w-20 shrink-0 font-sans text-[13px] font-semibold text-agent">Tool</span>
              <span>
                <span className={ev.ok ? "text-agent" : "text-bad"}>{ev.name}</span>
                <span className="text-muted">{JSON.stringify(ev.args)} → </span>
                <span className={ev.ok ? "" : "text-bad"}>{ev.summary}</span>
              </span>
            </li>
          );
        if (ev.type === "proposal") {
          const p = proposals.get(ev.proposalId);
          return (
            <li key={ev.id} className="flex gap-2">
              <span className="w-20 shrink-0 font-semibold text-warn">Proposed</span>
              <span>
                {p?.title ?? ev.proposalId} <span className="text-muted">({p?.status})</span>
              </span>
            </li>
          );
        }
        if (ev.type === "action")
          return (
            <li key={ev.id} className="flex gap-2">
              <span className={`w-20 shrink-0 font-semibold ${ev.declined ? "text-muted" : ev.ok ? "text-ok" : "text-bad"}`}>{ev.declined ? "Declined" : ev.ok ? "Done" : "Failed"}</span>
              <span className="text-stone-700">{ev.text}</span>
            </li>
          );
        return (
          <li key={ev.id} className="flex gap-2">
            <span className="w-20 shrink-0 font-semibold text-agent">Handoff</span>
            <span>Ticket {ev.ticket.id}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * What a store owner would look at: tickets that need a person, every action the
 * agent proposed and what the customer decided, full transcripts with tool calls,
 * and model usage. Scoped to this visitor's own demo store.
 */
export function OwnerView() {
  const [data, setData] = useState<{ sandbox: PublicSandbox; conversations: ConversationSummary[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/state?all=1")
      .then((r) => r.json())
      .then(setData)
      .catch(() => setError("Couldn't load the store owner view. Refresh to try again."));
  }, []);

  const proposals = new Map(data?.sandbox.proposals.map((p) => [p.id, p]));
  const totals = data?.conversations.reduce(
    (t, c) => ({
      calls: t.calls + c.usage.modelCalls,
      tokens: t.tokens + c.usage.inputTokens + c.usage.outputTokens,
      messages: t.messages + c.events.filter((e) => e.type === "user").length,
      tools: t.tools + c.events.filter((e) => e.type === "tool").length,
    }),
    { calls: 0, tokens: 0, messages: 0, tools: 0 },
  );
  const confirmed = data?.sandbox.proposals.filter((p) => p.status === "confirmed").length ?? 0;

  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between gap-4 border-b border-line bg-white px-4 py-3 sm:px-6">
        <div className="flex items-baseline gap-3">
          <span className="text-lg font-bold tracking-tight">Aisle</span>
          <span className="text-sm text-muted">Store owner view</span>
        </div>
        <Link href="/" className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-accent hover:bg-accent-soft">
          ← Back to the chat
        </Link>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">What the assistant did</h1>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            In a real store, the team would watch this page. Here it shows only your own demo conversations, so try a few
            requests in the chat and come back.
          </p>
        </div>

        {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{error}</p>}

        <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Customer messages" value={totals?.messages ?? "–"} />
          <Stat label="Tool calls" value={totals?.tools ?? "–"} hint={totals ? `${totals.calls} model calls` : undefined} />
          <Stat label="Actions confirmed" value={data ? confirmed : "–"} hint={data ? `of ${data.sandbox.proposals.length} proposed` : undefined} />
          <Stat label="Tokens used" value={totals ? totals.tokens.toLocaleString() : "–"} hint="Gemini free tier: $0" />
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">Needs a person</h2>
          {data && data.sandbox.tickets.length === 0 && (
            <p className="rounded-xl border border-dashed border-line-strong p-4 text-sm text-muted">
              No tickets yet. Try telling the assistant an item arrived damaged.
            </p>
          )}
          <ul className="grid gap-3 md:grid-cols-2">
            {data?.sandbox.tickets.map((t) => (
              <li key={t.id} className="rounded-xl border border-agent/25 bg-white p-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold text-agent">{t.id}</span>
                  <span className="text-muted">{fmtTime(t.createdAt)}</span>
                </div>
                <p className="mt-1 text-xs font-medium uppercase tracking-wide text-muted">{t.reason.replace(/_/g, " ")}</p>
                <p className="mt-1.5 text-sm leading-snug">{t.summary}</p>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">Actions</h2>
          {data && data.sandbox.proposals.length === 0 && (
            <p className="rounded-xl border border-dashed border-line-strong p-4 text-sm text-muted">No returns, exchanges or cancellations yet.</p>
          )}
          {data && data.sandbox.proposals.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-line bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Request</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {[...data.sandbox.proposals].reverse().map((p) => (
                    <tr key={p.id} className="align-top">
                      <td className="px-4 py-3">
                        <p className="font-medium">{p.title}</p>
                        <p className="font-mono text-[11px] text-muted">{p.id}</p>
                      </td>
                      <td className="px-4 py-3 capitalize">{p.status}</td>
                      <td className="px-4 py-3 text-[13px] text-stone-700">{p.result ?? "Waiting for the customer"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">Conversations</h2>
          {data && data.conversations.length === 0 && (
            <p className="rounded-xl border border-dashed border-line-strong p-4 text-sm text-muted">No conversations yet.</p>
          )}
          <div className="space-y-3">
            {data?.conversations.map((c, i) => (
              <details key={c.id} open={i === 0} className="rounded-xl border border-line bg-white">
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="font-medium">
                    {(c.events.find((e) => e.type === "user") as { text: string } | undefined)?.text.slice(0, 80) ?? "Conversation"}
                  </span>
                  <span className="text-xs text-muted">
                    {fmtTime(c.updatedAt)} · {c.usage.modelCalls} model calls · {(c.usage.inputTokens + c.usage.outputTokens).toLocaleString()} tokens
                  </span>
                </summary>
                <div className="border-t border-line px-4 py-4">
                  <Transcript events={c.events} proposals={proposals} />
                </div>
              </details>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted">Activity log</h2>
          <ol className="space-y-1.5 rounded-xl border border-line bg-white p-4 text-[13px]">
            {data?.sandbox.activity
              .slice()
              .reverse()
              .map((a, i) => (
                <li key={i} className="flex gap-3">
                  <span className="w-28 shrink-0 tabular-nums text-muted">{fmtTime(a.at)}</span>
                  <span>{a.text}</span>
                </li>
              ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
