import { build } from "esbuild";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";

const vendor = "public/vendor";
await mkdir(vendor, { recursive: true });
const copy = (src, name) =>
  copyFile("node_modules/" + src, vendor + "/" + name);
for (const name of ["pdf.min.mjs", "pdf.worker.min.mjs"])
  await copy("pdfjs-dist/build/" + name, name);
for (const [font, style] of [
  ["dm-sans", "normal"],
  ["lora", "normal"],
  ["lora", "italic"],
]) {
  await copy(
    `@fontsource-variable/${font}/files/${font}-latin-wght-${style}.woff2`,
    `${font}-${style}.woff2`,
  );
}
const licenses = [
  "mini-semantic-search",
  "pdfjs-dist",
  "lucide",
  "fflate",
  "@fontsource-variable/dm-sans",
  "@fontsource-variable/lora",
];
let notices = await readFile(
  "node_modules/mini-semantic-search/models/README.md",
  "utf8",
);
for (const name of licenses)
  notices +=
    "\n\n" +
    name +
    "\n" +
    (await readFile("node_modules/" + name + "/LICENSE", "utf8"));
await writeFile(vendor + "/notices.txt", notices);

const compile = (contents, outfile, opts = {}) =>
  build({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true,
    platform: "browser",
    format: "esm",
    outfile,
    ...opts,
  });
await compile('export {unzipSync} from "fflate";', vendor + "/zip.js");
const names =
  "PanelLeft Plus Library Search MessageSquareText BookOpen Settings2 Paperclip Upload CloudUpload Trash2 Moon Sun CircleHelp Check CheckCheck X FileText FileSpreadsheet Presentation Files Copy Download ChevronDown ChevronRight SendHorizontal Sparkles MessagesSquare ListChecks Columns2 RotateCw AlertCircle ExternalLink SquarePen Ellipsis Menu ArrowUpRight BookMarked LoaderCircle FolderOpen TextSearch ScrollText Database ShieldCheck PanelRight FilePlus2 Minus Keyboard CheckSquare Square RefreshCcw".split(
    " ",
  );
await compile(
  "export {createElement," + names.join(",") + '} from "lucide";',
  vendor + "/icons.js",
);
// Embed the pinned weights in the server artifact for both Node and edge isolates.
// Defer unpacking until the first document is indexed.
await compile(
  `
  import {StaticModel} from 'mini-semantic-search';
  import data from './node_modules/mini-semantic-search/models/potion-base-8M.bin';
  let instance;
  export function model(){
    if (!instance) {
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      instance = StaticModel.fromBytes(bytes);
    }
    return instance;
  }
`,
  "server/model.bundle.js",
  {
    loader: { ".bin": "base64" },
    define: { "import.meta.url": '"file:///model.js"' },
  },
);
