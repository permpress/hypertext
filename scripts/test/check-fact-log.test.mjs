// Run: node --test scripts/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../check-fact-log.mjs", import.meta.url));
const totals = (n, a, b, c, d) => `- **Totals:** ${n} rows: ${a} ✅ confirmed, ${b} ✏️ corrected, ${c} ⚠️ unverified, ${d} not factual claims.`;
const table = (...rows) => ["| # | Claim | Verdict | Source |", "|---|---|---|---|", ...rows].join("\n");

// The script finds docs/research relative to itself, so copy it into a throwaway tree.
function run(log, ...args) {
  const root = mkdtempSync(join(tmpdir(), "factlog-"));
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "docs", "research"), { recursive: true });
  copyFileSync(SCRIPT, join(root, "scripts", "check-fact-log.mjs"));
  const file = join(root, "docs", "research", "fact-check-x.md");
  writeFileSync(file, log);
  const r = spawnSync("node", [join(root, "scripts", "check-fact-log.mjs"), ...args], { encoding: "utf8" });
  return { ...r, text: readFileSync(file, "utf8") };
}

test("a correct log passes", () => {
  const r = run(`# t\n\n${totals(2, 1, 0, 1, 0)}\n\n${table("| T1-1 | a | ✅ | s |", "| T1-2 | b | ⚠️ | s |")}\n`);
  assert.equal(r.status, 0, r.stderr);
});
test("a repeated id fails", () => {
  const r = run(`# t\n\n${totals(2, 2, 0, 0, 0)}\n\n${table("| T1-1 | a | ✅ | s |", "| T1-1 | b | ✅ | s |")}\n`);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /already used/);
});
test("a row with no verdict mark fails", () => {
  const r = run(`# t\n\n${totals(1, 0, 0, 0, 0)}\n\n${table("| T1-1 | a | yes | s |")}\n`);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no verdict mark/);
});
test("a wrong Totals line fails, and --write fixes it", () => {
  const log = `# t\n\n${totals(9, 9, 0, 0, 0)}\n\n${table("| T1-1 | a | ✏️ | s |")}\n`;
  assert.equal(run(log).status, 1);
  const fixed = run(log, "--write");
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.ok(fixed.text.includes(totals(1, 0, 1, 0, 0)));
});
test("a leftover merge marker fails", () => {
  const r = run(`# t\n\n${totals(1, 1, 0, 0, 0)}\n\n<<<<<<< HEAD\n${table("| T1-1 | a | ✅ | s |")}\n`);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /merge marker/);
});
test("two Totals lines fail, and --write keeps one", () => {
  const log = `# t\n\n${totals(1, 1, 0, 0, 0)}\n${totals(1, 1, 0, 0, 0)}\n\n${table("| T1-1 | a | ✅ | s |")}\n`;
  assert.equal(run(log).status, 1);
  const fixed = run(log, "--write");
  assert.equal(fixed.text.split("**Totals:**").length - 1, 1);
});
