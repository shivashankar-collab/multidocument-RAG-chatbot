import { tabular } from "./tables.js";
import { retrieve, terms, compare, overview } from "./rag.js";

const ordinals = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];
const references =
  /\b(it|that|those|these|them|previous|above|last|earlier|same|this answer|point|item|row|result|one|ones)\b/i;
const formatting = /\b(table|tabular|columns?|side.by.side|spreadsheet|csv)\b/i;
const formatOnly =
  /\b(format|summari[sz]e|summary|turn|put|make|present|show|arrange|convert|rewrite|as|into|in|a|an|the|please|me|it|this|that|these|those|above|them|answer|results?|points?|items?|rows?|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|previous|earlier|one|ones|table|tabular|columns?|spreadsheet|csv|explain|briefly|detail|more|can|you|\d+(?:st|nd|rd|th)?)\b/gi;
const filler =
  /\b(please|show|tell|give|list|extract|find|provide|detail[s]?|mentioned|listed|state[s]?|said|contain[s]?|given|explain|included|include|specific|compare|comparing|comparison|comparisons|contrast|different|differ|vs|versus|clause[s]?|side.by.side|tabular|table format|in a table|as a table|summari[sz]e|summary of|between|report[s]?|doc[s]?|pdf|resume|cv|provided|uploaded|selected|briefly|according to|based on|regarding|each|candidate)\b/gi;
const normalize = (s) => s.replace(/\s+/g, " ").trim();
const escapeRe = (s) => s.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
function ordinal(q) {
  const n = q.match(
    /\b(\d+)(?:st|nd|rd|th)\b|\b(?:point|item|row|result)\s*#?(\d+)\b/i,
  );
  if (n) return Number(n[1] || n[2]) - 1;
  const i = ordinals.findIndex((o) =>
    new RegExp("\\b" + o + "\\b", "i").test(q),
  );
  return i >= 0 ? i : /\blast\b/i.test(q) ? -1 : undefined;
}

function referenced(question, prior) {
  if (!(references.test(question) || formatting.test(question))) return;
  if (question.replace(formatOnly, "").replace(/[^\p{L}\p{N}]/gu, "")) return;
  if (!prior) return references.test(question) ? [] : undefined;
  // Several displayed points can share the same citation.
  const index = ordinal(question);
  if (index === undefined) return prior.sources;
  const points = prior.sources.flatMap((s) =>
    (s.items || [s.quote]).map((item) => ({ ...s, items: [item] })),
  );
  if (index < -1 || (index === -1 && !/\blast\b/i.test(question))) return [];
  const point = points.at(index);
  return point ? [point] : [];
}

function subject(question, documents) {
  let q = question;
  const named = [];
  for (const d of documents) {
    const base = d.name.replace(/\.[^.]+$/, "");
    const pattern =
      base.length > 2 && /[ _-]/.test(base)
        ? escapeRe(base).replace(/[_ -]+/g, "[ _-]+")
        : "";
    const re = new RegExp(
      "(?<![\\p{L}\\p{N}])(?:" +
        escapeRe(d.name) +
        (pattern ? "|" + pattern : "") +
        ")(?![\\p{L}\\p{N}])",
      "giu",
    );
    if (re.test(q)) {
      named.push(d);
      q = q.replace(re, " ");
    }
  }
  const cleaned = normalize(
    q
      .replace(/\b(notice|payment|termination) (?:periods?|terms?)\b/gi, "$1")
      .replace(filler, " ")
      .replace(/\bcontracts?\b/gi, " ")
      .replace(/['’]s\b/g, ""),
  );
  return { pool: named.length ? named : documents, cleaned };
}

function relevant(hit, keys, question) {
  if (hit.items || !keys.length) return true;
  if (!/\d/.test(hit.quote) && terms(hit.quote).every((k) => keys.includes(k)))
    return false;
  const quote = hit.quote;
  if (
    /^when\b|\b(date|year|month)\b/i.test(question) &&
    !/\d|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun|daily|weekly|monthly|annually|tomorrow)\w*\b/i.test(
      quote,
    )
  )
    return false;
  if (
    /\bhow (many|much|long)\b/i.test(question) &&
    !/\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|free|none|unlimited)\b/i.test(
      quote,
    )
  )
    return false;
  if (
    /^who\b/i.test(question) &&
    !/\b[A-Z][\p{L}-]{1,}/u.test(quote.replace(/^(The|This|A|It)\s+/, ""))
  )
    return false;
  const words = new Set(terms(quote));
  if (keys.length === 1 && !words.has(keys[0]))
    return (hit.coverage || 0) >= 0.68;
  if (keys.length > 1 && keys.some((k) => /^\d+$/.test(k) && !words.has(k)))
    return false;
  return (
    hit.coverage >=
    (keys.length === 2 ? 0.78 : Math.max(0.71, 1 - 1.3 / keys.length))
  );
}

