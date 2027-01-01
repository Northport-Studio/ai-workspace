// @ts-expect-error The web app's TypeScript program does not load bun's types; bun runs this file.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { AgentAccount, ItemSummary, StartWork, WorkResult } from "@yard/shared/contract";
import type { FrameStart } from "@yard/shared/view";
import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
import { FrameTicket, reposOfStart, startFrameDraft, ticketNames, workRefOfKey, type FrameStartDeps } from "./frame-ticket.svelte.ts";

function startFakes(found: string | null = null, containerId: string | null = "ctr_9") {
	const calls: unknown[][] = [];
	const deps: FrameStartDeps = {
		find: async (org, ref, project) => (calls.push(["find", org, ref, project]), found),
		create: async (project, body) => (calls.push(["create", project, body]), { id: "itm_new", key: "NORTH-3" } as unknown as ItemSummary),
		repos: async (id, repoIds) => calls.push(["repos", id, repoIds]),
		accounts: async () => [{ id: "acc_codex", provider: "codex", status: "active" } as unknown as AgentAccount],
		start: async (id, body: StartWork) => (calls.push(["start", id, body]), { itemId: id, outcome: containerId ? "planning" : "queued", containerId, queueEntry: null } as WorkResult),
		brief: async (id, run, message) => calls.push(["brief", id, run, message]),
		run: async (id) => (calls.push(["run", id]), { id, slug: "bulk-delete" }),
		toast: (text) => calls.push(["toast", text]),
	};
	return { deps, calls };
}

const draft = (fields: Partial<FrameStart>): FrameStart => ({ text: "", refs: [], agent: null, flow: null, task: null, ...fields });

describe("starting work from a ticket frame", () => {
	test("a draft becomes an item of the project, started with Plan first and briefed; the run comes back", async () => {
		const f = startFakes();
		const run = await startFrameDraft(
			draft({ text: "Bulk delete\nUsers pick many rows.", refs: ["feedback:fb_1", "file:uploads/a.png", "repo:rpo_1"], agent: { provider: "codex", model: null, runnerId: "rnr_1" } }),
			{ org: "acme", project: "ws_1" },
			f.deps,
		);
		expect(run).toEqual({ id: "ctr_9", slug: "bulk-delete" });
		expect(f.calls).toEqual([
			["create", "ws_1", { title: "Bulk delete" }],
			["repos", "itm_new", ["rpo_1"]],
			["start", "itm_new", { agentAccountId: "acc_codex", planFirst: true, mode: "work", runOn: "rnr_1" }],
			[
				"brief",
				"itm_new",
				"ctr_9",
				{
					text: "Users pick many rows.",
					files: ["uploads/a.png"],
					links: [
						{ type: "feedback", ref: "feedback:fb_1", title: "fb_1", href: null },
						{ type: "repo", ref: "repo:rpo_1", title: "rpo_1", href: null },
					],
				},
			],
			["run", "ctr_9"],
		]);
	});

	test("a draft naming a task starts that task's item, direct, with all its words as the brief", async () => {
		const f = startFakes("itm_old");
		await startFrameDraft(draft({ text: "Do it now", task: "tsk_1", flow: "direct" }), { org: "acme", project: "ws_1" }, f.deps);
		expect(f.calls[0]).toEqual(["find", "acme", "tsk_1", "ws_1"]);
		expect(f.calls.some((c) => c[0] === "create")).toBe(false);
		expect(f.calls[1]).toEqual(["start", "itm_old", { agentAccountId: null, planFirst: false, mode: "work", runOn: null }]);
		expect(f.calls[2]).toEqual(["brief", "itm_old", "ctr_9", { text: "Do it now", files: [], links: [] }]);
	});

	test("queued work has no run yet: null, and a toast says so", async () => {
		const f = startFakes(null, null);
		expect(await startFrameDraft(draft({ text: "Later" }), { org: "acme", project: "ws_1" }, f.deps)).toBeNull();
		expect(f.calls.at(-1)?.[0]).toBe("toast");
	});

	test("a draft with no words and no task is refused", async () => {
		const f = startFakes();
		await expect(startFrameDraft(draft({ text: "  " }), { org: "acme", project: "ws_1" }, f.deps)).rejects.toThrow("first line");
		expect(f.calls).toEqual([]);
	});

	test("the ticket starts in its workspace's project with the injected calls", async () => {
		const f = startFakes();
		const ticket = new FrameTicket("ws_1", () => ({ orgSlug: "acme" }) as unknown as ProjectContext, f.deps);
		expect(await ticket.start(draft({ text: "Bulk delete" }))).toEqual({ id: "ctr_9", slug: "bulk-delete" });
		expect(f.calls[0]).toEqual(["create", "ws_1", { title: "Bulk delete" }]);
		await expect(new FrameTicket("ws_1", () => null, f.deps).start(draft({ text: "x" }))).rejects.toThrow("inside a workspace");
	});
});

