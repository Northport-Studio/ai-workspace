/**
 * Writes the runner sizing table into the docs from `packages/shared/src/sizing.ts`, the one place its figures live,
 * between the markers `[//]: # "sizing:start"` and `[//]: # "sizing:end"` (Markdown that renders nothing).
 * `bun run scripts/sizing-docs.ts` rewrites them; `bun run check:docs` fails while a page is stale.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASE, MINIMUM, PER_AGENT, RECOMMENDED, SIZES, SIZING_NOTE } from "../packages/shared/src/sizing.ts";

const root = join(import.meta.dir, "..");
export const SIZING_PAGES = ["docs/public/install/runner.md", "docs/runner.md"];
const START = '[//]: # "sizing:start"';
const END = '[//]: # "sizing:end"';

/** The generated Markdown: the minimum and recommended size in a sentence, then the table. */
export function sizingMarkdown(): string {
	const rows = SIZES.map((s) => `| ${s.label} | ${s.agentsAtOnce} | ${s.cpus} | ${s.memoryGb} GB | ${s.diskGb} GB | ${s.servers.hetzner} | ${s.servers.digitalocean} | ${s.servers.vultr} |`);
	return [
		`**CPU and memory:** at least ${MINIMUM.cpus} CPUs and ${MINIMUM.memoryGb} GB of memory, for one agent at a time; ${RECOMMENDED.cpus} CPUs and ${RECOMMENDED.memoryGb} GB recommended. Yard itself, an idle workspace and monitors take about ${BASE.cpus} CPU and ${BASE.memoryGb} GB; each agent working at the same time needs about ${PER_AGENT.cpus} CPU and ${PER_AGENT.memoryGb} GB more, and the sizes below leave room for its builds and tests.`,
		"",
		"| Size | Agents at once | CPUs | Memory | Disk | Hetzner | DigitalOcean | Vultr |",
		"| --- | --- | --- | --- | --- | --- | --- | --- |",
		...rows,
		"",
		`${SIZING_NOTE} Disk: about ${BASE.diskGb} GB for the workspace image plus your repositories. The example servers are named by size only; take the nearest your provider has.`,
	].join("\n");
}

/** The page with its block brought up to date, or null when it has no markers. */
function updated(source: string): string | null {
	const a = source.indexOf(START);
	const b = source.indexOf(END);
	if (a < 0 || b < a) return null;
	return `${source.slice(0, a + START.length)}\n\n${sizingMarkdown()}\n\n${source.slice(b)}`;
}

/** Pages whose table differs from sizing.ts (or that lost their markers). */
export function staleSizingDocs(): string[] {
	return SIZING_PAGES.filter((page) => {
		const source = readFileSync(join(root, page), "utf8");
		const next = updated(source);
		return next === null || next !== source;
	});
}

if (import.meta.main) {
	for (const page of SIZING_PAGES) {
		const file = join(root, page);
		const next = updated(readFileSync(file, "utf8"));
		if (next === null) throw new Error(`${page} has no ${START} … ${END} markers`);
		writeFileSync(file, next);
	}
	console.log(`sizing tables written to ${SIZING_PAGES.join(", ")}`);
}
