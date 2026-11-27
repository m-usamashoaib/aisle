import type { Order, OrderItem, PublicSandbox } from "@/lib/store/types";

const fmtDay = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : "";

const STATUS: Record<Order["status"], { label: string; cls: string }> = {
  processing: { label: "Processing", cls: "bg-warn-soft text-warn" },
  shipped: { label: "Shipped", cls: "bg-agent-soft text-agent" },
  delivered: { label: "Delivered", cls: "bg-ok-soft text-ok" },
  cancelled: { label: "Cancelled", cls: "bg-stone-100 text-muted" },
};

function orderLine(o: Order) {
  if (o.status === "processing") return `Placed ${fmtDay(o.placedAt)} · not shipped yet`;
  if (o.status === "shipped") return `Arrives ${fmtDay(o.eta)} · ${o.carrier} ${o.tracking}`;
  if (o.status === "delivered") return `Delivered ${fmtDay(o.deliveredAt)}`;
  return `Placed ${fmtDay(o.placedAt)}`;
}

function ItemStatus({ item }: { item: OrderItem }) {
  if (item.status === "return_requested")
    return <span className="rounded bg-accent-soft px-1.5 py-px text-[11px] font-medium text-accent">Return started</span>;
  if (item.status === "exchange_requested")
    return (
      <span className="rounded bg-accent-soft px-1.5 py-px text-[11px] font-medium text-accent">
        Exchange → {item.exchangeTo?.color}, {item.exchangeTo?.size}
      </span>
    );
  return null;
}

/** The demo customer's orders. Updates live as actions are confirmed in the chat. */
export function OrdersPanel({ sandbox, changed }: { sandbox: PublicSandbox | null; changed: Set<string> }) {
  if (!sandbox) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-line/60" />
        ))}
      </div>
    );
  }
  return (
    <ul className="space-y-3">
      {sandbox.orders.map((o) => (
        <li
          key={o.number}
          className={`rounded-xl border bg-white p-3.5 transition-colors duration-700 ${
            changed.has(o.number) ? "border-accent ring-2 ring-accent/15" : "border-line"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-sm font-semibold">#{o.number}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[o.status].cls}`}>{STATUS[o.status].label}</span>
          </div>
          <p className="mt-0.5 text-xs text-muted">{orderLine(o)}</p>
          <ul className="mt-2.5 space-y-1.5">
            {o.items.map((it) => (
              <li key={it.id} className="text-[13px] leading-snug">
                <div className="flex justify-between gap-3">
                  <span className={it.status === "cancelled" ? "text-muted line-through" : ""}>{it.name}</span>
                  <span className="shrink-0 tabular-nums text-muted">${it.price}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                  <span>
                    {it.color}
                    {it.size !== "One size" ? `, ${it.size}` : ""}
                  </span>
                  <ItemStatus item={it} />
                </div>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
