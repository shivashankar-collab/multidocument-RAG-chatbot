import { headingOnly, sectionSources, sectionAnswer } from "./sections.js";
import { indexSections } from "./rag.js";
import { validGeneration, provider, respond } from "./generation.js";
import { plan } from "./plan.js";

const idPattern = /^[0-9a-f-]{36}$/;
const utf8 = new TextEncoder();
const bytes = (s) => utf8.encode(s).length;
const metadata =
  "id,name,created,bytes,count,coalesce(units, CASE WHEN lower(name) LIKE '%.pdf' THEN cast(substr(json_extract(passages,'$[#-1].loc'),6) AS integer) END) AS units";
const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function requireThat(ok, status, message) {
  if (!ok) throw new Problem(status, message);
}
async function parse(request, max) {
  requireThat(
    request.headers.get("content-type")?.split(";")[0] === "application/json",
    415,
    "Send JSON.",
  );
  requireThat(
    request.body && Number(request.headers.get("content-length")) <= max,
    413,
    "Request is too large or empty.",
  );
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new Problem(413, "Request is too large.");
    }
    chunks.push(value);
  }
  let body;
  try {
    body = JSON.parse(await new Blob(chunks).text());
  } catch {}
  requireThat(
    body && typeof body === "object" && !Array.isArray(body),
    400,
    "Invalid JSON.",
  );
  return body;
}
async function addDocument(req, stmt, owner) {
  const { name, sections, units } = await parse(req, 1100000);
  requireThat(
    typeof name === "string" &&
      name.trim() &&
      name.length <= 200 &&
      !/[\p{Cc}]/u.test(name),
    400,
    "Invalid file name.",
  );
  requireThat(
    Array.isArray(sections) && sections.length > 0 && sections.length <= 500,
    400,
    "Send 1–500 sections.",
  );
  const valid = sections.every(
    (s) =>
      s &&
      typeof s.text === "string" &&
      typeof s.loc === "string" &&
      s.loc.length <= 90,
  );
  requireThat(valid, 400, "Invalid document sections.");
  const plain = sections
    .map((s) => s.text.trim())
    .join("\n")
    .trim();
  const size = bytes(plain);
  requireThat(size > 0, 422, "No readable text found. Scanned pages need OCR.");
  requireThat(
    size <= 500000,
    413,
    "Split this file into parts under 500 KB of extracted text.",
  );
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(plain))),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
  const existing = await stmt(
    "SELECT " + metadata + " FROM documents WHERE owner=? AND digest=?",
    owner,
    digest,
  ).first();
  if (existing) return json({ document: existing, duplicate: true });
  const passages = indexSections(sections);
  const serialized = JSON.stringify(passages);
  requireThat(
    passages.length <= 900 && bytes(serialized) < 1650000,
    413,
    "Too many passages. Split this document into smaller files.",
  );
  const doc = {
    id: crypto.randomUUID(),
    name: name.trim(),
    created: Date.now(),
    bytes: size,
    count: passages.length,
    units:
      Number.isInteger(units) && units >= sections.length && units <= 500
        ? units
        : sections.length,
  };
  const saved = await stmt(
    "INSERT OR IGNORE INTO documents(id,owner,name,digest,created,bytes,count,passages,units) " +
      "SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*)<30 AND COALESCE(SUM(bytes),0)+?<=4000000 AND COALESCE(SUM(count),0)+?<=5500 FROM documents WHERE owner=?) RETURNING id",
    doc.id,
    owner,
    doc.name,
    digest,
    doc.created,
    size,
    doc.count,
    serialized,
    doc.units,
    size,
    doc.count,
    owner,
  ).first();
  requireThat(
    saved,
    409,
    "Duplicate or workspace limit reached. Remove unused sources and retry.",
  );
  return json({ document: doc, duplicate: false }, 201);
}

