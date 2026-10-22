import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, connectBlocks, docIds, getBlock, noteFragmentName, readBlocks, readEdges, SPEC_FRAGMENT } from "@yard/shared/canvas";
import type { Container } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";
import type { TestRunner } from "./testing/harness.ts";

/**
 * A spec block in the workspace and the project made from it ("Write spec"): the block's text becomes the project's
 * spec.md, the blocks it is connected to and the pins are its context, the block mirrors the project from then on,
 * and deleting the project gives the block its draft back. Also `yard-canvas spec`, as the runner applies it.
 */
let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };

const DRAFT = "# Add bulk select\n\nPeople select a batch of assets, then delete them.\n\n![sketch](uploads/sketch.png)\n\n- [ ] Shift-click selects a range\n";
const rooms = () => stack.api.deps.rooms;
const wsDoc = () => docIds.workspace(wsId);
const container = (id: string) => alex.json<Container>(`/v1/containers/${id}`);
const home = () => runner.test.runner.account(wsId).home;

/** A spec block with `DRAFT`, connected to a note; another note an old canvas pin still flags, and a third that is neither. */
async function seed(): Promise<{ spec: string; linked: string; pinned: string; loose: string }> {
	return rooms().edit(wsDoc(), runner.runnerId, (doc) => {
		const note = (title: string, extra: Record<string, unknown> = {}) => {
			const block = addBlock(doc, { type: "note", x: 0, y: 0, title, ...extra });
			applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), `# ${title}\n`, "test");
			return block.id;
		};
		const linked = note("Folder sharing requests");
		const pinned = note("Tokens only", { pinned: true });
		const loose = note("Unrelated");
		const spec = addBlock(doc, { type: "spec", x: 400, y: 0, title: "Add bulk select" });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(spec.id)), DRAFT, "test");
		connectBlocks(doc, spec.id, linked);
		return { spec: spec.id, linked, pinned, loose };
	});
}

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
}, 90_000);

afterAll(async () => {
	await stack?.stop();
});

