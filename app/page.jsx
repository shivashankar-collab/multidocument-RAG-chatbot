"use client";
import { browserOnly } from "./transport.js";
import { useState, useRef, useEffect } from "react";
import {
  Send,
  BookOpen,
  Check,
  CircleHelp,
  ClipboardList,
  Columns2,
  Download,
  Files,
  FilePlus2,
  FileSearch,
  LoaderCircle,
  Menu,
  MessageSquare,
  Moon,
  PanelLeft,
  Paperclip,
  Plus,
  Search,
  Settings2,
  Sun,
  Trash2,
  UploadCloud,
  X,
  ChevronDown,
  ShieldCheck,
  Table2,
} from "lucide-react";
import {
  call,
  readAnswer,
  localAnswer,
  download,
  transcript,
  examples,
  accepted,
} from "./client";
import { Answer, SourceView, Tool } from "./answer";

function Drawer({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="drawer">
        <header>
          <h2>{title}</h2>
          <Tool label="Close" onClick={close}>
            <X />
          </Tool>
        </header>
        <div className="drawer-body">{children}</div>
      </div>
    </dialog>
  );
}
function Document({ doc, n }) {
  const [term, setTerm] = useState("");
  const rows = doc.passages.filter((p) =>
    p.text.toLowerCase().includes(term.toLowerCase()),
  );
  useEffect(() => {
    if (n)
      document.getElementById("chunk" + n)?.scrollIntoView({ block: "center" });
  }, [n]);
  return (
    <div className="stack">
      <h3 className="break-all">{doc.name}</h3>
      <input
        className="box"
        type="search"
        placeholder="Search document"
        aria-label="Search document"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      <span className="sub">
        {rows.length} of {doc.count} chunks
      </span>
      {rows.map((p) => (
        <section key={p.n} id={"chunk" + p.n}>
          <span className="eyebrow">
            {p.loc} · Chunk {p.n}
          </span>
          <div className={"passage " + (n === p.n ? "chosen" : "")}>
            {p.text}
          </div>
        </section>
      ))}
    </div>
  );
}

