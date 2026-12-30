// scripts/vet.mjs: a listed repository that is gone must not turn every scheduled run red (OY-14).
import { test } from "node:test";
import assert from "node:assert/strict";
import { projects } from "../scripts/vet.mjs";

const runWith = async status => {
  const real = globalThis.fetch, log = console.log, err = console.error, out = [];
  console.log = console.error = s => out.push(String(s));
  globalThis.fetch = async u => String(u).endsWith("/api/vet/queue")
    ? Response.json({ projects: [{ slug: "gone", repo: "https://github.com/some-one/gone" }, { slug: "same", repo: "https://github.com/some-one/same", commit: "abc1234", scanned_at: Date.now() }] })
    : String(u).includes("/gone/") ? new Response("", { status }) : Response.json({ sha: "abc1234" });
  try { return { failed: await projects(), out: out.join("\n") }; }
  finally { globalThis.fetch = real; console.log = log; console.error = err; }
};

test("a repository that is gone or private is a warning, not a failed check", async () => {
  const r = await runWith(404);
  assert.equal(r.failed, 0);
  assert.equal(r.out, "::warning::gone: https://github.com/some-one/gone is gone or private, skipped");
});

test("any other answer from GitHub still counts as failed", async () => {
  for (const s of [401, 403, 500]) assert.equal((await runWith(s)).failed, 1, String(s));
});
