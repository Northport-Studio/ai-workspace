// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ObjectSearchHit } from "@yard/shared/contract";
import { ObjectCache } from "#lib/shell/chip/resolve.svelte.ts";
import { DocReferences, EMBED_SCOPE, hitOption, kindsFor, objectShown, PEOPLE_SCOPE } from "./doc-references.svelte.ts";

const hit = (over: Partial<ObjectSearchHit> = {}): ObjectSearchHit => ({ id: "obj_item1", kind: "item", refId: "itm_1", projectId: "prj_1", title: "Fix the shed door", path: null, key: "SHED-41", projectKey: "SHED", updatedAt: "2026-12-31T10:00:00.000Z", ...over }) as ObjectSearchHit;

describe("what each picker searches", () => {
	test("@ searches people, agents and things; the embed picker things; the mention picker people", () => {
		expect(kindsFor("any")).toContain("person");
		expect(kindsFor("any")).toContain("prototype");
		expect(kindsFor(EMBED_SCOPE)).toEqual(expect.arrayContaining(["item", "prototype", "file", "run"]));
		expect(kindsFor(EMBED_SCOPE)).not.toContain("person");
		expect(kindsFor(PEOPLE_SCOPE)).toEqual(["person", "agent"]);
		expect(kindsFor("block")).toBe(null);
	});
});

describe("a hit as an option", () => {
	test("is an object reference to its id, titled and grouped by its kind", () => {
		expect(hitOption(hit())).toEqual({ id: "obj_item1", kind: "issue", title: "Fix the shed door", meta: "SHED-41 · SHED", group: "Item", ref: { kind: "object", target: "obj_item1", title: "Fix the shed door" } });
		expect(hitOption(hit({ id: "obj_p", kind: "agent", title: "Reviewer", key: null, projectKey: null })).group).toBe("People and agents");
		expect(hitOption(hit({ kind: "file", key: null, path: "docs/plan.pdf", projectKey: null })).meta).toBe("docs/plan.pdf");
	});
});

describe("what an object reference shows", () => {
	const ref = { kind: "object" as const, target: "obj_item1", title: "Old title" };
	const now = Date.parse("2026-12-31T12:00:00.000Z");

	test("the object as it is now: its new title, kind, key and when it changed", () => {
		expect(objectShown(ref, { state: "ok", object: hit() }, now)).toEqual({ kind: "issue", title: "Fix the shed door", label: "Item", meta: "SHED-41 · SHED · updated 2h ago", text: "Work in SHED. Open it for its status, people and runs." });
		expect(objectShown(ref, { state: "archived", object: hit() }, now).status).toBe("Archived");
	});

	test("its own label while it is looked up, and missing once it is gone", () => {
		expect(objectShown(ref, { state: "loading", object: null })).toEqual({ kind: "doc", title: "Old title", label: "Object" });
		expect(objectShown(ref, { state: "missing", object: null }).missing).toBe(true);
		expect(objectShown(ref, { state: "no-access", object: null }).meta).toBe("You cannot open this");
	});
});

describe("the host", () => {
	test("searches once per scope and words, primes the cache, and opens the object's page", async () => {
		const asked: string[] = [];
		const opened: string[] = [];
		const cache = new ObjectCache({ transport: async () => [], schedule: () => {} });
		const refs = new DocReferences({
			org: () => "acme",
			cache,
			open: (href) => opened.push(href),
			wait: 0,
			search: async (_org, q, kinds) => {
				asked.push(`${q}|${kinds.join(",")}`);
				return [hit()];
			},
		});
		expect(refs.search("block", "x")).toBe(null);
		expect(refs.search(EMBED_SCOPE, "shed")).toEqual([]);
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(refs.search(EMBED_SCOPE, "shed")?.map((option) => option.id)).toEqual(["obj_item1"]);
		refs.search(EMBED_SCOPE, "shed");
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(asked).toEqual(["shed|item,prototype,file,run,doc,canvas,automation"]);
		expect(refs.show({ kind: "object", target: "obj_item1", title: "" }).title).toBe("Fix the shed door");
		refs.open({ kind: "object", target: "obj_item1", title: "" });
		expect(opened).toEqual(["/acme/SHED/items/SHED-41"]);
		expect(await refs.pick(hitOption(hit()))).toEqual({ kind: "object", target: "obj_item1", title: "Fix the shed door" });
	});
});
