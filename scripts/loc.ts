// Lines of code per app and package, split by kind, against a stored baseline.
//
//   bun run loc                    table, with the difference against scripts/loc-baseline.json
//   bun run loc --json             the same numbers as JSON on stdout
//   bun run loc --write-baseline   store today's numbers as the baseline
//
// Counts the files git tracks (plus untracked, not ignored ones). Kinds:
// generated (committed generated code), e2e (browser journeys), test (unit and
// API tests, fixtures, test helpers), demo (design-system catalog data) and
// source (everything else that is code).

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const KINDS = ["source", "test", "e2e", "generated", "demo"] as const;
export type Kind = (typeof KINDS)[number];
export type Counts = Record<string, Record<Kind, number>>;

const ROOT = join(import.meta.dir, "..");
const BASELINE = join(ROOT, "scripts/loc-baseline.json");
const CODE = /\.(ts|tsx|js|mjs|cjs|svelte|css|rs|sh|py|sql)$/;

/** Which app or package a path belongs to: `apps/api`, `packages/shared`, `scripts`, `e2e`, … */
export function groupOf(path: string): string {
  const [top, second] = path.split("/");
  if ((top === "apps" || top === "packages") && second) return `${top}/${second}`;
  return top ?? path;
}

/** The kind of a file, or null when it is not counted at all. */
export function kindOf(path: string): Kind | null {
  if (/(^|\/)generated\//.test(path) || /\/drizzle\/meta\//.test(path)) {
    return /\.(ts|json)$/.test(path) ? "generated" : null;
  }
  if (!CODE.test(path)) return null;
  if (path.startsWith("e2e/")) return "e2e";
  if (/\.test\.ts$/.test(path) || /(^|\/)(testing|__fixtures__)\//.test(path)) return "test";
  if (/^apps\/web\/src\/lib\/(catalog|prototypes)\//.test(path)) return "demo";
  return "source";
}

function lines(path: string): number {
  const text = readFileSync(join(ROOT, path), "utf8");
  if (!text) return 0;
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

export function count(paths: string[], read = lines): Counts {
  const out: Counts = {};
  for (const path of paths) {
    const kind = kindOf(path);
    if (!kind) continue;
    const group = (out[groupOf(path)] ??= { source: 0, test: 0, e2e: 0, generated: 0, demo: 0 });
    group[kind] += read(path);
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

export function totals(counts: Counts): Record<Kind, number> {
  const t = { source: 0, test: 0, e2e: 0, generated: 0, demo: 0 };
  for (const group of Object.values(counts)) for (const k of KINDS) t[k] += group[k];
  return t;
}

function trackedFiles(): string[] {
  const out = Bun.spawnSync(["git", "ls-files", "-co", "--exclude-standard", "-z"], { cwd: ROOT });
  return out.stdout.toString().split("\0").filter(Boolean);
}

function fmt(n: number): string {
  return n.toLocaleString("en-US");
}

function delta(now: number, before: number | undefined): string {
  if (before === undefined) return "";
  const d = now - before;
  if (d === 0) return "";
  return d > 0 ? ` (+${fmt(d)})` : ` (${fmt(d)})`;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  // Tracked files deleted in the working tree are not counted.
  const counts = count(trackedFiles().filter((p) => existsSync(join(ROOT, p))));
  if (args.includes("--write-baseline")) {
    writeFileSync(BASELINE, `${JSON.stringify(counts, null, 2)}\n`);
    console.log(`wrote ${BASELINE}`);
    process.exit(0);
  }
  if (args.includes("--json")) {
    console.log(JSON.stringify({ groups: counts, totals: totals(counts) }, null, 2));
    process.exit(0);
  }
  let baseline: Counts = {};
  try {
    baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
  } catch {
    console.log("no baseline yet: bun run loc --write-baseline");
  }
  const rows = [["", ...KINDS, "total"]];
  const groups = [...new Set([...Object.keys(counts), ...Object.keys(baseline)])].sort();
  const zero = { source: 0, test: 0, e2e: 0, generated: 0, demo: 0 };
  for (const g of groups) {
    const now = counts[g] ?? zero;
    const was = baseline[g];
    const sum = (c: Record<Kind, number>) => KINDS.reduce((s, k) => s + c[k], 0);
    rows.push([
      g,
      ...KINDS.map((k) => (now[k] || was?.[k] ? fmt(now[k]) + delta(now[k], was?.[k]) : "")),
      fmt(sum(now)) + delta(sum(now), was ? sum(was) : undefined),
    ]);
  }
  const t = totals(counts);
  const tb = totals(baseline);
  const all = (c: Record<Kind, number>) => KINDS.reduce((s, k) => s + c[k], 0);
  rows.push([
    "total",
    ...KINDS.map((k) => fmt(t[k]) + delta(t[k], tb[k])),
    fmt(all(t)) + delta(all(t), all(tb)),
  ]);
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  for (const r of rows) console.log(r.map((c, i) => (i === 0 ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join("  "));
}