export function plan(documents, question, prior, limit) {
  let { pool, cleaned } = subject(question, documents);
  let multi =
    compare.test(question) ||
    /\b(differ|different|side.by.side)\b/i.test(question);
  const table = formatting.test(question);
  const previous = prior?.question || "";
  const focus = referenced(question, prior);
  let termMatch = null;
  let sources,
    query = cleaned,
    memory = false;
  if (focus !== undefined) {
    sources = focus;
    query = normalize(previous + " — " + question);
    memory = Boolean(prior);
  } else {
    const about =
      /^(?:and |what about |how about |what is (?:its|their) |when (?:is|does) (?:it|their) )/i.test(
        question,
      );
    if (about && prior?.sources.length) {
      const old = subject(previous, documents);
      if (!terms(cleaned).length && pool.length < documents.length)
        query = old.cleaned;
      else if (pool.length === documents.length) {
        const ids = new Set(prior.sources.map((s) => s.doc));
        pool = documents.filter((d) => ids.has(d.id));
        multi = multi || prior.mode === "comparison";
      }
      memory = true;
    }
    const keys = [
      ...new Set(
        terms(query).filter(
          (k) =>
            ![
              "any",
              "many",
              "much",
              "long",
              "also",
              "key",
              "main",
              "point",
              "takeaway",
              "finding",
              "overview",
              "summary",
              "highlight",
              "idea",
              "topic",
              "brief",
              "more",
            ].includes(k),
        ),
      ),
    ];
    const wide =
      keys.length === 0 &&
      (overview.test(question) || multi || /\bsummary\b/i.test(question));
    if (wide) query = "Summarize the documents";
    else if (
      overview.test(query) ||
      (keys.length && keys.length < terms(query).length)
    )
      query = keys.join(" ");
    function lookup(group, count) {
      const texts = [],
        rows = [];
      for (const doc of group) {
        const data = tabular(doc, keys, count);
        if (data === null) texts.push(doc);
        else rows.push(...data);
      }
      const hits = retrieve(texts, query, about ? previous : "", count).filter(
        (s) => relevant(s, keys, question),
      );
      if (!rows.length) return hits;
      return [...rows, ...hits]
        .slice(0, count)
        .map((s) => ({ ...s, items: s.items || [s.quote] }));
    }
    if (
      /\.(pdf|docx|csv|md|txt|pptx|xlsx|tsv)\b/i.test(cleaned) ||
      !query ||
      (!wide && !keys.length)
    )
      sources = [];
    else if (multi && pool.length > 1) {
      // Retrieve independently so duplicate wording cannot displace a file.
      const matches = pool.flatMap((doc) => lookup([doc], 1));
      sources = matches.slice(0, Math.max(2, limit));
    } else {
      sources = lookup(pool, limit);
    }
    if (keys.length && !wide) {
      const found = new Set(
        terms(
          sources
            .map(
              (s) => (s.section || "") + " " + (s.items || [s.quote]).join(" "),
            )
            .join(" "),
        ),
      );
      termMatch = Math.round(
        (100 * keys.filter((k) => found.has(k)).length) / keys.length,
      );
    }
  }
  const chunks = new Set();
  for (const s of sources)
    for (let n = s.n; n <= (s.endN || s.n); n++) chunks.add(s.doc + "#" + n);
  return {
    sources,
    table,
    multi: multi && pool.length > 1,
    previous: memory ? previous : "",
    query,
    termMatch,
    matched: chunks.size,
    files: new Set(sources.map((s) => s.doc)).size,
    searched: pool.length,
  };
}
