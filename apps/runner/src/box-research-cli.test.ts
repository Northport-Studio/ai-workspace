import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { BoxCliOp } from "@yard/shared/protocol";
import { tempDir } from "@yard/shared/testing";

/**
 * `yard research …` in a box (`docker/box/yard.ts`) against a stand-in relay: each command's arguments become the
 * `research.*` request the API reads (and that `BoxCliOp` accepts); what Yard answers is printed.
 */
const YARD = join(import.meta.dir, "../../../docker/box/yard.ts");

const RESEARCH = { id: "res_1", title: "Cascaded shadow maps", layer: "topic", category: "Rendering/Shadows", version: 2, stale: false, via: "own", summary: null, madeIn: null };
const answerFor = (op: string): unknown => {
	if (op === "research.search" || op === "research.list") return { research: [RESEARCH], counts: { total: 1 } };
	if (op === "research.show") return { research: RESEARCH, pinnedVersion: null, newerVersion: false, markdown: "# Cascaded shadow maps", sources: [{ n: 1, title: "GPU Gems 3" }], examples: [], related: [] };
	if (op === "research.cite") return { useId: "rus_1", research: "res_1", objectId: null };
	if (op === "research.share") return { research: "res_1", scope: "projects", projects: 1 };
	if (op === "research.example.add") return { example: { id: "rex_1", kind: "web", status: "ready", title: "CSM demo", path: ".yard/research/examples/csm.yexample" } };
	return { research: RESEARCH };
};

/** Runs `yard <args>` in a box whose home is a temp dir; returns the requests it sent and what it printed. */
async function yard(args: string[], setup?: (work: string) => void, stdin?: string): Promise<{ code: number; stdout: string; stderr: string; asked: Record<string, unknown>[] }> {
	const dir = tempDir("yard-research-");
	const work = join(dir, "workspace");
	mkdirSync(work, { recursive: true });
	setup?.(work);
	const env = { ...process.env, HOME: dir, USERPROFILE: dir, YARD_BOX_SESSION: "e30.c2ln", YARD_RUN_DIR: dir, YARD_CLI_DIR: join(dir, "cli") };
	const proc = Bun.spawn(["bun", YARD, ...args], { env, cwd: work, stdin: stdin === undefined ? "ignore" : new Blob([stdin]), stdout: "pipe", stderr: "pipe" });
	const asked: Record<string, unknown>[] = [];
	const relay = (async () => {
		while (proc.exitCode === null) {
			const names = existsSync(env.YARD_CLI_DIR) ? readdirSync(env.YARD_CLI_DIR) : [];
			for (const name of names) {
				if (!/^\d+-[0-9a-f]+\.json$/.test(name)) continue;
				const file = join(env.YARD_CLI_DIR, name);
				const body = JSON.parse(readFileSync(file, "utf8")) as { request: Record<string, unknown> & { op: string } };
				rmSync(file);
				asked.push(body.request);
				writeFileSync(file.replace(/\.json$/, ".result.json"), JSON.stringify({ ok: true, data: answerFor(body.request.op) }));
			}
			await Bun.sleep(20);
		}
	})();
	const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	await relay;
	return { code, stdout, stderr, asked };
}

/** The one request a command sent, checked against the protocol the API parses it with. */
async function oneRequest(args: string[], setup?: (work: string) => void, stdin?: string) {
	const out = await yard(args, setup, stdin);
	expect(out.stderr).toBe("");
	expect(out.code).toBe(0);
	expect(out.asked).toHaveLength(1);
	expect(() => BoxCliOp.parse(out.asked[0])).not.toThrow();
	return { request: out.asked[0]!, stdout: out.stdout };
}

