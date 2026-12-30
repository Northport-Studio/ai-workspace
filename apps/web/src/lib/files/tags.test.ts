import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { StoredEntity } from "@yard/shared/contract";
import type { EverythingEntities } from "#lib/everything/everything-rows.svelte.ts";
import type * as TagsModule from "./tags.svelte.ts";
import { kindPasses } from "./filters.ts";

/* Tags of Everything: a `tag` entity whose `Members` holds refs of any kind. */

const calls: { method: string; path: string; body: unknown }[] = [];
const ok = (data: unknown) => Promise.resolve({ data, response: { ok: true, status: 200 } });
const POST = (path: string, init: { body: unknown }) => (calls.push({ method: "POST", path, body: init.body }), ok({ id: "tag:ent_new" }));
const PATCH = (path: string, init: { body: unknown }) => (calls.push({ method: "PATCH", path, body: init.body }), ok({ version: 3 }));
mock.module("#lib/api.ts", () => ({ api: { POST, PATCH }, ApiRequestError, settle, unwrap }));

let tags: typeof TagsModule;
beforeAll(async () => {
	tags = await import("./tags.svelte.ts");
});
beforeEach(() => void (calls.length = 0));

const entity = (id: string, kind: string, title: string, refs?: { kind: string; id: string }[], version = 2): StoredEntity =>
	({ id, kind, createdAt: "", components: { Title: { data: { text: title }, version: 1, updatedAt: "" }, ...(refs ? { Members: { data: { refs }, version, updatedAt: "" } } : {}) } }) as unknown as StoredEntity;

const launch = entity("tag:ent_1", "tag", "launch", [{ kind: "doc", id: "doc:abc" }]);
const store = (list: StoredEntity[]) => {
	let loads = 0;
	const entities = { entities: list, workspaceId: () => "ws_1", load: async () => void loads++ } as unknown as EverythingEntities;
	return { entities, loads: () => loads };
};

describe("tags", () => {
	test("are the tag entities, by name, with what each marks", () => {
		const list = tags.tagsOf([entity("folder:ent_f", "folder", "Launch", []), entity("tag:ent_2", "tag", "q4", []), launch]);
		expect(list.map((t) => t.title)).toEqual(["launch", "q4"]);
		expect(list[0]).toEqual({ id: "tag:ent_1", title: "launch", refs: [{ kind: "doc", id: "doc:abc" }], version: 2 });
		expect(tags.markedBy(list[0]!).has("doc:abc")).toBe(true);
	});

	test("adding refs keeps what is there and adds nothing twice", () => {
		const have = [{ kind: "doc", id: "doc:abc" }];
		expect(tags.withRefs(have, [{ kind: "doc", id: "doc:abc" }, { kind: "file", id: "a.md" }, { kind: "file", id: "a.md" }])).toEqual([...have, { kind: "file", id: "a.md" }]);
	});

	test("a tag chip passes any kind; the list narrows it to what the tag marks", () => {
		expect(kindPasses({ kind: "doc" }, "tag:tag:ent_1")).toBe(true);
		expect(kindPasses({ kind: "upload" }, "tag:tag:ent_1")).toBe(true);
	});

	test("marking with an existing tag writes its Members at the version read", async () => {
		const { entities, loads } = store([launch]);
		expect(await new tags.EverythingTags(entities).tag({ id: "tag:ent_1" }, [{ kind: "file", id: "a.md" }])).toBe(true);
		expect(calls).toEqual([{ method: "PATCH", path: "/v1/workspaces/{ws}/entities/{entity}/components/{type}", body: { data: { refs: [{ kind: "doc", id: "doc:abc" }, { kind: "file", id: "a.md" }] }, version: 2 } }]);
		expect(loads()).toBe(1);
	});

	test("a new name makes a tag; a name already there is that tag", async () => {
		const { entities } = store([launch]);
		const model = new tags.EverythingTags(entities);
		await model.tag({ title: " Q4 " }, [{ kind: "file", id: "a.md" }]);
		expect(calls[0]).toEqual({ method: "POST", path: "/v1/workspaces/{ws}/entities", body: { kind: "tag", components: { Title: { text: "Q4" }, Members: { refs: [{ kind: "file", id: "a.md" }] } } } });
		calls.length = 0;
		await model.tag({ title: "Launch" }, [{ kind: "file", id: "a.md" }]);
		expect(calls[0]?.method).toBe("PATCH");
		expect(await model.tag({ title: "  " }, [])).toBe(false);
	});
});
