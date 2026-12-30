import { useState } from "react";
import {
  Check,
  Clock3,
  Copy,
  Download,
  FileText,
  Layers,
  RotateCw,
  ChevronRight,
  BookOpen,
  Link2,
  LoaderCircle,
  Files,
} from "lucide-react";
import { asCSV, download, transcript } from "./client";

export function Tool({ label, children, ...props }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className="tool"
      {...props}
    >
      {children}
    </button>
  );
}

export function SourceView({ sources, selected, openDocument }) {
  const [focus, setFocus] = useState(selected);
  const s = sources[focus];
  if (!s) return <p>Select a citation to review its evidence.</p>;
  const start = s.text.indexOf(s.quote);
  return (
    <div className="stack">
      <nav className="flex flex-wrap gap-2">
        {sources.map((source, i) => (
          <button
            key={i}
            onClick={() => setFocus(i)}
            className={"refTab " + (focus === i ? "active" : "")}
            title={source.name}
          >
            [{i + 1}]
          </button>
        ))}
      </nav>
      <div>
        <span className="eyebrow">
          Source {focus + 1} of {sources.length}
        </span>
        <h3 className="break-all">{s.name}</h3>
        <span className="sub">
          {s.loc} ·{" "}
          {s.endN > s.n ? "Chunks " + s.n + "–" + s.endN : "Chunk " + s.n}
        </span>
      </div>
      {s.section && <strong>{s.section}</strong>}
      <div className="passage">
        {start === -1 ? (
          s.text
        ) : (
          <>
            {s.text.slice(0, start)}
            <mark>{s.quote}</mark>
            {s.text.slice(start + s.quote.length)}
          </>
        )}
      </div>
      <button className="secondary" onClick={() => openDocument(s.doc, s.n)}>
        <BookOpen />
        View document
        <ChevronRight />
      </button>
    </div>
  );
}

export function Answer({ turn: t, open, ask, busy, notify }) {
  const [copied, setCopied] = useState(false);
  const isDraft = t.mode === "pending";
  const metrics = t.metrics;
  const sources = t.sources;
  function cite(i) {
    open({ title: "Source verification", sources, selected: i });
  }
  function inline(s) {
    return s.split(/(\[\d+\])/g).map((v, j) => {
      if (!/^\[\d+\]$/.test(v)) return v;
      const i = Number(v.slice(1, -1)) - 1;
      return sources[i] ? (
        <button
          className="badge"
          key={j}
          onClick={() => cite(i)}
          aria-label={
            "Source " + (i + 1) + ", " + sources[i].name + ", " + sources[i].loc
          }
          title={sources[i].name + " · " + sources[i].loc}
        >
          {v}
        </button>
      ) : (
        v
      );
    });
  }
  const pieces = t.answer.split("\n\n");
  const table =
    pieces[0].startsWith("| Document |") &&
    ["comparison", "table", "pending"].includes(t.mode);
  const rows = table
    ? pieces[0]
        .split("\n")
        .filter((line, i) => i !== 1 && line.endsWith("|"))
        .map((line) =>
          line
            .slice(1, -1)
            .split("|")
            .map((c) => c.trim()),
        )
    : [];
  const labels = {
    comparison: "Comparison",
    table: "Summary table",
    section: "From your documents",
    fallback: "Source excerpts · model unavailable",
    local: "On-device AI",
    generated: "AI synthesis",
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(transcript(t));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      notify("Copy is unavailable. Select the answer text to copy it.");
    }
  };
  return (
    <article className="turn">
      <div className="question">{t.question}</div>
      <div className="byline">
        <img src="./favicon.svg" alt="" width={28} height={28} />
        Folio
        <span className="sub">
          {isDraft
            ? t.answer
              ? "Answering…"
              : "Searching documents…"
            : labels[t.mode]}
        </span>
        {isDraft && <LoaderCircle className="spin" />}
      </div>
      <div className="answer-text">
        {rows.length > 0 && (
          <div className="tablebox">
            <table>
              <thead>
                <tr>
                  {rows[0].map((s, i) => (
                    <th key={i}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(1).map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j}>{inline(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pieces.slice(table ? 1 : 0).map((p, i) => (
          <div className="para" key={i}>
            {p.split("\n").map((line, j) => {
              const b = line.startsWith("• ");
              const l = b ? line.slice(2) : line;
              const split =
                t.mode === "section"
                  ? l.match(/^([^:：]{1,48}[:：])\s+/)
                  : null;
              return (
                <div key={j} className={b ? "point" : ""}>
                  {split ? (
                    <>
                      <strong>{split[1]} </strong>
                      {inline(l.slice(split[0].length))}
                    </>
                  ) : (
                    inline(l)
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {!isDraft && (
        <>
          {sources.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-4">
              {sources.map((s, i) => (
                <button
                  key={i}
                  title={s.name}
                  className="reference"
                  onClick={() => cite(i)}
                >
                  <FileText />
                  <span className="truncate">
                    {i + 1}. {s.name}
                  </span>
                  <span className="shrink-0">· {s.loc}</span>
                </button>
              ))}
            </div>
          )}
          <div className="metrics flex flex-wrap items-center gap-x-4 gap-y-1">
            {metrics && (
              <>
                <span title="Time to fetch and rank the selected documents">
                  <Clock3 />
                  {metrics.retrievalMs < 1 ? "<1" : metrics.retrievalMs} ms
                  retrieval
                </span>
                <span>
                  <Layers />
                  {metrics.matched} chunk{metrics.matched === 1 ? "" : "s"}{" "}
                  matched
                </span>
                <span title="Documents with cited matches out of the documents searched">
                  <Files />
                  {metrics.files}/{metrics.searched} files
                </span>
                {metrics.termMatch != null && (
                  <span title="Share of search terms present in the cited text. Synonyms can lower this score.">
                    {metrics.termMatch}% term match
                  </span>
                )}
                {metrics.context && (
                  <span>
                    <Link2 />
                    Follow-up
                  </span>
                )}
              </>
            )}
            <div className="actions">
              <Tool label="Copy answer with sources" onClick={copy}>
                {copied ? <Check /> : <Copy />}
              </Tool>
              <Tool
                label="Ask again using current selection"
                onClick={() => ask(t.question)}
                disabled={busy}
              >
                <RotateCw />
              </Tool>
              {rows.length > 1 && (
                <button
                  className="mini"
                  title="Download a CSV for Google Sheets"
                  onClick={() =>
                    download("Folio-table.csv", asCSV(rows), "text/csv")
                  }
                >
                  <Download />
                  CSV
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </article>
  );
}