describe("yard research", () => {
	test("search and list", async () => {
		const found = await oneRequest(["research", "search", "shadow", "maps", "--layer", "topic", "--category", "Rendering"]);
		expect(found.request).toEqual({ op: "research.search", query: "shadow maps", layer: "topic", category: "Rendering" });
		expect(found.stdout).toContain("res_1");
		expect((await oneRequest(["research", "list", "--scope", "shared"])).request).toEqual({ op: "research.list", scope: "shared" });
		expect((await oneRequest(["research"])).request).toEqual({ op: "research.list" });
	}, 30_000);

	test("show and cite", async () => {
		const shown = await oneRequest(["research", "show", "res_1", "--depth", "overview"]);
		expect(shown.request).toEqual({ op: "research.show", ref: "res_1", depth: "overview" });
		expect(shown.stdout).toContain("[1] GPU Gems 3");
		expect((await oneRequest(["research", "cite", "res_1", "--item", "SHOP-12"])).request).toEqual({ op: "research.cite", ref: "res_1", item: "SHOP-12" });
		expect((await oneRequest(["research", "cite", "res_1", "--file", "src/shadows.ts"])).request).toEqual({ op: "research.cite", ref: "res_1", file: "src/shadows.ts" });
	}, 30_000);

	test("new and update read the Markdown from a file or stdin; --source splits off its link", async () => {
		const made = await oneRequest(
			["research", "new", "Cascaded shadow maps", "--layer", "topic", "--category", "Rendering/Shadows", "--file", "notes.md", "--source", "GPU Gems 3 https://developer.nvidia.com/gpugems", "--source", "Our notes", "--tag", "csm", "--scope", "org", "--refresh-days", "90"],
			(work) => writeFileSync(join(work, "notes.md"), "Shadow maps [1]."),
		);
		expect(made.request).toEqual({
			op: "research.new",
			title: "Cascaded shadow maps",
			layer: "topic",
			category: "Rendering/Shadows",
			markdown: "Shadow maps [1].",
			sources: [{ title: "GPU Gems 3", url: "https://developer.nvidia.com/gpugems" }, { title: "Our notes" }],
			tags: ["csm"],
			scope: "org",
			refreshDays: 90,
		});
		const updated = await oneRequest(["research", "update", "res_1", "--file", "-", "--summary", "Revised"], undefined, "Revised text.");
		expect(updated.request).toEqual({ op: "research.update", ref: "res_1", markdown: "Revised text.", summary: "Revised" });
		expect(updated.stdout).toContain("res_1 is now v2");
	}, 30_000);

	test("new needs a title and the text only", async () => {
		const made = await oneRequest(["research", "new", "Tides", "--file", "-", "--source", "Tides | Laplace, 1775 | The equations https://example.com/laplace"], undefined, "Tides [1].");
		expect(made.request).toEqual({ op: "research.new", title: "Tides", markdown: "Tides [1].", sources: [{ title: "Tides | Laplace, 1775 | The equations", url: "https://example.com/laplace" }] });
		// Where Yard filed it is said, so the agent can put it elsewhere.
		expect(made.stdout).toContain("under Rendering/Shadows");
		expect((await oneRequest(["research", "update", "res_1", "--file", "-", "--category", "Oceans"], undefined, "x")).request).toEqual({ op: "research.update", ref: "res_1", markdown: "x", category: "Oceans" });
	}, 30_000);

	test("share uses --to for projects", async () => {
		expect((await oneRequest(["research", "share", "res_1", "--scope", "projects", "--to", "api", "--to", "docs", "--pinned"])).request).toEqual({ op: "research.share", ref: "res_1", scope: "projects", projects: ["api", "docs"], pinned: true });
	}, 30_000);

	test("example add sends the folder relative to the home and the example.json fields", async () => {
		const params = { cascades: { value: 4, min: 1, max: 8 } };
		const added = await oneRequest(["research", "example", "add", "res_1", "--kind", "web", "--title", "CSM demo", "--dir", "demos/csm"], (work) => {
			mkdirSync(join(work, "demos", "csm"), { recursive: true });
			writeFileSync(join(work, "demos", "csm", "example.json"), JSON.stringify({ entry: "index.html", params, citations: [1], ignored: true }));
		});
		expect(added.request).toEqual({ op: "research.example.add", ref: "res_1", kind: "web", title: "CSM demo", dir: "demos/csm", entry: "index.html", params, citations: [1] });
		// A folder outside the home is refused before Yard is asked.
		const outside = await yard(["research", "example", "add", "res_1", "--kind", "web", "--title", "X", "--dir", "/etc"]);
		expect(outside.code).not.toBe(0);
		expect(outside.asked).toEqual([]);
	}, 30_000);
});