describe("Start work's chips (yard.start)", () => {
	test("are named from the ticket as the app reads it: its title, its doc, what is attached and its repositories", () => {
		const names = ticketNames("tsk_1", {
			Title: { data: { text: "Rename assets in bulk" } },
			Doc: { data: { id: "doc_9" } },
			Attached: { data: { items: [{ ref: "feedback:fbe_1", label: "Renaming one by one is slow" }, { ref: "url:https://example.com/a", label: "example.com/a" }] } },
			Repos: { data: { items: [{ id: "rep_1", name: "web" }] } },
		});
		expect(workRefOfKey("task:tsk_1", names.get("task:tsk_1"))).toEqual({ kind: "entity", id: "task:tsk_1", label: "Rename assets in bulk" });
		expect(workRefOfKey("doc:doc_9", names.get("doc:doc_9"))?.label).toBe("Description");
		expect(workRefOfKey("feedback:fbe_1", names.get("feedback:fbe_1"))?.label).toBe("Renaming one by one is slow");
		expect(names.get("url:https://example.com/a")).toBe("example.com/a");
		expect(names.get("repo:rep_1")).toBe("web");
	});

	test("a key the ticket does not name keeps its id, or a file its name", () => {
		expect(workRefOfKey("feedback:fbe_2")?.label).toBe("fbe_2");
		expect(workRefOfKey("file:uploads/ab12cd34-tags.csv")?.label).toBe("ab12cd34-tags.csv");
		expect(ticketNames("tsk_1", {}).size).toBe(0);
	});
});

describe("A ticket's repositories at Start work", () => {
	const repos = [
		{ id: "rep_1", slug: "web", fullName: "acme/web" },
		{ id: "rep_2", slug: "api", fullName: "acme/api" },
		{ id: "rep_3", slug: "docs", fullName: "acme/docs" },
		{ id: "rep_4", slug: "web-legacy", fullName: "acme/web-legacy" },
	];

	test("one picked on the ticket is a repository chip, a file of one stays a thing read", () => {
		expect(workRefOfKey("repo:rep_1", "web")).toEqual({ kind: "repo", id: "rep_1", repoId: "rep_1", label: "web" });
		expect(workRefOfKey("repo:rep_1@src/a.ts")?.kind).toBe("entity");
	});

	test("none picked: the ones its words or its files name are chips, the others offered", () => {
		const found = reposOfStart("Rename assets in bulk\n\nThe web upload page and acme/api's rename route.", ["task:tsk_1", "repo:rep_3@README.md"], repos);
		expect(found.named.map((r) => r.id)).toEqual(["rep_1", "rep_2", "rep_3"]);
		expect(found.named[0]).toEqual({ kind: "repo", id: "rep_1", repoId: "rep_1", label: "web" });
		expect(found.others.map((r) => r.id)).toEqual(["rep_4"]);
	});

	test("a name is a whole word: 'web' is not 'web-legacy' nor 'webhooks'; nothing named offers them all", () => {
		expect(reposOfStart("Fix the webhooks", [], repos).named).toEqual([]);
		expect(reposOfStart("Port web-legacy", [], repos).named.map((r) => r.id)).toEqual(["rep_4"]);
		expect(reposOfStart("Something", [], repos).others).toHaveLength(4);
	});
});
