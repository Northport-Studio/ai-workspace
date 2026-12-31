// @ts-expect-error The web app's TypeScript program does not load bun's types; bun runs this file.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { Block } from "@yard/shared/canvas";
import { repoSourceRequest, selectionRequest, specBlockRequest } from "./start-requests.ts";

const block = (fields: Record<string, unknown>) => ({ x: 0, y: 0, w: 200, h: 100, title: "", ...fields }) as unknown as Block;
const titleOf = (b: Block) => (b as { title?: string }).title ?? "";

const note = block({ id: "n1", type: "note", title: "Bulk actions" });
const repo = block({ id: "r1", type: "repo", repoId: "rpo_1", slug: "atlas", title: "acme/atlas" });
const chatlog = block({ id: "c1", type: "chatlog", title: "Log" });

describe("what the canvas asks the Start work dialog for", () => {
	test("Create spec on a selection: the blocks as chips, their repositories, Plan first on", () => {
		const req = selectionRequest([note, repo, chatlog, note], titleOf);
		expect(req.text).toBe("");
		expect(req.links).toEqual([
			{ type: "canvas", ref: "block:n1", title: "Bulk actions" },
			{ type: "canvas", ref: "block:r1", title: "acme/atlas" },
		]);
		expect(req.repoIds).toEqual(["rpo_1"]);
		expect(req.planFirst).toBe(true);
	});

	test("Work (direct) has Plan first off", () => {
		expect(selectionRequest([note], titleOf, "direct").planFirst).toBe(false);
	});

	test("Write spec on a spec block: its title is the words, it and what it is about are chips", () => {
		const spec = block({ id: "s1", type: "note", title: "Spec: bulk delete" });
		const req = specBlockRequest(spec, [note], titleOf, "spec");
		expect(req.text).toBe("Spec: bulk delete");
		expect(req.links?.map((l) => l.ref)).toEqual(["block:s1", "block:n1"]);
		expect(req.planFirst).toBe(true);
		expect(specBlockRequest(block({ id: "s2", type: "note" }), [], titleOf, "direct")).toMatchObject({ text: "Untitled spec", planFirst: false });
	});

	test("New project from a pull request: its title and the instructions, the block and the repository at the PR", () => {
		const req = repoSourceRequest(repo, { repoId: "rpo_1", repo: "acme/atlas", branch: "fix-users", pull: { number: 42, title: "Fix users", base: "main" } }, "work", titleOf);
		expect(req.text?.split("\n")[0]).toBe("Fix users");
		expect(req.text).toContain("#42");
		expect(req.links?.[0]).toEqual({ type: "canvas", ref: "block:r1", title: "acme/atlas" });
		expect(req.links?.[1]).toMatchObject({ type: "branch", title: "atlas #42" });
		expect(req.links?.[1]?.ref.startsWith("repo:")).toBe(true);
		expect(req.repoIds).toEqual(["rpo_1"]);
		expect(req.idle).toBeUndefined();
	});

	test("Only create the branch makes the item and starts no agent", () => {
		const req = repoSourceRequest(repo, { repoId: "rpo_1", repo: "acme/atlas", branch: "feature" }, "branch", titleOf);
		expect(req.idle).toBe(true);
		expect(req.text).toBe("feature");
		expect(req.links?.[1]).toMatchObject({ title: "atlas @ feature" });
	});
});
