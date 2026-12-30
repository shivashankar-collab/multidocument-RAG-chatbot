import { unzipSync } from "./vendor/zip.js";

const MAX = 20 * 1024 * 1024;
const fail = (message) => {
  throw Error(message);
};
const nodes = (root, name) =>
  Array.from(root.getElementsByTagNameNS("*", name));
const decode = (data) => new TextDecoder("utf-8").decode(data);
const textNodes = (el) =>
  nodes(el, "t")
    .map((t) => t.textContent)
    .join("");
const xml = (data) => {
  const str = decode(data);
  if (/<!doctype/i.test(str)) fail("This XML format is unsupported.");
  const doc = new DOMParser().parseFromString(str, "application/xml");
  if (nodes(doc, "parsererror").length) fail("Invalid Office XML.");
  return doc;
};

function office(data, ext) {
  let expanded = 0,
    entries = 0;
  const parts = unzipSync(data, {
    filter: ({ name, originalSize }) => {
      if (++entries > 5000) fail("Archive has too many entries.");
      if (
        !/^(word\/document|ppt\/slides\/slide\d+|xl\/(worksheets\/sheet\d+|sharedStrings|workbook))\.xml$/.test(
          name,
        )
      )
        return false;
      expanded += originalSize;
      if (expanded > MAX || originalSize > 12000000)
        fail("Office file is too large when unpacked.");
      return true;
    },
  });
  function paragraphs(data) {
    return nodes(xml(data), "p").map(textNodes).filter(Boolean).join("\n");
  }
  if (ext === "docx") {
    if (!parts["word/document.xml"]) fail("Invalid Word document.");
    return [{ loc: "Document", text: paragraphs(parts["word/document.xml"]) }];
  }
  const keys = Object.keys(parts).sort((a, b) =>
    a.localeCompare(b, "en", { numeric: true }),
  );
  if (ext === "pptx")
    return keys
      .filter((k) => k.startsWith("ppt/"))
      .map((key) => ({
        loc: "Slide " + Number(key.match(/(\d+)\.xml/)[1]),
        text: paragraphs(parts[key]),
      }));
  const shared = parts["xl/sharedStrings.xml"]
    ? nodes(xml(parts["xl/sharedStrings.xml"]), "si").map(textNodes)
    : [];
  const names = parts["xl/workbook.xml"]
    ? nodes(xml(parts["xl/workbook.xml"]), "sheet").map((el) =>
        el.getAttribute("name"),
      )
    : [];
  return keys
    .filter((k) => k.startsWith("xl/worksheets/"))
    .map((key, i) => {
      const rows = nodes(xml(parts[key]), "row").map((row) =>
        nodes(row, "c")
          .map((cell) => {
            const value = nodes(cell, "v")[0]?.textContent || "";
            const type = cell.getAttribute("t");
            return type === "s"
              ? shared[Number(value)] || ""
              : type === "inlineStr"
                ? textNodes(cell)
                : value;
          })
          .join(" | "),
      );
      return {
        loc: "Sheet " + (names[i] || String(i + 1)),
        text: rows.join("\n"),
      };
    });
}

async function pdf(data, report) {
  const pdfjs = await import("./vendor/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "./vendor/pdf.worker.min.mjs",
    import.meta.url,
  ).href;
  const task = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    stopAtErrors: true,
    useSystemFonts: true,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > 500) fail("Split PDFs larger than 500 pages.");
    const sections = [];
    let total = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      report("Reading page " + i + " of " + doc.numPages);
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const text = content.items
        .filter((x) => "str" in x)
        .map((x) => x.str + (x.hasEOL ? "\n" : " "))
        .join("")
        .replace(/(\p{L})-\n(?=\p{Ll})/gu, "$1")
        .replace(/(?<=[\p{L},])\n(?=\p{Ll})/gu, " ");
      total += text.length;
      if (total > 650000) fail("Split this PDF into smaller files.");
      sections.push({ loc: "Page " + i, text });
      page.cleanup();
    }
    return sections;
  } finally {
    await task.destroy();
  }
}

export async function extract(file, report = () => {}) {
  if (file.size > MAX) fail("Maximum file size is 20 MB.");
  const ext = file.name.split(".").pop().toLowerCase();
  const data = new Uint8Array(await file.arrayBuffer());
  let sections;
  if (ext === "pdf") sections = await pdf(data, report);
  else if (["docx", "pptx", "xlsx"].includes(ext)) sections = office(data, ext);
  else if (
    ["txt", "md", "markdown", "csv", "tsv", "html", "htm", "json"].includes(ext)
  ) {
    if (data.length > 1500000) fail("Split this text file into smaller parts.");
    let text = new TextDecoder(
      data[0] === 255 && data[1] === 254
        ? "utf-16le"
        : data[0] === 254 && data[1] === 255
          ? "utf-16be"
          : "utf-8",
    ).decode(data);
    if (text.includes("\0")) fail("Choose a UTF-8 or UTF-16 text file.");
    if (ext.startsWith("htm")) {
      // Template contents are inert, including remote images and embedded scripts.
      const template = document.createElement("template");
      template.innerHTML = text.replace(
        /<(br|\/p|\/div|\/li|\/tr|\/h[1-6])\s*\/?>/gi,
        "\n",
      );
      template.content
        .querySelectorAll("style,script,noscript,iframe,object")
        .forEach((el) => el.remove());
      text = template.content.textContent;
    }
    sections = [
      { loc: ext === "csv" || ext === "tsv" ? "Table" : "Text", text },
    ];
  } else
    fail(
      "Choose a PDF, DOCX, PPTX, XLSX, TXT, MD, HTML, CSV, TSV or JSON file.",
    );
  const usable = sections.filter((s) => s.text.trim());
  if (!usable.length) fail("No readable text. Scanned pages need OCR first.");
  if (usable.length !== sections.length)
    report(
      "Skipped " +
        (sections.length - usable.length) +
        " empty pages or sections.",
    );
  return { name: file.name, sections: usable, units: sections.length };
}

if (typeof window !== "undefined") window.folioExtract = extract;
