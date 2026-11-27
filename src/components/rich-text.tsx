import { Fragment, type ReactNode } from "react";

/**
 * Renders the small Markdown subset the agent uses (paragraphs, bullet and numbered
 * lists, bold, italic). Builds React nodes directly, so model output is never
 * injected as HTML.
 */
export function RichText({ text }: { text: string }) {
  const inline = (line: string, key: string): ReactNode[] =>
    line.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((part, i) => {
      const k = `${key}-${i}`;
      const bold = part.match(/^\*\*([^*]+)\*\*$/);
      if (bold) return <strong key={k} className="font-semibold text-ink">{bold[1]}</strong>;
      const italic = part.match(/^\*([^*]+)\*$/);
      if (italic) return <em key={k}>{italic[1]}</em>;
      return <Fragment key={k}>{part}</Fragment>;
    });

  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    const n = blocks.length;
    blocks.push(
      <Tag key={`l${n}`} className={`space-y-1 pl-5 ${list.ordered ? "list-decimal" : "list-disc"} marker:text-muted`}>
        {list.items.map((item, i) => (
          <li key={i}>{inline(item, `l${n}-${i}`)}</li>
        ))}
      </Tag>,
    );
    list = null;
  };

  text.split("\n").forEach((raw, i) => {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]);
      return;
    }
    flush();
    if (!line.trim()) return;
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    blocks.push(
      <p key={`p${i}`} className={heading ? "font-semibold text-ink" : undefined}>
        {inline(heading ? heading[1] : line, `p${i}`)}
      </p>,
    );
  });
  flush();

  return <div className="space-y-2.5">{blocks}</div>;
}