async function ask(req, stmt, owner, env) {
  const { question, scope, chat, useAI, limit } = await parse(req, 16000);
  requireThat(
    typeof question === "string" && question.trim() && question.length <= 1800,
    400,
    "Enter a question of up to 1,800 characters.",
  );
  requireThat(
    Array.isArray(scope) &&
      scope.length &&
      scope.length <= 30 &&
      scope.every((id) => typeof id === "string" && idPattern.test(id)),
    400,
    "Select at least one valid document.",
  );
  const ids = JSON.stringify([...new Set(scope)]);
  const current = chat ?? crypto.randomUUID();
  requireThat(
    typeof current === "string" && idPattern.test(current),
    400,
    "Invalid chat.",
  );
  const prior =
    chat &&
    (await stmt(
      "SELECT question,scope,mode,sources FROM turns WHERE owner=? AND chat=? ORDER BY created DESC,id DESC LIMIT 1",
      owner,
      chat,
    ).first());
  requireThat(!chat || prior, 404, "This chat was removed. Start a new chat.");
  const start = Date.now();
  const { results } = await stmt(
    "SELECT id,name,passages FROM documents WHERE owner=? AND id IN (SELECT value FROM json_each(?)) ORDER BY created,id",
    owner,
    ids,
  ).all();
  requireThat(
    results.length === new Set(scope).size,
    404,
    "A selected document is missing. Reload your workspace.",
  );
  for (const d of results) d.passages = JSON.parse(d.passages);
  const same =
    prior &&
    JSON.parse(prior.scope).sort().join() === JSON.parse(ids).sort().join();
  const context = same ? (await presentHistory([prior], stmt, owner))[0] : null;
  const result = plan(
    results,
    question.trim(),
    context,
    Number.isInteger(limit) ? Math.min(8, Math.max(limit, 1)) : 5,
  );
  const { sources, previous, matched, files, searched } = result;
  const metrics = {
    retrievalMs: Date.now() - start,
    matched,
    termMatch: result.termMatch,
    files,
    searched,
    context: Boolean(previous),
  };
  const finish = async (send) => {
    send?.({ type: "meta", sources, metrics });
    const reply = await respond(
      sources,
      question.trim(),
      previous,
      env,
      useAI === true,
      fetch,
      {
        ...result,
        emit: send ? (text) => send({ type: "delta", text }) : undefined,
        reset: () => send?.({ type: "reset" }),
      },
    );
    if (reply.mode === "unanswered") sources.length = 0;
    metrics.totalMs = Date.now() - start;
    const turn = {
      id: crypto.randomUUID(),
      chat: current,
      created: Date.now(),
      question: question.trim(),
      scope: JSON.parse(ids),
      sources,
      metrics,
      ...reply,
    };
    // Recheck ownership and existence atomically after a potentially slow generation.
    const saved = await stmt(
      "INSERT INTO turns(id,owner,chat,created,question,answer,sources,scope,mode,metrics) SELECT ?,?,?,?,?,?,?,?,?,? " +
        "WHERE (SELECT COUNT(*) FROM documents WHERE owner=? AND id IN (SELECT value FROM json_each(?)))=? " +
        "AND (SELECT COUNT(*) FROM turns WHERE owner=? AND chat=?) BETWEEN ? AND 99 " +
        "AND (SELECT COUNT(*) FROM turns WHERE owner=?)<2000 RETURNING id",
      turn.id,
      owner,
      current,
      turn.created,
      turn.question,
      turn.answer,
      JSON.stringify(sources),
      ids,
      turn.mode,
      JSON.stringify(metrics),
      owner,
      ids,
      results.length,
      owner,
      current,
      chat ? 1 : 0,
      owner,
    ).first();
    requireThat(
      saved,
      409,
      "The workspace changed or chat storage is full. Refresh or start a new chat.",
    );
    return turn;
  };
  if (!req.headers.get("accept")?.includes("application/x-ndjson"))
    return json(await finish(), 201);
  let closed = false;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event) => {
        if (!closed)
          controller.enqueue(utf8.encode(JSON.stringify(event) + "\n"));
      };
      try {
        const turn = await finish(send);
        send({ type: "done", turn });
      } catch (e) {
        send({
          type: "error",
          error:
            e instanceof Problem
              ? e.message
              : "Answer could not be saved. Please retry.",
        });
      } finally {
        if (!closed) controller.close();
      }
    },
    cancel() {
      closed = true;
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "private, no-store, no-transform",
      "x-content-type-options": "nosniff",
      "x-accel-buffering": "no",
    },
  });
}

// Repair the old heading-only display on read without changing stored turns.
// Only read documents already cited by this owner. Never expand the chat scope.
async function presentHistory(rows, stmt, owner) {
  const turns = rows.map((t) => ({
    ...t,
    metrics: t.metrics ? JSON.parse(t.metrics) : null,
    scope: JSON.parse(t.scope),
    sources: JSON.parse(t.sources),
  }));
  const broken = turns.filter(
    (t) =>
      ["excerpts", "fallback"].includes(t.mode) &&
      t.sources.length === 1 &&
      headingOnly(t.sources[0].quote, t.question),
  );
  if (!broken.length) return turns;
  const ids = [...new Set(broken.map((t) => t.sources[0].doc))];
  const { results } = await stmt(
    "SELECT id,name,passages FROM documents WHERE owner=? AND id IN (SELECT value FROM json_each(?))",
    owner,
    JSON.stringify(ids),
  ).all();
  const docs = new Map(
    results.map((d) => [d.id, { ...d, passages: JSON.parse(d.passages) }]),
  );
  const cache = new Map();
  for (const turn of broken) {
    const doc = docs.get(turn.sources[0].doc);
    if (!doc || !turn.scope.includes(doc.id)) continue;
    const key = doc.id + turn.question;
    if (!cache.has(key))
      cache.set(key, sectionSources([doc], turn.question, 5));
    const sources = cache.get(key);
    if (sources?.length)
      Object.assign(turn, {
        sources,
        answer: sectionAnswer(sources),
        mode: "section",
      });
  }
  return turns;
}

