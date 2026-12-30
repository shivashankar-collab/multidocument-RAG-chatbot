import { windows } from "./sections.js";
import { terms } from "./rag.js";

// Read delimited records, respecting quoted delimiters and newlines.
function* records(text, sep) {
  let fields = [],
    value = "",
    quoted = false,
    start = 0;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        value += '"';
        i++;
      } else if (quoted || value === "") quoted = !quoted;
      else value += c;
    } else if (!quoted && (c === sep || c === "\n" || i === text.length)) {
      fields.push(value.trim());
      value = "";
      if (c !== sep) {
        yield { fields, raw: text.slice(start, i), start };
        fields = [];
        start = i + 1;
      }
    } else value += c;
  }
}

export function tabular(doc, keys, limit) {
  if (!/\.(csv|tsv)$/i.test(doc.name)) return null;
  const rows = [],
    seen = new Set();
  const sep = /\.tsv$/i.test(doc.name) ? "\t" : ",";
  let header;
  for (const group of windows(doc.passages)) {
    for (const row of records(group.text, sep)) {
      if (!row.raw.trim()) continue;
      if (!header) {
        if (
          row.fields.length < 2 ||
          row.fields.length > 100 ||
          row.raw.length > 1500
        )
          return null;
        header = row;
        continue;
      }
      if (
        row.fields.length !== header.fields.length ||
        row.raw.length > 2000 ||
        seen.has(row.raw)
      )
        continue;
      const words = new Set(terms(header.raw + " " + row.raw));
      if (!keys.every((k) => words.has(k))) continue;
      const indices = row.fields.map((_, i) => i);
      const matches = indices.filter((i) =>
        terms(header.fields[i] + " " + row.fields[i]).some((t) =>
          keys.includes(t),
        ),
      );
      const selected = matches.length ? [...new Set([0, ...matches])] : indices;
      if (selected.some((i) => !row.fields[i])) continue;
      const item = (selected.length === 1 ? indices : selected)
        .map(
          (i) =>
            (header.fields[i] || "Column " + (i + 1)) + ": " + row.fields[i],
        )
        .join(" · ");
      const offsets = group.offsets.filter(
        (o) => o.end > row.start && o.start < row.start + row.raw.length,
      );
      if (!offsets.length) continue;
      seen.add(row.raw);
      rows.push({
        doc: doc.id,
        name: doc.name,
        loc: group.loc,
        n: offsets[0].n,
        endN: offsets.at(-1).n,
        items: [item],
        text: header.raw + "\n" + row.raw,
        quote: row.raw,
      });
      if (rows.length >= limit) return rows;
    }
  }
  return rows;
}
