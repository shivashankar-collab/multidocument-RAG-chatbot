/**
 * Section lookups run against the stored text so existing indexes also benefit.
 * Match a heading to the subject of the question, then cite its body. Never
 * substitute a similarly named skill from a different section or document.
 */
const bullet = /^(?:[•●▪◦‣➢◆✓*–—-]|\d+[.)])\s+/u;
const headingPrefix = /^(?:#{1,6}\s*|\d+(?:\.\d+)*[.)]?\s+)/;
const spaces = (s) => s.trim().replace(/\s+/gu, " ");
const normal = (s) =>
  spaces(s)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}+#]+/gu, " ")
    .trim();
const topic = (s) =>
  normal(s)
    .replace(
      /\b(?:what|which|who|both|each|and|across|is|are|does|did|do|the|a|an|this|these|there|included|include|mentioned|given|found|used|shown|listed|list|display|extract|identify|give|provide|tell|me|please|show|my|his|her|their|your|on|in|from|for|of|to|all|about|here|can|you|section|sections|candidate|s|person|doc|document|documents|file|files|pdf|resume|cv|contain|contains|have|has|summarize|summarise)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();

const equivalents = [
  [
    "technical skills",
    "technical skill",
    "skills",
    "skill set",
    "technical competencies",
    "tech skills",
    "technology stack",
    "tech stack",
    "technologies",
    "technical expertise",
    "core skills",
    "technical proficiencies",
    "technical proficiency",
  ],
  [
    "education",
    "educational qualifications",
    "academic qualifications",
    "academic background",
    "educational background",
  ],
  [
    "experience",
    "work experience",
    "employment history",
    "professional experience",
    "work history",
  ],
  [
    "projects",
    "personal projects",
    "academic projects",
    "selected projects",
    "key projects",
  ],
  ["languages", "programming languages", "coding languages"],
  ["termination", "termination clause", "termination terms"],
  ["notice period", "notice"],
  ["payment", "payment terms"],
  ["certifications", "certificates", "licenses and certifications"],
  ["professional summary", "career summary", "profile summary"],
  ["tools and technologies", "technologies and tools"],
];
const titles = new Set([
  ...equivalents.flat(),
  "renewal",
  "confidentiality",
  "governing law",
  "liability",
  "duration",
  "cancellation",
  "summary",
  "overview",
  "objective",
  "professional profile",
  "profile",
  "workshops",
  "publications",
  "training",
  "internships",
  "internship experience",
  "achievements",
  "awards",
  "languages known",
  "interests",
  "soft skills",
  "leadership",
  "references",
  "declaration",
  "contact",
  "additional information",
  "conclusion",
  "requirements",
  "responsibilities",
  "qualifications",
  "benefits",
  "eligibility",
  "terms and conditions",
  "limitations",
]);
function matches(label, target) {
  const name = normal(label);
  if (!name || !target) return 0;
  if (name === target) return 2;
  return equivalents.some(
    (group) => group.includes(name) && group.includes(target),
  )
    ? 1
    : 0;
}

// The PDF reader may preserve line endings while the index windows overlap.
// Rebuild only adjacent windows at the same location, never across pages.
function joinWindows(before, after) {
  const prefix = after.slice(0, 12);
  if (prefix.length === 12) {
    let at = before.indexOf(prefix, Math.max(0, before.length - 175));
    while (at >= 0) {
      if (after.startsWith(before.slice(at)))
        return before + after.slice(before.length - at);
      at = before.indexOf(prefix, at + 1);
    }
  }
  return before + "\n" + after;
}
export function windows(passages) {
  const groups = [];
  for (const p of passages) {
    const last = groups.at(-1);
    if (
      last &&
      last.loc === p.loc &&
      last.endN + 1 === p.n &&
      last.text.length < 12000
    ) {
      const joined = joinWindows(last.text, p.text);
      last.offsets.push({
        n: p.n,
        start: joined.length - p.text.length,
        end: joined.length,
      });
      last.endN = p.n;
      last.text = joined;
    } else {
      groups.push({
        loc: p.loc,
        text: p.text,
        endN: p.n,
        offsets: [{ n: p.n, start: 0, end: p.text.length }],
      });
    }
  }
  return groups;
}

function parseLabel(raw) {
  const line = raw.trim();
  const list = bullet.test(line);
  const content = line
    .replace(bullet, "")
    .replace(headingPrefix, "")
    .replace(/\*\*/g, "");
  const label = content.split(/[:：]|\s+[–—-]\s+|[•▪●]/u, 1)[0].trim();
  if (
    !label ||
    label.length > 80 ||
    label.split(/\s+/).length > 9 ||
    /[.!?,;]$/.test(label)
  )
    return null;
  const start = line.indexOf(label);
  if (start < 0) return null;
  let offset = start + label.length;
  offset += line
    .slice(offset)
    .match(/^(?:\*{0,2}\s*(?:[:：]|[–—-])?\s*\*{0,2}\s*)/u)[0].length;
  const inline = offset < line.length;
  const known = titles.has(normal(label));
  const caps =
    /\p{Lu}/u.test(label) &&
    !/\p{Ll}/u.test(label) &&
    !/[,/|+()\[\]]/.test(label);
  const heading =
    !list &&
    (known || /^#{1,6}\s/.test(line) || (caps && !inline && label.length > 3));
  return { label, inline, heading, list, offset };
}

export function headingOnly(quote, question) {
  if (typeof quote !== "string" || quote.length > 90 || quote.includes("\n"))
    return false;
  const h = parseLabel(quote);
  return Boolean(
    h && !h.inline && !h.list && matches(h.label, topic(question)),
  );
}

function itemsFrom(body, field) {
  const rows = body.replace(/\s*([•▪●◦‣➢◆✓])\s*/gu, "\n$1 ").split(/\n/);
  const entries = [];
  const hasBullets = rows.some((row) => bullet.test(row.trim()));
  for (const row of rows) {
    const line = spaces(row);
    if (!line) continue;
    const item = line.replace(bullet, "").trim();
    if (!item) continue;
    const label = /^[^:：]{1,65}[:：]/u.test(item);
    const previous = entries.at(-1);
    if (
      !previous ||
      bullet.test(line) ||
      label ||
      (!field &&
        !hasBullets &&
        !/[,;:：-]$/.test(previous) &&
        !/^[a-z]/.test(item))
    ) {
      entries.push(item);
    } else {
      const join = /[a-z]-$/.test(previous) && /^[a-z]/.test(item) ? "" : " ";
      entries[entries.length - 1] += join + item;
    }
  }
  return [
    ...new Map(entries.map((item) => [item.toLowerCase(), item])).values(),
  ];
}

function findSection(doc, target) {
  const groups = windows(doc.passages);
  let best = null;
  for (const [g, group] of groups.entries()) {
    for (const m of group.text.matchAll(/[^\n]+/gu)) {
      const raw = m[0].trim();
      if (!raw || (raw.length > 80 && !/[:：•▪●]/.test(raw))) continue;
      const h = parseLabel(raw);
      if (!h) continue;
      const quality = matches(h.label, target);
      if (!quality || (best && best.quality >= quality)) continue;
      // An unlabelled line is useful as a section title only when it is a
      // standalone match. Restrict inline matches to fields with values.
      if (!h.inline && h.list) continue;
      const start = m.index + m[0].indexOf(raw) + h.offset;
      best = { ...h, g, start, quality };
      if (quality === 2) break;
    }
    if (best?.quality === 2) break;
  }
  if (!best) return null;

  const sources = [];
  let done = false,
    remaining = 6000;
  for (let g = best.g; g < groups.length && !done && remaining > 0; g++) {
    const group = groups[g];
    let start = g === best.g ? best.start : 0;
    if (g !== best.g && group.loc !== groups[g - 1].loc) {
      // Do not read across spreadsheet tabs or presentation slides.
      if (!/^Page \d+$/.test(group.loc)) break;
      const first = group.text.split("\n", 1)[0].trim();
      if (
        !bullet.test(first) &&
        !/^[^:：]{1,60}[:：]/.test(first) &&
        !matches(first, target)
      )
        break;
      if (matches(first, target)) start = first.length;
    }
    const field = best.list || (best.inline && !best.heading);
    let end = group.text.length;
    for (const m of group.text.slice(start).matchAll(/[^\n]+/gu)) {
      const line = m[0].trim();
      if (!line) continue;
      const h = parseLabel(line);
      const sameLine = best.inline && g === best.g && m.index === 0;
      const nextField = field && (bullet.test(line) || h?.inline);
      if (
        !sameLine &&
        ((h?.heading && !h.inline) || nextField || /^[-=_]{3,}$/.test(line))
      ) {
        end = start + m.index;
        done = true;
        break;
      }
    }
    const raw = group.text.slice(start, end).trim();
    if (!raw) continue;
    const quote = raw.slice(0, remaining);
    const items = itemsFrom(quote, field);
    if (!items.length) continue;
    const begin = group.text.indexOf(quote, start);
    const offsets = group.offsets.filter(
      (offset) => offset.end > begin && offset.start < begin + quote.length,
    );
    const n = offsets[0].n,
      endN = offsets.at(-1).n;
    sources.push({
      doc: doc.id,
      name: doc.name,
      loc: group.loc,
      n,
      endN,
      section: spaces(best.label),
      items,
      text: quote,
      quote,
    });
    remaining -= quote.length;
    if (field) break;
  }
  return sources;
}

export function sectionSources(docs, question, limit) {
  const target = topic(question);
  if (!target || target.length > 80 || target.split(" ").length > 9)
    return null;
  const sources = [];
  let found = false;
  for (const doc of docs) {
    const sections = findSection(doc, target);
    if (sections !== null) {
      found = true;
      sources.push(...sections);
    }
    if (sources.length >= limit) break;
  }
  return found ? sources.slice(0, limit) : null;
}

export function sectionAnswer(sources) {
  const multiple = new Set(sources.map((s) => s.doc)).size > 1;
  return sources
    .map((source, i) => {
      const prefix = multiple ? source.name + "\n" : "";
      return (
        prefix +
        source.items
          .map(
            (item) =>
              (source.items.length > 1 ? "• " : "") +
              item +
              " [" +
              (i + 1) +
              "]",
          )
          .join("\n")
      );
    })
    .join("\n\n");
}
