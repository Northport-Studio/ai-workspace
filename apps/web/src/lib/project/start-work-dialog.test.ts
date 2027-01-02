// @ts-expect-error The web app's TypeScript program does not load bun's types; bun runs this file.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { ItemSummary, StartWork, WorkResult } from "@yard/shared/contract";
import type { ComposerMessage } from "#lib/composer/types.ts";
import { StartWorkDialog, type StartWorkDialogDeps } from "./start-work-dialog.svelte.ts";

function fakes(outcome: WorkResult["outcome"] | "fail" = "planning") {
	const calls: unknown[][] = [];
	const toasts: string[] = [];
	const deps: StartWorkDialogDeps = {
		create: async (project, body) => (calls.push(["create", project, body]), { id: "itm_1", key: "NORTH-7", title: body.title } as unknown as ItemSummary),
		repos: async (id, repoIds) => calls.push(["repos", id, repoIds]),
		brief: async (id, containerId, message: ComposerMessage) => calls.push(["brief", id, containerId, message]),
		start: {
			accounts: async () => [],
			start: async (id: string, body: StartWork) => {
				calls.push(["start", id, body.planFirst]);
				if (outcome === "fail") throw new Error("No agent account");
				return { itemId: id, outcome, containerId: outcome === "queued" ? null : "ctr_1", queueEntry: null };
			},
		},
		toast: (text) => toasts.push(text),
	};
	return { deps, calls, toasts };
}

describe("the Start work dialog", () => {
	test("compose fills the composer with the words and chips, and Plan first", () => {
		const f = fakes();
		const dialog = new StartWorkDialog(f.deps, () => "ws_1");
		dialog.compose({ text: "Bulk delete", links: [{ type: "canvas", ref: "block:n1", title: "Notes" }], repoIds: ["rpo_1", "rpo_1"], planFirst: false });
		expect(dialog.open).toBe(true);
		expect(dialog.composer.value).toBe("Bulk delete");
		expect(dialog.composer.attachments).toMatchObject([{ kind: "link", type: "canvas", ref: "block:n1", title: "Notes" }]);
		expect(dialog.repoIds).toEqual(["rpo_1"]);
		expect(dialog.planFirst).toBe(false);
		expect(dialog.heading).toBe("Start work");
	});

	test("send makes the item, gives it the repositories, starts it with Plan first and briefs its box", async () => {
		const f = fakes("planning");
		const dialog = new StartWorkDialog(f.deps, () => "ws_1");
		dialog.compose({ text: "Bulk delete\nUsers pick many rows.", links: [{ type: "canvas", ref: "block:n1", title: "Notes" }], repoIds: ["rpo_1"], planFirst: true });
		expect(await dialog.send()).toBe(true);
		expect(f.calls).toEqual([
			["create", "ws_1", { title: "Bulk delete", body: "Users pick many rows." }],
			["repos", "itm_1", ["rpo_1"]],
			["start", "itm_1", true],
			["brief", "itm_1", "ctr_1", { text: "Users pick many rows.", files: [], links: [{ type: "canvas", ref: "block:n1", title: "Notes", href: null }] }],
		]);
		expect(f.toasts).toEqual(["The agent is planning NORTH-7"]);
		expect(dialog.open).toBe(false);
		expect(dialog.last?.result?.containerId).toBe("ctr_1");
	});

	test("idle (only the branch) makes the item and starts nothing", async () => {
		const f = fakes();
		const dialog = new StartWorkDialog(f.deps, () => "ws_1");
		dialog.compose({ text: "feature", repoIds: ["rpo_1"], planFirst: true, idle: true });
		expect(dialog.heading).toBe("New item");
		expect(await dialog.send()).toBe(true);
		expect(f.calls.map((c) => c[0])).toEqual(["create", "repos"]);
		expect(f.toasts).toEqual(["NORTH-7 is made"]);
	});

	test("Make item from a pull request: the words under the title are its description, and it links to the PR", async () => {
		const f = fakes();
		const dialog = new StartWorkDialog(f.deps, () => "ws_1");
		const from = { key: "repo:rpo_1@rpo_1:pr:12", title: "site #12" };
		dialog.compose({ text: "Fix the login redirect\n\nFrom PR #12.", links: [{ type: "branch", ref: from.key, title: from.title }], repoIds: ["rpo_1"], planFirst: false, idle: true, heading: "Make item", from });
		expect(dialog.heading).toBe("Make item");
		expect(await dialog.send()).toBe(true);
		expect(f.calls).toEqual([
			["create", "ws_1", { title: "Fix the login redirect", body: "From PR #12.", from }],
			["repos", "itm_1", ["rpo_1"]],
			// The chip still goes in its conversation; the words do not, they are the description.
			["brief", "itm_1", null, { text: "", files: [], links: [{ type: "branch", ref: from.key, title: "site #12", href: null }] }],
		]);
		// The next request without `from` makes plain items again.
		dialog.compose({ text: "Plain", planFirst: true, idle: true });
		expect(dialog.from).toBe(null);
	});

	test("with no words there is no title, and the dialog stays open with the error", async () => {
		const f = fakes();
		const dialog = new StartWorkDialog(f.deps, () => "ws_1");
		dialog.compose({ text: "", links: [{ type: "canvas", ref: "block:n1", title: "Notes" }], planFirst: true });
		expect(await dialog.send()).toBe(false);
		expect(dialog.open).toBe(true);
		expect(dialog.error).toContain("first line");
		expect(f.calls).toEqual([]);
	});

	test("a start that fails says the item was made, and keeps the dialog open", async () => {
		const f = fakes("fail");
		const dialog = new StartWorkDialog(f.deps, () => "ws_1");
		dialog.compose({ text: "Bulk delete", planFirst: false });
		expect(await dialog.send()).toBe(false);
		expect(dialog.error).toContain("NORTH-7 was made");
		expect(dialog.open).toBe(true);
	});
});