const nLabel = (n, type) => n + " " + type + (n === 1 ? "" : "s");
const details = (d) => {
  const type = /\.pdf$/i.test(d.name)
    ? "page"
    : /\.pptx$/i.test(d.name)
      ? "slide"
      : /\.xlsx$/i.test(d.name)
        ? "sheet"
        : "";
  return (
    (type && d.units ? nLabel(d.units, type) + " · " : "") +
    nLabel(d.count, "chunk")
  );
};
export default function Page() {
  const [docs, setDocs] = useState([]),
    [scope, setScope] = useState([]),
    [chats, setChats] = useState([]),
    [turns, setTurns] = useState([]);
  const [draft, setDraft] = useState(null),
    [text, setText] = useState(""),
    [dark, setDark] = useState(false),
    [rail, setRail] = useState(true),
    [mobile, setMobile] = useState(false);
  const [jobs, setJobs] = useState([]),
    [drag, setDrag] = useState(false),
    [panel, setPanel] = useState(null),
    [toast, setToast] = useState(""),
    [busy, setBusy] = useState(true);
  const [provider, setProvider] = useState(null),
    [local, setLocal] = useState(false),
    [engine, setEngine] = useState("excerpts"),
    [limit, setLimit] = useState(5),
    [filter, setFilter] = useState("");
  const [offline, setOffline] = useState(false);
  const upload = useRef(null),
    field = useRef(null),
    chatView = useRef(null),
    stick = useRef(true),
    timer = useRef(null);
  const active = turns[0]?.chat;
  const started = Boolean(draft || turns.length);
  const all = docs.length > 0 && scope.length === docs.length;
  function notify(t) {
    setToast(t);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 4500);
  }
  const close = () => setPanel(null);
  const open = (p) => {
    setFilter("");
    setPanel(p);
    setMobile(false);
  };
  const title = turns[0]?.question || draft?.question || "Document chat";
  const toggle = (id) =>
    setScope((old) =>
      old.includes(id) ? old.filter((s) => s !== id) : [...old, id],
    );
  const scopeText = all
    ? "All documents"
    : scope.length
      ? scope.length + " selected"
      : "Select documents";
  async function init(reset = true) {
    try {
      const state = await call("workspace");
      setDocs(state.documents);
      setChats(state.chats);
      const ids = state.documents.map((d) => d.id);
      setScope((prev) => (reset ? ids : prev.filter((id) => ids.includes(id))));
      setProvider(state.provider);
      setOffline(false);
      const mode = localStorage.folioMode;
      if (
        (mode === "hosted" && state.provider) ||
        (mode === "local" && window.LanguageModel)
      )
        setEngine(mode);
    } catch (e) {
      setOffline(true);
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    setDark(localStorage.folioTheme === "dark");
    setLimit(Number(localStorage.folioLimit) || 5);
    setLocal(Boolean(window.LanguageModel));
    init();
    function keys(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open({ title: "Search chats", type: "search" });
      }
      if (e.key === "Escape") setMobile(false);
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  useEffect(() => {
    if (chatView.current && stick.current)
      chatView.current.scrollTop = chatView.current.scrollHeight;
  }, [turns, draft]);
  useEffect(() => {
    const el = field.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(160, Math.max(44, el.scrollHeight)) + "px";
    }
  }, [text, started]);
  function pick() {
    if (!busy) {
      close();
      upload.current.click();
    }
  }
  function newChat() {
    if (!busy) {
      setTurns([]);
      setText("");
      setMobile(false);
      close();
      stick.current = true;
      field.current?.focus();
    }
  }
  async function loadChat(id) {
    if (busy) return;
    setBusy(true);
    close();
    setMobile(false);
    try {
      const { turns } = await call("chats/" + id);
      stick.current = true;
      setTurns(turns);
      setText("");
      setScope(
        turns.at(-1).scope.filter((id) => docs.some((d) => d.id === id)),
      );
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function showDoc(id, n) {
    try {
      const doc = await call("documents/" + id);
      open({ title: "Document text", doc, n });
    } catch (e) {
      notify(e.message);
    }
  }
  async function remove() {
    if (busy) return;
    setBusy(true);
    close();
    try {
      await call(panel.path, undefined, "DELETE");
      if (
        panel.path.endsWith(active) ||
        turns.some((t) => t.sources.some((s) => panel.path.endsWith(s.doc)))
      )
        setTurns([]);
      await init(false);
      notify("Removed");
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function ingest(list, sample = false) {
    if (busy || !list.length) return;
    const files = Array.from(list);
    setBusy(true);
    close();
    setMobile(false);
    setJobs(files.map((f) => ({ name: f.name, status: "Queued" })));
    const added = [];
    try {
      if (!window.folioExtract) {
        await new Promise((resolve, reject) => {
          const reader = document.createElement("script");
          reader.type = "module";
          reader.src = "./extract.js";
          reader.onload = resolve;
          reader.onerror = () =>
            reject(
              Error(
                "Could not load the document reader. Reload the page and try again.",
              ),
            );
          document.head.append(reader);
        });
      }
      const extract = window.folioExtract;
      for (const [i, file] of files.entries()) {
        const update = (status, error = false, done = false) =>
          setJobs((prev) =>
            prev.map((j, k) => (k === i ? { ...j, status, error, done } : j)),
          );
        try {
          update("Reading…");
          const data = await extract(file, (s) => update(s));
          update("Chunking & indexing…");
          const r = await call("documents", data),
            d = r.document;
          setDocs((old) => [d, ...old.filter((x) => x.id !== d.id)]);
          added.push(d.id);
          setScope((old) => [...new Set([...old, d.id])]);
          update(r.duplicate ? "Already indexed" : "Indexed", false, true);
        } catch (e) {
          update(e.message, true);
        }
      }
      if (added.length) {
        if (sample) {
          setScope([...new Set(added)]);
          setTurns([]);
          setText("");
        }
        notify(nLabel(added.length, "document") + " ready");
      }
    } catch (e) {
      notify(e.message);
      setJobs([]);
    } finally {
      setJobs((old) => old.filter((j) => j.error));
      setBusy(false);
    }
  }
  async function ask(q) {
    if (busy || !q.trim()) return;
    if (!scope.length) {
      if (!docs.length) pick();
      else open({ title: "Select documents", type: "scope" });
      return;
    }
    setBusy(true);
    setText("");
    setMobile(false);
    stick.current = true;
    setDraft({ question: q.trim(), sources: [], answer: "", mode: "pending" });
    try {
      let t = await readAnswer(
        {
          question: q.trim(),
          scope,
          chat: active,
          limit,
          useAI: engine === "hosted",
        },
        setDraft,
      );
      if (engine === "local" && t.mode === "excerpts") {
        try {
          t = await localAnswer(t);
        } catch {
          notify("On-device generation unavailable. Showing the cited text.");
        }
      }
      setTurns((prev) => [...prev, t]);
      setChats((prev) => [
        { chat: t.chat, question: turns[0]?.question || t.question },
        ...prev.filter((c) => c.chat !== t.chat),
      ]);
    } catch (e) {
      setText(q);
      notify(e.message);
    } finally {
      setBusy(false);
      setDraft(null);
      requestAnimationFrame(() => {
        if (window.innerWidth > 760) field.current?.focus();
      });
    }
  }
  const selection = () => open({ title: "Select documents", type: "scope" });
  const uploadBox = (
    <button className="upload" disabled={busy} onClick={pick}>
      <UploadCloud />
      <span>
        <b>Upload documents</b>
        <small>Drop files or click to browse</small>
      </span>
    </button>
  );
  const selectAll = (
    <button
      className="link"
      disabled={busy}
      onClick={() => setScope(all ? [] : docs.map((d) => d.id))}
    >
      {all ? "Clear all" : "Select all"}
    </button>
  );
  const files = docs.map((d) => (
    <div
      className={"docrow " + (scope.includes(d.id) ? "selected" : "")}
      key={d.id}
    >
      <input
        type="checkbox"
        checked={scope.includes(d.id)}
        onChange={() => toggle(d.id)}
        aria-label={"Search " + d.name}
        disabled={busy}
      />
      <button
        className="docname"
        title={"View " + d.name}
        onClick={() => showDoc(d.id)}
      >
        <b className="truncate">{d.name}</b>
        <small>
          <span className="indexed">
            <Check />
            Indexed
          </span>{" "}
          · {details(d)}
        </small>
      </button>
      <Tool
        label={"Remove " + d.name}
        disabled={busy}
        onClick={() =>
          open({
            title: "Remove document?",
            path: "documents/" + d.id,
            name: d.name,
          })
        }
      >
        <Trash2 />
      </Tool>
    </div>
  ));
  const chatRows = chats
    .filter(
      (c) =>
        !panel ||
        panel.type !== "search" ||
        c.question.toLowerCase().includes(filter.toLowerCase()),
    )
    .map((c) => (
      <div
        key={c.chat}
        className={"chatrow " + (active === c.chat ? "active" : "")}
      >
        <button
          onClick={() => loadChat(c.chat)}
          disabled={busy}
          title={c.question}
        >
          <MessageSquare />
          <span className="truncate">{c.question}</span>
        </button>
        <Tool
          disabled={busy}
          label={"Delete chat " + c.question}
          onClick={() =>
            open({
              title: "Delete conversation?",
              path: "chats/" + c.chat,
              name: c.question,
            })
          }
        >
          <Trash2 />
        </Tool>
      </div>
    ));
  const taskRows = jobs.map((j, i) => (
    <div className="job" key={i}>
      {!j.error && !j.done && <LoaderCircle className="spin" />}
      <span className="min-w-0">
        <b className="block truncate">{j.name}</b>
        <small>{j.status}</small>
      </span>
      {j.error && (
        <Tool
          label="Dismiss error"
          onClick={() => setJobs((old) => old.filter((x) => x !== j))}
        >
          <X />
        </Tool>
      )}
    </div>
  ));
  const samples = () => ingest(examples(), true);
  const demo = (
    <button className="link" disabled={busy} onClick={samples}>
      <BookOpen />
      Try sample contracts
    </button>
  );
  const composer = (
    <div className="compose">
      <textarea
        aria-label="Ask a question"
        ref={field}
        rows={1}
        maxLength={1800}
        value={text}
        placeholder={
          scope.length
            ? "Ask a question about your documents…"
            : "Ask a question or attach documents…"
        }
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            ask(text);
          }
        }}
      />
      <div className="flex items-center gap-2">
        <Tool label="Attach files" onClick={pick} disabled={busy}>
          <Paperclip />
        </Tool>
        <button className="mini" onClick={docs.length ? selection : pick}>
          <Files />
          {docs.length ? scopeText : "Add documents"}
          <ChevronDown />
        </button>
        <button
          className="send ml-auto"
          disabled={busy || !text.trim()}
          aria-label="Send question"
          onClick={() => ask(text)}
        >
          {busy ? <LoaderCircle className="spin" /> : <Send />}
        </button>
      </div>
    </div>
  );
  const hints =
    scope.length > 1
      ? [
          [Columns2, "Compare documents", "Compare the selected documents"],
          [ClipboardList, "Summarize key points", "Summarize the key points"],
          [Table2, "Make a table", "Summarize these documents in a table"],
        ]
      : [
          [ClipboardList, "Summarize", "Summarize the key points"],
          [
            FileSearch,
            "Technical skills",
            "What are the technical skills in this document?",
          ],
          [Table2, "Make a table", "Summarize this document in a table"],
        ];
  if (
    scope.length === 2 &&
    docs
      .filter((d) => scope.includes(d.id))
      .every((d) => /^Contract_[AB]\.md$/.test(d.name))
  )
    hints[0] = [
      Columns2,
      "Compare termination clauses",
      "Compare the termination clauses in both contracts",
    ];
  return (
    <div
      className={
        "shell " + (rail ? "" : "collapsed ") + (mobile ? "mobile " : "")
      }
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy) setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        ingest(e.dataTransfer.files);
      }}
    >
      <input
        ref={upload}
        type="file"
        multiple
        hidden
        accept={accepted}
        onChange={(e) => {
          ingest(e.target.files);
          e.target.value = "";
        }}
      />
      {drag && (
        <div className="drop">
          <UploadCloud />
          Drop your documents here
        </div>
      )}
      {mobile && (
        <button
          aria-label="Close sidebar"
          className="veil"
          onClick={() => setMobile(false)}
        />
      )}
      <aside>
        <div className="brand">
          <img src="./favicon.svg" alt="" width={34} height={34} /> Folio
          <Tool
            label="Hide sidebar"
            onClick={() => {
              if (window.innerWidth <= 800) setMobile(false);
              else setRail(false);
            }}
          >
            <PanelLeft />
          </Tool>
        </div>
        <button className="primary" onClick={newChat} disabled={busy}>
          <Plus />
          New chat
        </button>
        <section className="library">
          <div className="labelrow">
            <h2>
              Documents <em>{docs.length}</em>
            </h2>
            {docs.length > 0 && selectAll}
          </div>
          {uploadBox}
          <div className="filelist">
            {taskRows}
            {files}
          </div>
        </section>
        <section className="history">
          <div className="labelrow">
            <h2>Recent chats</h2>
            <Tool
              label="Search chats (Ctrl K)"
              onClick={() => open({ title: "Search chats", type: "search" })}
            >
              <Search />
            </Tool>
          </div>
          <div className="chatlist">
            {chatRows.length ? (
              chatRows
            ) : (
              <p className="empty">Your conversations will appear here.</p>
            )}
          </div>
        </section>
        <footer>
          <button onClick={() => open({ title: "Settings", type: "settings" })}>
            <Settings2 />
            Settings
          </button>
          <Tool
            label="Help and shortcuts"
            onClick={() => open({ title: "Help & shortcuts", type: "help" })}
          >
            <CircleHelp />
          </Tool>
        </footer>
      </aside>
      <main>
        <header className="topbar">
          <div className="toggle">
            <Tool
              label="Open sidebar"
              onClick={() =>
                window.innerWidth <= 800 ? setMobile(true) : setRail(true)
              }
            >
              <Menu />
            </Tool>
          </div>
          <div className="title truncate">{title}</div>
          {turns.length > 0 && (
            <Tool
              label="Export conversation"
              onClick={() =>
                download(
                  "Folio-chat.txt",
                  turns
                    .map((t) => t.question + "\n\n" + transcript(t))
                    .join("\n\n——\n\n"),
                )
              }
            >
              <Download />
            </Tool>
          )}
          <Tool
            label={dark ? "Light mode" : "Dark mode"}
            onClick={() => {
              localStorage.folioTheme = dark ? "light" : "dark";
              setDark(!dark);
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </Tool>
          <button className="secondary" onClick={selection}>
            <Files />
            <span>Sources</span>
            <em>{scope.length}</em>
          </button>
        </header>
        {offline && (
          <button className="retry" onClick={() => init()}>
            Workspace unavailable. Retry
          </button>
        )}
        {!started ? (
          <div className="welcome">
            <div className="intro">
              <img src="./folio.svg" alt="" className="art" />
              <h1>
                Chat with your <i>documents</i>
              </h1>
              <p>
                Ask questions, compare files, and check each answer against its
                source.
              </p>
              {!docs.length ? (
                <div className="upload-main">
                  <button onClick={pick} className="primary" disabled={busy}>
                    <FilePlus2 />
                    Upload documents
                  </button>
                  <span>or drop PDF, Word, CSV, and Markdown files here</span>
                  {demo}
                </div>
              ) : (
                <>
                  {composer}
                  {scope.length > 0 ? (
                    <div className="prompts">
                      {hints.map(([Icon, label, q]) => (
                        <button
                          disabled={busy}
                          key={label}
                          onClick={() => ask(q)}
                        >
                          <Icon />
                          {label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <button className="link mt-5" onClick={selection}>
                      Choose documents to search
                    </button>
                  )}
                </>
              )}
              {!!jobs.length && <div className="mobilejobs">{taskRows}</div>}
            </div>
          </div>
        ) : (
          <>
            <div
              className="conversation"
              ref={chatView}
              onScroll={(e) => {
                const el = e.currentTarget;
                stick.current =
                  el.scrollHeight - el.clientHeight - el.scrollTop < 110;
              }}
            >
              <div className="content">
                {[...turns, ...(draft ? [draft] : [])].map((t) => (
                  <Answer
                    key={t.id || "draft"}
                    turn={t}
                    open={open}
                    busy={busy}
                    ask={ask}
                    notify={notify}
                  />
                ))}
                {!busy &&
                  turns.at(-1)?.sources?.length > 0 &&
                  turns.at(-1).mode !== "table" && (
                    <div className="prompts follow">
                      <button onClick={() => ask("Summarize that in a table")}>
                        <Table2 />
                        Show as table
                      </button>
                      {turns
                        .at(-1)
                        .sources.reduce(
                          (n, s) => n + (s.items?.length || 1),
                          0,
                        ) > 1 && (
                        <button
                          onClick={() =>
                            ask("Summarize that second point in a table")
                          }
                        >
                          Summarize the second point
                        </button>
                      )}
                    </div>
                  )}
              </div>
            </div>
            <div className="bottom content">
              {composer}
              <small>
                Check the cited passages to verify important details.
              </small>
            </div>
          </>
        )}
        {!started && (
          <div className="privacy">
            <ShieldCheck />
            {browserOnly ? "Documents and chats are saved in this browser only" : "Original files stay in your browser"}
          </div>
        )}
        {toast && (
          <div role="status" className="toast">
            {toast}
          </div>
        )}
      </main>
      {panel && (
        <Drawer title={panel.title} close={close}>
          {panel.sources && <SourceView {...panel} openDocument={showDoc} />}
          {panel.doc && <Document {...panel} />}
          {panel.type === "scope" && (
            <div className="stack">
              <p>Choose the files Folio should use for your next question.</p>
              {uploadBox}
              <div>
                <div className="labelrow">
                  <strong>{scope.length} selected</strong>
                  {!!docs.length && selectAll}
                </div>
                {taskRows}
                {files}
              </div>
              <button className="primary" onClick={close}>
                <Check />
                Done
              </button>
              {demo}
            </div>
          )}
          {panel.type === "search" && (
            <div className="stack">
              <input
                className="box"
                type="search"
                autoFocus
                placeholder="Search chat titles"
                aria-label="Search chat titles"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <div>
                {chatRows.length ? chatRows : "No matching conversations."}
              </div>
            </div>
          )}
          {panel.path && (
            <div className="stack">
              <strong className="break-all">{panel.name}</strong>
              <p>
                {panel.path.startsWith("documents")
                  ? "This removes the document and every chat citing it."
                  : "This removes all questions and answers in this conversation."}{" "}
                This cannot be undone.
              </p>
              <button className="danger" onClick={remove}>
                <Trash2 />
                Delete
              </button>
              <button className="secondary" onClick={close}>
                Cancel
              </button>
            </div>
          )}
          {panel.type === "help" && (
            <div className="stack">
              <h3>Working with sources</h3>
              <p>
                Drop up to 30 files. Each can be up to 20 MB, with up to 500 KB
                of extracted text. Scans need OCR before upload.
              </p>
              <p>
                Check the files to include in your next question. Click a file
                name to search its indexed text. Open a numbered badge to see
                the exact passage.
              </p>
              <p>
                Try “Compare the termination clauses” followed by “Summarize
                that second point in a table”. Keep the selection unchanged for
                follow-ups.
              </p>
              {demo}
              <h3>Shortcuts</h3>
              <p>
                Enter sends a question. Shift + Enter starts a new line. Ctrl or
                ⌘ + K searches conversations.
              </p>
            </div>
          )}
          {panel.type === "settings" && (
            <div className="stack">
              <label>
                Answer mode
                <select
                  className="box"
                  value={engine}
                  onChange={(e) => {
                    setEngine(e.target.value);
                    localStorage.folioMode = e.target.value;
                  }}
                >
                  <option value="excerpts">Cited answers</option>
                  {local && <option value="local">On-device AI</option>}
                  {provider && <option value="hosted">{provider}</option>}
                </select>
              </label>
              <p>
                {engine === "hosted"
                  ? "Questions and retrieved passages go to " +
                    provider +
                    " for generation. Usage may incur fees."
                  : engine === "local"
                    ? "Your browser may download an AI model. Responses are stored in your workspace."
                    : "Hybrid search uses local embeddings and keywords. It assembles source text and structured comparisons without sending passages to an external model."}
              </p>
              <label>
                Maximum source matches
                <select
                  className="box"
                  value={limit}
                  onChange={(e) => {
                    setLimit(+e.target.value);
                    localStorage.folioLimit = e.target.value;
                  }}
                >
                  {[2, 3, 4, 5, 6, 7, 8].map((i) => (
                    <option value={i} key={i}>
                      {i}
                    </option>
                  ))}
                </select>
              </label>
              {browserOnly && <p>This workspace is stored in this browser profile. Anyone using the same profile can open it. Clearing site data removes your files and chats. Use the download button to keep a copy of important answers.</p>}
              <h3>Retrieval metrics</h3>
              <p>
                Term match measures the share of query keywords in the evidence.
                Synonyms can lower it. Time includes loading and ranking. Counts
                show distinct matched chunks and files. They measure coverage.
                Verify accuracy against the cited text.
              </p>
              {demo}
            </div>
          )}
        </Drawer>
      )}
    </div>
  );
}