export async function api(req, env, owner) {
  try {
    const { pathname } = new URL(req.url);
    const method = req.method;
    if (pathname === "/api/health" && method === "GET") {
      await env.DB.prepare("SELECT 1 FROM documents LIMIT 1").first();
      return json({ ok: true });
    }
    requireThat(owner, 401, "Sign in to access your documents.");
    requireThat(
      !["cross-site", "same-site"].includes(req.headers.get("sec-fetch-site")),
      403,
      "Open the workspace directly.",
    );
    if (method !== "GET")
      requireThat(
        req.headers.get("x-folio") === "1",
        403,
        "Missing request header.",
      );
    const stmt = (sql, ...args) => env.DB.prepare(sql).bind(...args);
    if (pathname === "/api/workspace" && method === "GET") {
      const documents = await stmt(
        "SELECT " +
          metadata +
          " FROM documents WHERE owner=? ORDER BY created DESC",
        owner,
      ).all();
      const chats = await stmt(
        "SELECT chat,question,updated FROM (SELECT chat,question,MAX(created) OVER (PARTITION BY chat) updated,ROW_NUMBER() OVER (PARTITION BY chat ORDER BY created,id) rn FROM turns WHERE owner=?) WHERE rn=1 ORDER BY updated DESC",
        owner,
      ).all();
      return json({
        documents: documents.results,
        chats: chats.results,
        generation: Boolean(provider(env)),
        provider: provider(env)?.name,
      });
    }
    if (pathname === "/api/documents" && method === "POST")
      return await addDocument(req, stmt, owner);
    if (pathname === "/api/chat" && method === "POST")
      return await ask(req, stmt, owner, env);
    if (method === "PATCH" && /^\/api\/turns\/[a-f0-9-]{36}$/.test(pathname)) {
      const id = pathname.split("/").pop();
      const { answer } = await parse(req, 25000);
      const turn = await stmt(
        "SELECT sources FROM turns WHERE owner=? AND id=? AND mode=?",
        owner,
        id,
        "excerpts",
      ).first();
      requireThat(turn, 404, "Turn not available.");
      requireThat(
        validGeneration(answer, JSON.parse(turn.sources)),
        422,
        "Missing or invalid citations.",
      );
      await stmt(
        "UPDATE turns SET answer=?,mode=? WHERE owner=? AND id=?",
        answer,
        "local",
        owner,
        id,
      ).run();
      return json({ updated: true });
    }
    const match = pathname.match(/^\/api\/(documents|chats)\/([a-f0-9-]{36})$/);
    requireThat(match, 404, "Unknown endpoint.");
    const [, kind, id] = match;
    if (kind === "documents" && method === "GET") {
      const doc = await stmt(
        "SELECT " +
          metadata +
          ",passages FROM documents WHERE owner=? AND id=?",
        owner,
        id,
      ).first();
      requireThat(doc, 404, "Document not found.");
      doc.passages = JSON.parse(doc.passages).map(({ text, loc, n }) => ({
        text,
        loc,
        n,
      }));
      return json(doc);
    }
    if (kind === "documents" && method === "DELETE") {
      await env.DB.batch([
        stmt(
          "DELETE FROM turns WHERE owner=? AND chat IN (SELECT t.chat FROM turns t, json_each(t.sources) s WHERE t.owner=? AND json_extract(s.value,'$.doc')=?)",
          owner,
          owner,
          id,
        ),
        stmt("DELETE FROM documents WHERE owner=? AND id=?", owner, id),
      ]);
      return json({ removed: true });
    }
    if (kind === "chats" && method === "GET") {
      const { results } = await stmt(
        "SELECT id,chat,created,question,answer,sources,scope,mode,metrics FROM turns WHERE owner=? AND chat=? ORDER BY created,id",
        owner,
        id,
      ).all();
      requireThat(results.length, 404, "Chat not found.");
      return json({ turns: await presentHistory(results, stmt, owner) });
    }
    if (kind === "chats" && method === "DELETE") {
      await stmt("DELETE FROM turns WHERE owner=? AND chat=?", owner, id).run();
      return json({ removed: true });
    }
    throw new Problem(405, "Unsupported method.");
  } catch (error) {
    if (error instanceof Problem)
      return json({ error: error.message }, error.status);
    console.error("Workspace operation failed", error?.name);
    return json({ error: "Workspace unavailable. Please try again." }, 500);
  }
}
