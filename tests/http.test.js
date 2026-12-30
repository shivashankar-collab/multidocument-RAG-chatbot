import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test(
  "standalone server requires credentials when configured and serves a complete chat",
  { timeout: 20000 },
  async (t) => {
    const data = await mkdtemp(join(tmpdir(), "folio-http-"));
    const password = crypto.randomUUID();
    const child = spawn(process.execPath, ["server/local.js"], {
      env: {
        ...process.env,
        PORT: "0",
        HOST: "127.0.0.1",
        DATA_DIR: data,
        FOLIO_PASSWORD: password,
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const ended = once(child, "exit");
        child.kill();
        await ended;
      }
      await rm(data, { recursive: true, force: true });
    });
    const [line] = await once(child.stdout, "data");
    const base = String(line).trim().split(" ").at(-1);
    const call = (path, data) =>
      fetch(base + path, {
        headers: {
          Authorization:
            "Basic " + Buffer.from("folio:" + password).toString("base64"),
          "X-Folio": "1",
          "Content-Type": "application/json",
        },
        method: data ? "POST" : "GET",
        body: data ? JSON.stringify(data) : undefined,
      });
    assert.equal((await fetch(base + "/api/workspace")).status, 401);
    assert.equal((await fetch(base + "/api/health")).status, 200);
    assert.match(await (await call("/")).text(), /Chat with your/);
    assert.equal((await call("/vendor/pdf.worker.min.mjs")).status, 200);
    assert.equal((await call("/server/local.js")).status, 404);
    const response = await call("/api/documents", {
      name: "brief.txt",
      sections: [
        { loc: "Text", text: "The application deadline is October 17." },
      ],
    });
    assert.equal(response.status, 201);
    const { document } = await response.json();
    const answer = await (
      await call("/api/chat", {
        question: "What is the application deadline?",
        scope: [document.id],
      })
    ).json();
    assert.match(answer.answer, /October 17/);
    assert.equal(answer.sources[0].doc, document.id);
    const stream = await fetch(base + "/api/chat", {
      method: "POST",
      headers: {
        Authorization:
          "Basic " + Buffer.from("folio:" + password).toString("base64"),
        "Content-Type": "application/json",
        "X-Folio": "1",
        Accept: "application/x-ndjson",
      },
      body: JSON.stringify({
        question: "What is the application deadline?",
        scope: [document.id],
      }),
    });
    assert.equal(stream.status, 200);
    const events = (await stream.text())
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    assert.equal(events[0].type, "meta");
    assert.ok(events.length > 3);
    assert.equal(events.at(-1).turn.answer, answer.answer);
    const html = await (await call("/")).text();
    const scripts = Array.from(
      html.matchAll(/src="(\/_next\/[^"]+\.js)"/g),
      (m) => m[1],
    );
    assert.ok(scripts.length > 0);
    for (const path of scripts) assert.equal((await call(path)).status, 200);
  },
);
