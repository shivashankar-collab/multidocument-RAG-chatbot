import { test } from "node:test";
import assert from "node:assert/strict";
import { database } from "../server/sqlite.js";
import { api } from "../server/api.js";
import { validGeneration, respond, missing } from "../server/generation.js";
import { extract } from "../public/extract.js";
import { asCSV, examples } from "../app/client.js";

function workspace(t) {
  const DB = database();
  t.after(() => DB.close());
  async function call(path, input, stream = false) {
    const result = await api(
      new Request("http://localhost/api/" + path, {
        method: input ? "POST" : "GET",
        body: input ? JSON.stringify(input) : undefined,
        headers: {
          "X-Folio": "1",
          "Content-Type": "application/json",
          Accept: stream ? "application/x-ndjson" : "application/json",
        },
      }),
      { DB },
      "test",
    );
    assert.ok(result.ok, "unexpected status " + result.status);
    if (!stream) return result.json();
    assert.match(result.headers.get("content-type"), /ndjson/);
    const events = (await result.text())
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    assert.equal(events[0].type, "meta");
    assert.ok(events.filter((e) => e.type === "delta").length > 1);
    assert.equal(events.at(-1).type, "done");
    const { turn } = events.at(-1);
    assert.equal(
      events
        .slice(1, -1)
        .map((e) => e.text)
        .join(""),
      turn.answer,
    );
    return turn;
  }
  const upload = async (name, text, units = 1) =>
    (
      await call("documents", {
        name,
        sections: [{ text, loc: "Page " + units }],
        units,
      })
    ).document.id;
  const ask = (scope, question, chat) =>
    call("chat", { scope, question, chat }, true);
  return { upload, ask, call };
}

test("stream both contracts with correct citations, then resolve just the second point", async (t) => {
  const { ask, call } = workspace(t);
  const ids = [];
  for (const f of examples())
    ids.push((await call("documents", await extract(f))).document.id);
  const a = await ask(ids, "Compare the termination clauses in both contracts");
  assert.equal(a.mode, "comparison");
  assert.match(a.answer, /30 days of written notice\. \[1\]/);
  assert.match(a.answer, /60 days of written notice\. \[2\]/);
  assert.match(a.answer, /30 days more notice\. \[1\] \[2\]/);
  assert.equal(a.metrics.matched, 2);
  assert.equal(a.metrics.termMatch, 100);
  const b = await ask(
    [...ids].reverse(),
    "Summarize that second point in a table",
    a.chat,
  );
  assert.equal(b.mode, "table");
  assert.equal(b.sources.length, 1);
  assert.equal(b.sources[0].doc, ids[1]);
  assert.match(b.answer, /60 days of written notice\. \[1\]/);
  assert.doesNotMatch(b.answer, /30 days|Contract_A/);
  assert.ok(b.metrics.context);
  const scoped = await ask(
    [ids[0]],
    "Summarize that second point in a table",
    b.chat,
  );
  assert.equal(scoped.metrics.context, false);
  assert.equal(scoped.answer, missing);
  const history = await call("chats/" + a.chat);
  assert.deepEqual(history.turns[1].metrics, b.metrics);
});

