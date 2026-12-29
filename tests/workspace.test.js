import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { database } from "../server/sqlite.js";
import { api } from "../server/api.js";
import { indexSections, retrieve, respond } from "../server/rag.js";
import { extract } from "../public/extract.js";

function request(DB, owner = "alice") {
  return async (
    path,
    data,
    status = data ? 201 : 200,
    method = data ? "POST" : "GET",
    headers = {},
  ) => {
    const response = await api(
      new Request("http://localhost/api/" + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-Folio": "1",
          ...headers,
        },
        body: data ? JSON.stringify(data) : undefined,
      }),
      { DB },
      owner,
    );
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result).slice(0, 350));
    return result;
  };
}
const file = (text, name = "report.pdf", loc = "Page 2") => ({
  name,
  sections: [{ text, loc }],
});
const source = (id, text) => ({
  id,
  name: id + ".txt",
  passages: indexSections(file(text).sections),
});
test("semantic reranking beats a distractor with an exact keyword", () => {
  const docs = [
    source(
      "cars",
      "The automobile price starts at $18,000. The car has red paint.",
    ),
  ];
  assert.match(retrieve(docs, "What does the car cost?")[0].quote, /18,000/);
  assert.deepEqual(retrieve(docs, "Who designed the car?"), []);
  assert.deepEqual(retrieve(docs, "What is the population of Venus?"), []);
});
test("overlap, ordering, page boundaries, short answers and Unicode", () => {
  const chunks = indexSections([
    { loc: "Page 1", text: "One useful sentence. ".repeat(150) },
    { loc: "Page 2", text: "ಕನ್ನಡ ಭಾಷೆ." },
  ]);
  assert.ok(
    chunks.length > 3 &&
      chunks.every((c, i) => c.n === i + 1 && c.text.length <= 1050),
  );
  assert.equal(chunks.at(-1).loc, "Page 2");
  assert.equal(
    retrieve([{ id: "p", name: "file.pdf", passages: chunks }], "ಕನ್ನಡ")[0].loc,
    "Page 2",
  );
});
test("multiple uploads, scope, source preview, history and cascading removal", async () => {
  const db = database(),
    call = request(db);
  const a = file("The April budget is ₹5,000. Applications close in May.");
  const b = file("The March budget is ₹7,000.", "march.pptx", "Slide 6");
  const first = (await call("documents", a)).document;
  const second = (await call("documents", b)).document;
  assert.equal(
    (await call("documents", { ...a, name: "copy.txt" }, 200)).duplicate,
    true,
  );
  const both = await call("chat", {
    scope: [first.id, second.id],
    question: "Compare both budgets.",
  });
  assert.match(both.answer, /5,000/);
  assert.match(both.answer, /7,000/);
  assert.deepEqual(both.sources.map((s) => s.loc).sort(), [
    "Page 2",
    "Slide 6",
  ]);
  const only = await call("chat", {
    scope: [first.id],
    question: "What is the budget?",
  });
  assert.doesNotMatch(only.answer, /7,000/);
  const detail = await call("documents/" + first.id);
  assert.ok(!("vector" in detail.passages[0]));
  await call("chat", {
    scope: [first.id],
    chat: only.chat,
    question: "When do applications close?",
  });
  const history = await call("chats/" + only.chat);
  assert.equal(history.turns.length, 2);
  assert.equal(history.turns[0].answer, only.answer);
  assert.equal((await call("workspace")).chats.length, 2);
  await call("documents/" + second.id, null, 200, "DELETE");
  await call("chats/" + both.chat, null, 404);
  assert.equal((await call("workspace")).chats.length, 1);
  await call("chats/" + only.chat, null, 200, "DELETE");
  assert.equal((await call("workspace")).chats.length, 0);
  db.close();
});
test("identity is required and records are isolated", async () => {
  const db = database(),
    a = request(db),
    b = request(db, "bob");
  await request(db, null)("workspace", null, 401);
  await a("documents", file("x"), 403, "POST", {
    "sec-fetch-site": "cross-site",
  });
  const { document } = await a(
    "documents",
    file("The telescope costs 700 dollars."),
  );
  const q = { scope: [document.id], question: "What does the telescope cost?" };
  const turn = await a("chat", q);
  await b("documents/" + document.id, null, 404);
  await b("chat", q, 404);
  await b("chats/" + turn.chat, null, 404);
  await b("turns/" + turn.id, { answer: "Unrelated [1]" }, 404, "PATCH");
  await b("documents/" + document.id, null, 200, "DELETE");
  const work = await a("workspace");
  assert.equal(work.documents.length, 1);
  assert.equal(work.chats.length, 1);
  db.close();
});
test("invalid inputs and resource limits fail safely", async () => {
  const db = database(),
    call = request(db);
  await call("documents", file("   "), 422);
  await call("documents", file("a".repeat(500001)), 413);
  await call("documents", file("a".repeat(1100100)), 413);
  await call("documents", { name: "x", sections: [{}] }, 400);
  await call("chat", { question: "ok", scope: [] }, 400);
  await call("chat", { question: "?", scope: ["bad-id"] }, 400);
  await call("chat", { question: "", scope: [crypto.randomUUID()] }, 400);
  db.close();
});
test("provider unavailable or invalid citations fall back without leaking secrets", async () => {
  const docs = [source("clock", "The office opens at 8am.")];
  const sources = retrieve(docs, "When does the office open?");
  const env = { HUGGINGFACEHUB_API_TOKEN: "example-test-value" };
  for (const fake of [
    () => {
      throw Error(env.HUGGINGFACEHUB_API_TOKEN);
    },
    () => Response.json({ choices: [{ message: { content: "Hello [75]" } }] }),
  ]) {
    const r = await respond(sources, "Hours?", "", env, true, fake);
    assert.equal(r.mode, "fallback");
    assert.doesNotMatch(r.answer, /example-test-value/);
    assert.match(r.answer, /8am/);
  }
  const r = await respond(sources, "Hours?", "", env, true, () =>
    Response.json({ choices: [{ message: { content: "8am [1]" } }] }),
  );
  assert.equal(r.mode, "generated");
});
test("stored on-device answers need valid citations and an existing turn", async () => {
  const db = database(),
    call = request(db);
  const { document } = await call("documents", file("The city is Mysuru."));
  const t = await call("chat", {
    question: "Which city?",
    scope: [document.id],
  });
  await call("turns/" + t.id, { answer: "Wrong [9]" }, 422, "PATCH");
  await call("turns/" + t.id, { answer: "Mysuru [1]" }, 200, "PATCH");
  assert.equal((await call("chats/" + t.chat)).turns[0].mode, "local");
  db.close();
});
test("SQLite data survives a restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "folio-test-"));
  try {
    const path = join(dir, "test.sqlite");
    let db = database(path);
    const { document } = await request(db)(
      "documents",
      file("Ravi leads the field team."),
    );
    db.close();
    db = database(path);
    const answer = await request(db)("chat", {
      question: "Who leads the team?",
      scope: [document.id],
    });
    assert.match(answer.answer, /Ravi/);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("text ingestion and error messages", async () => {
  const text = await extract(new File(["Folio tests"], "notes.txt"));
  assert.equal(text.sections[0].text, "Folio tests");
  await assert.rejects(() => extract(new File([" "], "empty.txt")), /readable/);
  await assert.rejects(
    () => extract(new File(["bad"], "archive.exe")),
    /Choose/,
  );
});

test("section answers collect wrapped rows across overlapping chunks, not just a heading", async () => {
  const db = database(),
    call = request(db);
  const text = [
    "Background and context. ".repeat(37),
    "TECHNICAL SKILLS ",
    "•   Languages:   Kotlin, Ruby,",
    "TypeScript, Swift, C#",
    "•   Data storage:   Structured Query Language",
    "(SQL)",
    "•   Infrastructure:   Podman, Terraform",
    "WORK EXPERIENCE",
    "•   A different technology from a previous job",
  ].join("\n");
  const { document } = await call("documents", file(text));
  assert.ok(document.count >= 2);
  let chat;
  for (const question of [
    "technical skills",
    "what are the technical skills in this document",
    "List the skills mentioned in my resume.",
  ]) {
    const t = await call("chat", { question, scope: [document.id], chat });
    chat = t.chat;
    assert.equal(t.mode, "section");
    assert.equal(t.sources[0].items.length, 3);
    assert.equal(t.sources[0].endN, 2);
    assert.match(t.answer, /Kotlin, Ruby, TypeScript, Swift, C#/);
    assert.equal(t.answer.split("Swift").length, 2);
    assert.match(t.answer, /Structured Query Language \(SQL\)/);
    assert.match(t.answer, /Podman, Terraform/);
    assert.doesNotMatch(
      t.answer,
      /Background|TECHNICAL SKILLS|WORK EXPERIENCE|previous job/,
    );
  }
  db.close();
});

test("old heading-only chat entries show corrected results on read, without rewriting history", async () => {
  const db = database(),
    call = request(db);
  const { document } = await call(
    "documents",
    file("Technical Skills\nLanguages: Rust, Go\nProjects\nChat service"),
  );
  const t = await call("chat", {
    question: "technical skills",
    scope: [document.id],
  });
  const old = [{ doc: document.id, quote: "TECHNICAL SKILLS", n: 1 }];
  db.prepare("UPDATE turns SET answer=?,mode=?,sources=? WHERE id=?")
    .bind("TECHNICAL SKILLS [1]", "excerpts", JSON.stringify(old), t.id)
    .run();
  const result = await call("chats/" + t.chat);
  assert.match(result.turns[0].answer, /Rust, Go/);
  assert.doesNotMatch(result.turns[0].answer, /Projects/);
  assert.equal(
    db.prepare("SELECT answer FROM turns WHERE id=?").bind(t.id).first().answer,
    "TECHNICAL SKILLS [1]",
  );
  db.close();
});

test("empty headings do not masquerade as evidence, and requests for specific fields stay narrow", () => {
  const blank = source(
    "empty",
    "TECHNICAL SKILLS\nEDUCATION\nDegree in biology",
  );
  assert.deepEqual(retrieve([blank], "technical skills"), []);
  const cv = source(
    "cv",
    "TECHNICAL SKILLS\n• Programming languages: Ada,\nDart\n• Frameworks: Flutter\nEDUCATION\nHistory",
  );
  assert.deepEqual(
    retrieve([cv], "What programming languages are listed?")[0].items,
    ["Ada, Dart"],
  );
  assert.deepEqual(retrieve([cv], "Education")[0].items, ["History"]);
});

test("section answers preserve distinct files and page references", async () => {
  const a = source(
    "first",
    "## Requirements\n- Valid ID\n- Reference letter\n## Benefits\nParking",
  );
  const b = source(
    "second",
    "REQUIREMENTS\n• Driving licence\nBENEFITS\nMeals",
  );
  const hits = retrieve([a, b], "List requirements");
  const r = await respond(hits, "List requirements", "", {}, false);
  assert.equal(hits.length, 2);
  assert.match(r.answer, /Valid ID \[1\]/);
  assert.match(r.answer, /Driving licence \[2\]/);
  assert.doesNotMatch(r.answer, /Parking|Meals/);
});
