import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export function database(path = ":memory:") {
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;",
  );
  if (db.prepare("PRAGMA user_version").get().user_version === 0) {
    db.exec(
      "BEGIN IMMEDIATE;\n" +
        readFileSync(new URL("./schema.sql", import.meta.url), "utf8") +
        "\nPRAGMA user_version=1; COMMIT;",
    );
  }
  if (db.prepare("PRAGMA user_version").get().user_version === 1) {
    db.exec(
      "BEGIN IMMEDIATE;\n" +
        readFileSync(new URL("./002.sql", import.meta.url), "utf8") +
        "\nPRAGMA user_version=2; COMMIT;",
    );
  }
  function prepare(sql, args = []) {
    const s = db.prepare(sql);
    return {
      bind: (...values) => prepare(sql, values),
      run: () => s.run(...args),
      first: () => s.get(...args) ?? null,
      all: () => ({ results: s.all(...args) }),
    };
  }
  return {
    prepare,
    batch(statements) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map((s) => s.run());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => db.close(),
  };
}