test("compare named PDF headings, retain boundaries, preserve page metadata and filters", async (t) => {
  const { upload, ask, call } = workspace(t);
  const a = await upload(
    "Contract_A.pdf",
    "Termination\n30 days of written notice.\nRenewal\nEvery December.",
    4,
  );
  const b = await upload(
    "Contract_B.pdf",
    "TERMINATION\n60 days of written notice.\nPAYMENT\nNet 14.",
    8,
  );
  const c = await upload(
    "Other.pdf",
    "Termination requires 90 days of written notice.",
  );
  const r = await ask(
    [a, b, c],
    "Compare the termination clauses between Contract_A.pdf and Contract_B.pdf",
  );
  assert.equal(r.sources.length, 2);
  assert.doesNotMatch(r.answer, /Renewal|PAYMENT|Other|90 days/);
  assert.match(r.answer, /30 days more/);
  assert.deepEqual(
    r.sources.map((s) => s.loc),
    ["Page 4", "Page 8"],
  );
  assert.equal(
    (await call("workspace")).documents.find((d) => d.id === b).units,
    8,
  );
  const single = await ask([a], "What is the notice period?");
  assert.match(single.answer, /30 days/);
  assert.doesNotMatch(single.answer, /60|90/);
});
test("unsupported facts abstain even with neighboring keywords", async (t) => {
  const { upload, ask } = workspace(t);
  const id = await upload(
    "Contract.pdf",
    "Termination requires 30 days of written notice. Payment is due within 14 days. The project budget is $500.",
  );
  for (const query of [
    "What is the penalty for late payment?",
    "What is the project's location?",
    "What is the termination fee?",
    "Tell me the CEO's salary",
    "What is the capital of France?",
    "Summarize the refund policy",
  ]) {
    const result = await ask([id], query);
    assert.equal(
      result.answer,
      "I cannot find this information in the provided documents",
      query,
    );
    assert.deepEqual(result.sources, []);
  }
});
test("a follow-up can choose one skill category within a single citation", async (t) => {
  const { upload, ask } = workspace(t);
  const id = await upload(
    "resume.pdf",
    "TECHNICAL SKILLS\nLanguages: Java, Python\nFrameworks: Spring, React\nEDUCATION\nEngineering",
  );
  const r = await ask([id], "what are the technical skills in this document");
  assert.match(r.answer, /Languages: Java, Python \[1\]/);
  const f = await ask([id], "Summarize that second point in a table", r.chat);
  assert.match(f.answer, /Frameworks: Spring, React \[1\]/);
  assert.doesNotMatch(f.answer, /Java|EDUCATION/);
});
test("CSV row answers bind headers to values and keep escaped delimiters", async (t) => {
  const { call, ask } = workspace(t);
  const csv = await extract(
    new File(['City,Revenue,Cost\nPune,"7,500",600\nDelhi,900,700'], "Q3.csv"),
  );
  const doc = (await call("documents", csv)).document;
  const r = await ask([doc.id], "How much revenue did Pune have?");
  assert.match(r.answer, /Pune · Revenue: 7,500 \[1\]/);
  assert.doesNotMatch(r.answer, /Delhi|Cost/);
  assert.equal(r.sources[0].quote, 'Pune,"7,500",600');
  assert.equal(
    (await ask([doc.id], "How many employees work in Delhi?")).answer,
    missing,
  );
  assert.match(
    asCSV([["=SUM(A1)", "a,b", 'a"b']]),
    /"'=SUM\(A1\)","a,b","a""b"/,
  );
});
test("provider deltas must complete a cited claim before emission", async () => {
  const sources = [
    { quote: "Office opens at 8am.", text: "Office opens at 8am." },
  ];
  const env = { GROQ_API_KEY: "test-only" };
  const stream = (fragments) => (url, opts) => {
    assert.equal(JSON.parse(opts.body).stream, true);
    return new Response(
      fragments
        .map(
          (content) =>
            "data: " +
            JSON.stringify({ choices: [{ delta: { content } }] }) +
            "\n\n",
        )
        .join("") + "data: [DONE]\n\n",
    );
  };
  const emitted = [];
  const r = await respond(
    sources,
    "When?",
    "",
    env,
    true,
    stream(["Office opens", " at 8am [", "1]"]),
    { emit: (v) => emitted.push(v) },
  );
  assert.equal(r.mode, "generated");
  assert.equal(emitted.join(""), "Office opens at 8am [1]");
  assert.equal(
    validGeneration("It is closed.\nOffice opens at 8am [1]", sources),
    false,
  );
  assert.equal(
    (
      await respond(
        sources,
        "When?",
        "",
        env,
        true,
        stream(["Office opens at 9am [1]"]),
      )
    ).mode,
    "fallback",
  );
  assert.equal(
    (await respond(sources, "When?", "", env, true, stream(["INSUFFICIENT"])))
      .answer,
    missing,
  );
});
