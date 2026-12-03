#!/usr/bin/env node
// Fact-check logs stay countable. A log is any docs/research/**/fact-check*.md. In each log:
//   - every table row under a header that has a "Verdict" column starts with a unique id (`T31-1`),
//   - every such row carries a verdict mark: ✅, ✏️, ⚠️ or n/a,
//   - no merge marker is left,
//   - exactly one `**Totals:**` line exists, and it equals what the rows add up to.
// Rows inside code fences and tables with no Verdict header are not rows of the log.
// `--write` rewrites the Totals line from the rows, and collapses a second Totals line, which is
// what a merge of two branches that both added rows leaves behind. Never take "theirs" or "ours"
// on a log: keep both sides' rows, delete the markers, then run this with `--write`.
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RESEARCH = join(ROOT, "docs", "research");
const args = process.argv.slice(2);
const unknown = args.filter((arg) => arg !== "--write");
if (unknown.length) { console.error(`fact-log: unknown option ${unknown.join(" ")}; the only option is --write`); process.exit(2); }
const WRITE = args.includes("--write");

const ID = /^[A-Za-z0-9]+-\d+$/;
const MARKER = /^(<{7}|>{7})(\s|$)/;
const TOTALS_LINE = /^[ \t]*(?:[-*+>][ \t]+)?\*\*Totals:\*\*[^\r\n]*$/;
const TOTALS_LEAD = /^[ \t]*(?:[-*+>][ \t]+)?/;
const totalsText = (n, c) => `**Totals:** ${n} rows: ${c[0]} ✅ confirmed, ${c[1]} ✏️ corrected, ${c[2]} ⚠️ unverified, ${c[3]} not factual claims.`;
const MARKS = [["✅", "✅"], ["✏", "✏️"], ["⚠", "⚠️"], ["n/a", "n/a"]]; // [prefix without U+FE0F, key]

const logs = [];
const problems = [];
const walk = (dir) => {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    let info;
    try { info = lstatSync(path); } catch (error) { problems.push(`fact-log: ${relative(ROOT, path)}: cannot read it (${error.code})`); continue; }
    if (info.isDirectory()) walk(path);
    else if (/^fact-check.*\.md$/i.test(name)) logs.push(path);
  }
};
walk(RESEARCH);

// Split on pipes that are not escaped, so a claim may hold `a \| b`.
const cells = (line) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim());
const markOf = (verdict) => {
  const plain = verdict.replace(/️/g, "").toLowerCase();
  const found = MARKS.find(([prefix]) => plain.startsWith(prefix));
  return found && !/^[a-z0-9]/.test(plain.slice(found[0].length)) ? found[1] : undefined;
};

const allIds = new Map(); // lower-cased id -> file that first used it
for (const path of logs) {
  const rel = relative(ROOT, path);
  const bad = (message) => problems.push(`fact-log: ${rel}: ${message}`);
  let text;
  try { text = readFileSync(path, "utf8"); } catch (error) { bad(`cannot read it (${error.code})`); continue; }

  const counts = { "✅": 0, "✏️": 0, "⚠️": 0, "n/a": 0 };
  let rows = 0;
  let fenced = false;
  let header; // { length, verdict } of the table that the current line is in; undefined outside a Verdict table
  let warned = false; // one complaint for each table with ids and no Verdict column
  const totalsAt = [];
  const lines = text.split("\n");
  lines.forEach((raw, at) => {
    const line = raw.replace(/\r$/, "");
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return; }
    if (fenced) return;
    if (MARKER.test(line)) bad(`a merge marker is left on line ${at + 1}`);
    if (TOTALS_LINE.test(line)) totalsAt.push(at);
    if (!/^\s*\|/.test(line)) { header = undefined; warned = false; return; }
    const row = cells(line);
    // A header is the row just above a delimiter row such as |---|---|; a claim that starts with "verdict" is not one.
    const underlined = cells(lines[at + 1] ?? "").length > 0 && cells(lines[at + 1] ?? "").every((cell) => /^:?-{2,}:?$/.test(cell));
    if (underlined) {
      const verdict = row.findIndex((cell) => /^\W*verdict\b/i.test(cell));
      header = verdict >= 0 ? { length: row.length, verdict } : undefined;
      warned = false;
      return;
    }
    if (row.every((cell) => /^:?-{2,}:?$/.test(cell))) return;
    if (header === undefined) {
      // Rows with ids under a header that has no Verdict column would otherwise go uncounted.
      if (ID.test(row[0] ?? "") && !warned) { bad(`line ${at + 1}: rows with ids sit in a table with no Verdict column; head the verdict column "Verdict"`); warned = true; }
      return;
    }
    if (!ID.test(row[0] ?? "")) { bad(`line ${at + 1}: "${(row[0] ?? "").slice(0, 20)}" is not a row id like T31-1`); return; }
    rows += 1;
    const key = row[0].toLowerCase();
    if (allIds.has(key)) bad(`row id ${row[0]} is already used${allIds.get(key) === rel ? " in this file" : ` in ${allIds.get(key)}`}`);
    else allIds.set(key, rel);
    // A row with extra pipes after the header's width counts from its end; a short row counts from its start.
    const at2 = row.length <= header.length ? header.verdict : row.length - (header.length - header.verdict);
    const mark = markOf(row[at2] ?? "");
    if (mark === undefined) bad(`row ${row[0]} has no verdict mark (✅, ✏️, ⚠️ or n/a; copy one from the template): "${(row[at2] ?? "").slice(0, 20)}"`);
    else counts[mark] += 1;
  });

  const wanted = totalsText(rows, [counts["✅"], counts["✏️"], counts["⚠️"], counts["n/a"]]);
  // The one Totals line must read exactly as the rows give it; the wording lives in totalsText only.
  const stale = totalsAt.length === 1 && lines[totalsAt[0]].replace(/\r$/, "").replace(TOTALS_LEAD, "") !== wanted;
  if (WRITE && totalsAt.length >= 1 && (stale || totalsAt.length > 1)) {
    const lead = (line) => TOTALS_LEAD.exec(line)[0];
    const kept = lines.flatMap((raw, at) => {
      if (!totalsAt.includes(at)) return [raw];
      if (at !== totalsAt[0]) return [];
      return [`${lead(raw)}${wanted}${raw.endsWith("\r") ? "\r" : ""}`];
    });
    writeFileSync(path, kept.join("\n"));
    console.log(`fact-log: fixed the Totals line in ${rel}`);
  } else if (totalsAt.length === 0) {
    bad(`no Totals line; add this under the title: - ${wanted}`);
  } else if (totalsAt.length > 1) {
    bad(`${totalsAt.length} Totals lines; keep one, or run with --write`);
  } else if (stale) {
    bad(`the Totals line does not match the rows; it should read: ${wanted}`);
  }
}

if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log(`fact-logs: ok (${logs.length} log${logs.length === 1 ? "" : "s"})`);
