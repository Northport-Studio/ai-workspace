// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { NavDoc } from "@yard/shared/ui";
import { mentionKey, refOfRow, resourceMentions, type ResourceMention, type ResourceSource } from "./mentionables.ts";

/* What `@` offers from Resources: the place's own first, then Recent, then the folders; each thing once. */

const row = (id: string, title: string, extra: Partial<NavDoc> = {}): NavDoc => ({ id, title, href: `/${id}`, icon: "file-text", ...extra });

const docs = [row("d1", "Roadmap"), row("d2", "Old notes", { archived: true }), row("d3", "Pricing")];
const prototypes = [row("p1", "Bulk bar", { kind: "prototype", icon: "monitor", sheetId: "s9" })];
const canvases = [row("c1", "Canvas", { kind: "canvas", icon: "grid" })];
const repos = [row("r1", "ai-workspace", { kind: "repo", icon: "repo", ref: { kind: "repo", id: "r1", repoId: "r1", label: "ai-workspace" } })];
const research = [row("x1", "Competitors", { kind: "research", icon: "search" })];

const source = (over: Partial<ResourceSource> = {}): ResourceSource => ({
	kinds: { docs, prototypes, canvases, repos, research },
	folders: ["docs", "prototypes", "canvases", "repos", "research"],
	...over,
});

const ids = (list: ResourceMention[]) => list.map((entry) => entry.id);

describe("resourceMentions", () => {
	test("every folder is listed in the sidebar's order, with its folder's name and icon, archived rows left out", () => {
		const list = resourceMentions(source());
		expect(ids(list)).toEqual(["doc:d1", "doc:d3", "prototype:p1", "canvas:c1", "repo:r1", "research:x1"]);
		expect(list.map((entry) => entry.group)).toEqual(["Docs", "Docs", "Prototypes", "Sheets", "Repos", "Research"]);
		expect(list[2]!.icon).toBe("monitor");
		expect(list[2]!.ref).toEqual({ kind: "prototype", id: "p1", label: "Bulk bar", sheetId: "s9" });
	});

	test("the folders follow the person's order, and a hidden folder is not offered", () => {
		expect(ids(resourceMentions(source({ folders: ["repos", "docs"] })))).toEqual(["repo:r1", "doc:d1", "doc:d3"]);
	});

	test("the place's own come first, then Recent, then the rest; nothing twice", () => {
		const block: ResourceMention = { id: "x", label: "Spec card", group: "On this canvas", ref: { kind: "block", id: "b1", label: "Spec card" } };
		const own: ResourceMention = { id: "x", label: "Pricing", group: "Docs", ref: { kind: "doc", id: "d3", label: "Pricing" } };
		const list = resourceMentions(source({ recent: [research[0]!, docs[1]!, docs[0]!] }), { first: [block, own] });
		expect(ids(list)).toEqual(["block:b1", "doc:d3", "research:x1", "doc:d1", "prototype:p1", "canvas:c1", "repo:r1"]);
	});

	test("what `skip` names is never offered: a doc's chat does not offer its doc", () => {
		expect(ids(resourceMentions(source(), { skip: ["doc:d1"] }))).not.toContain("doc:d1");
	});

	test("with no sidebar, only the place's own are offered", () => {
		const own: ResourceMention = { id: "x", label: "Pricing", ref: { kind: "doc", id: "d3", label: "Pricing" } };
		expect(ids(resourceMentions(null, { first: [own] }))).toEqual(["doc:d3"]);
	});

	test("a mention carries the ref a drag of the row carries", () => {
		for (const item of [...docs, ...prototypes, ...repos]) {
			if (item.archived) continue;
			const found = resourceMentions(source()).find((entry) => entry.id === mentionKey(refOfRow(item)));
			expect(found?.ref).toEqual({ ...refOfRow(item), label: item.title });
		}
	});
});
