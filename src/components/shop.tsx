"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { ChatEvent, StreamMessage } from "@/lib/agent/events";
import type { Proposal, PublicSandbox } from "@/lib/store/types";
import { ActionResult, AssistantBubble, HandoffCard, ProposalCard, ToolSteps, Typing, UserBubble } from "./chat-events";
import { OrdersPanel } from "./orders-panel";

const SUGGESTIONS = [
  "Where's my order #1042?",
  "Can I swap the hoodie from 1042 for a medium?",
  "Do you have a waterproof jacket under $150?",
  "Cancel my order that hasn't shipped",
  "Return the chinos from order 1021",
  "Show me order #1007",
  "My beanie arrived with a hole in it",
];

const uid = () => Math.random().toString(36).slice(2, 10);

type ToolEvent = Extract<ChatEvent, { type: "tool" }>;

export function Shop({ githubUrl }: { githubUrl: string }) {
  const [sandbox, setSandbox] = useState<PublicSandbox | null>(null);
  const [events, setEvents] = useState<ChatEvent[]>([]);
  const [streaming, setStreaming] = useState<{ id: string; text: string } | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [showSteps, setShowSteps] = useState(true);
  const [tab, setTab] = useState<"chat" | "orders">("chat");
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/state")
      .then((r) => r.json())
      .then((data: { sandbox: PublicSandbox; conversation: { id: string; events: ChatEvent[] } | null }) => {
        setSandbox(data.sandbox);
        if (data.conversation) {
          setConversationId(data.conversation.id);
          setEvents(data.conversation.events);
        }
      })
      .catch(() => setNotice("Couldn't load the demo store. Refresh to try again."));
  }, []);

  const restored = useRef(false);
  useEffect(() => {
    // Jump straight to the end of a restored chat; scroll smoothly for new messages.
    const behavior = restored.current ? "smooth" : "auto";
    if (events.length) restored.current = true;
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior });
  }, [events, streaming, busy]);

  /** Briefly highlight orders whose state just changed. */
  const flashChanges = (before: PublicSandbox | null, after: PublicSandbox) => {
    const prev = new Map(before?.orders.map((o) => [o.number, JSON.stringify(o)]));
    const diff = new Set(after.orders.filter((o) => prev.get(o.number) !== JSON.stringify(o)).map((o) => o.number));
    if (!diff.size) return;
    setChanged(diff);
    setTimeout(() => setChanged(new Set()), 2500);
  };

  const updateSandbox = (next: PublicSandbox) => {
    setSandbox((before) => {
      // A reply can finish after a Confirm it didn't know about; keep the newer copy.
      if (before && next.version < before.version) return before;
      flashChanges(before, next);
      return next;
    });
  };

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    setNotice(null);
    setBusy(true);
    setEvents((e) => [...e, { type: "user", id: uid(), text: message, at: new Date().toISOString() }]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, conversationId: conversationId ?? undefined }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Something went wrong. Please try again.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          if (!line.trim()) continue;
          const m = JSON.parse(line) as StreamMessage;
          if (m.type === "delta") {
            setStreaming((s) => (s?.id === m.id ? { id: m.id, text: s.text + m.text } : { id: m.id, text: m.text }));
          } else if (m.type === "event") {
            if (m.event.type === "assistant") setStreaming(null);
            if (m.proposal) {
              const p = m.proposal;
              setSandbox((sb) => (sb ? { ...sb, proposals: [...sb.proposals.filter((x) => x.id !== p.id), p] } : sb));
            }
            setEvents((e) => [...e, m.event]);
          } else if (m.type === "state") {
            updateSandbox(m.sandbox);
          } else if (m.type === "done") {
            setConversationId(m.conversationId);
          } else if (m.type === "error") {
            setStreaming(null);
            setEvents((e) => [...e, { type: "assistant", id: uid(), text: m.message }]);
          }
        }
      }
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setStreaming(null);
      setBusy(false);
    }
  };

  const decide = async (id: string, decision: "confirm" | "decline") => {
    setDeciding(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/actions/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (data.sandbox) updateSandbox(data.sandbox);
      if (!res.ok) throw new Error(data.error ?? "That didn't work. Please try again.");
      setEvents((e) => [...e, data.event as ChatEvent]);
    } catch (err) {
      setNotice((err as Error).message);
    } finally {
      setDeciding(false);
    }
  };

  const reset = async () => {
    if (busy) return;
    const res = await fetch("/api/state", { method: "DELETE" });
    const data = await res.json();
    setSandbox(data.sandbox);
    setEvents([]);
    setConversationId(null);
    setNotice(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(input);
  };

  const proposals = new Map<string, Proposal>(sandbox?.proposals.map((p) => [p.id, p]));

  // Group consecutive tool calls into one "Agent steps" block.
  const rendered: ReactNode[] = [];
  let steps: ToolEvent[] = [];
  const flushSteps = () => {
    if (steps.length && showSteps) rendered.push(<ToolSteps key={`s-${steps[0].id}`} steps={steps} />);
    steps = [];
  };
  for (const ev of events) {
    if (ev.type === "tool") {
      steps.push(ev);
      continue;
    }
    flushSteps();
    if (ev.type === "user") rendered.push(<UserBubble key={ev.id} text={ev.text} />);
    else if (ev.type === "assistant") rendered.push(<AssistantBubble key={ev.id} text={ev.text} />);
    else if (ev.type === "handoff") rendered.push(<HandoffCard key={ev.id} ticket={ev.ticket} />);
    else if (ev.type === "action") rendered.push(<ActionResult key={ev.id} ok={ev.ok} declined={ev.declined} text={ev.text} />);
    else if (ev.type === "proposal") {
      const p = proposals.get(ev.proposalId);
      if (p) rendered.push(<ProposalCard key={ev.id} proposal={p} onDecide={decide} deciding={deciding} />);
    }
  }
  flushSteps();

  const waiting = busy && !streaming;

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-line bg-white px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-baseline gap-3">
          <span className="text-lg font-bold tracking-tight">Aisle</span>
          <span className="hidden truncate text-sm text-muted sm:inline">An AI shop assistant that takes real actions, with your OK</span>
        </div>
        <nav className="flex shrink-0 items-center gap-1 text-sm">
          <Link href="/admin" className="rounded-lg px-2.5 py-1.5 font-medium text-agent hover:bg-agent-soft">
            Store owner view
          </Link>
          <a href={githubUrl} target="_blank" rel="noopener" className="hidden rounded-lg px-2.5 py-1.5 text-muted hover:bg-stone-100 hover:text-ink sm:inline">
            GitHub
          </a>
          <button type="button" onClick={reset} disabled={busy} className="rounded-lg px-2.5 py-1.5 text-muted hover:bg-stone-100 hover:text-ink disabled:opacity-50">
            Reset demo
          </button>
        </nav>
      </header>

      {/* Phone: switch between the chat and the orders */}
      <div className="flex shrink-0 border-b border-line bg-white lg:hidden" role="tablist">
        {(["chat", "orders"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`flex-1 py-2.5 text-sm font-medium ${tab === t ? "border-b-2 border-accent text-ink" : "text-muted"}`}
          >
            {t === "chat" ? "Chat" : `Your orders${changed.size ? " •" : ""}`}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className={`${tab === "orders" ? "flex" : "hidden"} w-full shrink-0 flex-col overflow-y-auto border-r border-line bg-[#f4f1ec] p-4 lg:flex lg:w-[340px] xl:w-[380px]`}>
          <div className="mb-4 rounded-xl bg-accent p-4 text-white">
            <p className="text-lg font-bold tracking-tight">Juniper &amp; Co.</p>
            <p className="mt-0.5 text-[13px] leading-snug text-white/85">
              A made-up clothing store. You&apos;re signed in as <strong className="text-white">{sandbox?.customer.name ?? "…"}</strong>, a demo customer with five orders.
            </p>
          </div>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Your orders</h2>
          <OrdersPanel sandbox={sandbox} changed={changed} />
          <p className="mt-4 text-xs leading-relaxed text-muted">
            This is your own copy of the store: changes you confirm show up here, and everything resets after 24 hours or when you press Reset demo.
          </p>
        </aside>

        <main className={`${tab === "chat" ? "flex" : "hidden"} min-w-0 flex-1 flex-col lg:flex`}>
          <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-2xl space-y-4 px-4 py-6 sm:px-6">
              {events.length === 0 && (
                <div className="py-6 text-center">
                  <p className="text-2xl font-bold tracking-tight">Hi Sam, how can I help?</p>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
                    Ask about your orders, sizes or products. I can start returns, exchanges and cancellations, and you confirm each one before anything changes.
                  </p>
                </div>
              )}
              {rendered}
              {streaming && <AssistantBubble text={streaming.text} streaming />}
              {waiting && <Typing />}
            </div>
          </div>

          <div className="shrink-0 border-t border-line bg-white/80 px-4 pb-4 pt-3 backdrop-blur sm:px-6">
            <div className="mx-auto max-w-2xl">
              {events.length === 0 && (
                <div className="mb-3 flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      disabled={busy || !sandbox}
                      className="rounded-full border border-line-strong bg-white px-3 py-1.5 text-[13px] text-stone-700 transition hover:border-accent hover:text-accent disabled:opacity-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
              {notice && <p className="mb-2 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{notice}</p>}
              <form onSubmit={submit} className="flex items-end gap-2">
                <label className="sr-only" htmlFor="message">
                  Message
                </label>
                <textarea
                  id="message"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send(input);
                    }
                  }}
                  rows={1}
                  maxLength={1000}
                  placeholder="Ask about an order or a product…"
                  className="max-h-40 min-h-11 flex-1 resize-none rounded-xl border border-line-strong bg-white px-4 py-2.5 text-[15px] outline-none transition placeholder:text-muted/80 focus:border-accent focus:ring-2 focus:ring-accent/15"
                />
                <button
                  type="submit"
                  disabled={busy || !input.trim()}
                  className="h-11 rounded-xl bg-accent px-5 text-sm font-semibold text-white transition hover:bg-accent-strong disabled:opacity-40"
                >
                  Send
                </button>
              </form>
              <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-muted">
                <input type="checkbox" checked={showSteps} onChange={(e) => setShowSteps(e.target.checked)} className="accent-agent" />
                Show the agent&apos;s steps (the tools it calls and what they return)
              </label>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