describe("spec blocks", () => {
	test("a spec block's text is saved to its file like a note's, and nothing is made on the server before Write spec", async () => {
		const ids = await seed();
		await until(() => existsSync(join(home(), `canvas/${ids.spec}.md`)), 10_000, "the spec's file");
		expect(readFileSync(join(home(), `canvas/${ids.spec}.md`), "utf8")).toContain("- [ ] Shift-click selects a range");
		expect((await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsId}/containers`)).containers).toEqual([]);
		await rooms().edit(wsDoc(), runner.runnerId, (doc) => void readBlocks(doc).forEach((b) => void doc.getMap("blocks").delete(b.id)));
	}, 60_000);

	test("Write spec makes a project from the block: its text is spec.md, the blocks it is connected to are the context, and the block mirrors it", async () => {
		const ids = await seed();
		mkdirSync(join(home(), "uploads"), { recursive: true });
		writeFileSync(join(home(), "uploads/sketch.png"), "png");
		const made = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { specBlockId: ids.spec, blockIds: [] } });
		expect(made).toMatchObject({ title: "Add bulk select", specBlockId: ids.spec, sourceSheetId: null, flow: "spec" });
		// The connected block is its context; the spec block itself, the old pin and the loose note are not.
		expect(made.links).toEqual([ids.linked]);

		// The block names its project at once.
		const block = await rooms().read(wsDoc(), runner.runnerId, (doc) => getBlock(doc, ids.spec));
		expect(block).toMatchObject({ type: "spec", containerId: made.id, slug: made.slug });

		// The agent completed the draft (it did not replace it) and waits for review.
		await until(async () => (await container(made.id)).status === "draft", 60_000, "the spec to be ready for review");
		const spec = await rooms().read(docIds.container(wsId, made.slug), runner.runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
		expect(spec).toContain("People select a batch of assets, then delete them.");
		expect(spec).toContain("Shift-click selects a range");
		expect(spec).toContain("## Plan");
		// The picture the spec shows went into the project with it.
		expect(existsSync(join(home(), made.slug, "uploads/sketch.png"))).toBe(true);

		// A second project from the same block is refused.
		const again = await alex.request(`/v1/workspaces/${wsId}/containers`, { method: "POST", json: { specBlockId: ids.spec } });
		expect([again.status, ((await again.json()) as { code: string }).code]).toEqual([409, "spec_has_project"]);

		// Discarding the project gives the block its draft back, with what the spec says now.
		await rooms().edit(docIds.container(wsId, made.slug), runner.runnerId, (doc) => applyMarkdownToFragment(doc.getXmlFragment(SPEC_FRAGMENT), `${spec.trimEnd()}\n\n- [ ] Undo after a delete\n`, "test"));
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
		const back = await rooms().read(wsDoc(), runner.runnerId, (doc) => ({ block: getBlock(doc, ids.spec), text: fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(ids.spec))), edges: readEdges(doc) }));
		expect(back.block?.type).toBe("spec");
		expect((back.block as { containerId?: string }).containerId).toBeUndefined();
		expect((back.block as { slug?: string }).slug).toBeUndefined();
		expect(back.text).toContain("Undo after a delete");
		expect(back.edges.some((e) => e.from === ids.spec && e.to === ids.linked)).toBe(true);

		// And the block can make a project again. "Start work" on it goes straight to work, from the spec as it is.
		const second = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { specBlockId: ids.spec, flow: "direct" } });
		expect(second).toMatchObject({ specBlockId: ids.spec, flow: "direct" });
		await until(async () => ["ready", "done"].includes((await container(second.id)).status), 60_000, "the second project to be at work");
		const worked = await rooms().read(docIds.container(wsId, second.slug), runner.runnerId, (doc) => fragmentToMarkdown(doc.getXmlFragment(SPEC_FRAGMENT)));
		expect(worked).toContain("Shift-click selects a range");
		expect(worked).toContain("Undo after a delete");
		await until(async () => (await container(second.id)).agentState !== "running", 60_000, "the agent to finish");
		await alex.json(`/v1/containers/${second.id}?force=true`, { method: "DELETE" });
	}, 180_000);

	test("a block that is not a spec, or is gone, is refused", async () => {
		const note = await rooms().edit(wsDoc(), runner.runnerId, (doc) => addBlock(doc, { type: "note", x: 0, y: 900, title: "Just a note" }).id);
		for (const specBlockId of [note, "blk_missing"]) {
			const res = await alex.request(`/v1/workspaces/${wsId}/containers`, { method: "POST", json: { specBlockId } });
			expect([res.status, ((await res.json()) as { code: string }).code]).toEqual([404, "spec_block_not_found"]);
		}
	}, 30_000);

	test("yard-canvas spec puts a spec block in the workspace, connected to the blocks it names", async () => {
		const dir = home();
		const about = await rooms().edit(wsDoc(), runner.runnerId, (doc) => addBlock(doc, { type: "note", x: 0, y: 1400, title: "Support thread" }).id);
		mkdirSync(join(dir, "canvas"), { recursive: true });
		writeFileSync(join(dir, "canvas/export-spec.md"), "# Export as CSV\n\nPeople export the selection.\n\n- [ ] A CSV downloads\n");
		const requests = join(dir, ".yard/run/canvas");
		mkdirSync(requests, { recursive: true });
		writeFileSync(join(requests, "spec1.json"), JSON.stringify({ op: "spec", source: "canvas/export-spec.md", links: [about] }));
		await until(() => existsSync(join(requests, "spec1.result.json")), 20_000, "the runner's answer");
		const result = JSON.parse(readFileSync(join(requests, "spec1.result.json"), "utf8")) as { ok: boolean; blockId: string; connected: number };
		expect(result).toMatchObject({ ok: true, connected: 1 });
		// The runner answers once its own copy of the document has the block; the API's copy follows over the link.
		await until(() => rooms().read(wsDoc(), runner.runnerId, (doc) => getBlock(doc, result.blockId)?.type === "spec" && readEdges(doc).some((e) => e.from === result.blockId)), 20_000, "the block and its line to reach the API's copy of the board");
		const seen = await rooms().read(wsDoc(), runner.runnerId, (doc) => ({ block: getBlock(doc, result.blockId), text: fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(result.blockId))), edges: readEdges(doc), files: readBlocks(doc).filter((b) => (b as { file?: string }).file === "canvas/export-spec.md").length }));
		expect(seen.block).toMatchObject({ type: "spec", title: "Export as CSV", file: "canvas/export-spec.md" });
		expect(seen.text).toContain("- [ ] A CSV downloads");
		expect(seen.edges.some((e) => e.from === result.blockId && e.to === about)).toBe(true);
		// One block shows the file: the note the runner may have made of it first became the spec.
		expect(seen.files).toBe(1);
	}, 60_000);
});
