// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ObjectResolved, ObjectSearchHit } from "@yard/shared/contract";
import { hueOf, objectAddressOf, objectHref } from "./objects.ts";
import { chipModel, hoverEntity, previewModel, refPreviewModel } from "./preview.ts";
import { BacklinkList } from "./backlinks.svelte.ts";
import { ObjectCache, RETRY_MS } from "./resolve.svelte.ts";

const hit = (id: string, extra: Partial<ObjectSearchHit> = {}): ObjectSearchHit => ({ id, kind: "item", refId: `itm_${id}`, projectId: "prj_1", projectKey: "SHED", title: `Title ${id}`, path: null, key: "SHED-41", updatedAt: "2026-12-30T10:00:00Z", ...extra });

function manual() {
	const calls: { org: string; ids: string[] }[] = [];
	let tick: (() => void) | null = null;
	let fail = false;
	const cache = new ObjectCache({
		transport: async (org, ids) => {
			calls.push({ org, ids });
			if (fail) throw new Error("offline");
			return ids.filter((id) => !id.endsWith("gone")).map((id): ObjectResolved => ({ id, state: id.endsWith("lock") ? "no-access" : "ok", object: id.endsWith("lock") ? null : hit(id) }));
		},
		schedule: (fn) => (tick = fn),
		now: () => now,
	});
	let now = 0;
	return {
		cache,
		calls,
		run: async () => {
			const fn = tick;
			tick = null;
			fn?.();
			await cache.flush();
		},
		failNext: (v: boolean) => (fail = v),
		advance: (ms: number) => (now += ms),
	};
}

describe("object resolve cache", () => {
	test("ids asked for in one tick go in one call, each once", async () => {
		const m = manual();
		expect(m.cache.get("acme", "obj_a").state).toBe("loading");
		m.cache.get("acme", "obj_b");
		m.cache.get("acme", "obj_a");
		m.cache.get("acme", "obj_gone");
		m.cache.get("acme", "obj_lock");
		await m.run();
		expect(m.calls).toEqual([{ org: "acme", ids: ["obj_a", "obj_b", "obj_gone", "obj_lock"] }]);
		expect(m.cache.get("acme", "obj_a").state).toBe("ok");
		expect(m.cache.get("acme", "obj_a").object?.title).toBe("Title obj_a");
		// Not in the answer: gone.
		expect(m.cache.get("acme", "obj_gone").state).toBe("missing");
		expect(m.cache.get("acme", "obj_lock").state).toBe("no-access");
		await m.run();
		expect(m.calls).toHaveLength(1);
	});

	test("at most 100 ids a call; one call per org", async () => {
		const m = manual();
		for (let i = 0; i < 250; i++) m.cache.get("acme", `obj_${i}`);
		m.cache.get("other", "obj_1");
		await m.run();
		expect(m.calls.map((c) => [c.org, c.ids.length])).toEqual([["acme", 100], ["acme", 100], ["acme", 50], ["other", 1]]);
		expect(new Set(m.calls.flatMap((c) => c.ids)).size).toBe(250);
	});

	test("a failed lookup is not asked again at once, but after a while", async () => {
		const m = manual();
		m.failNext(true);
		m.cache.get("acme", "obj_a");
		await m.run();
		m.failNext(false);
		m.cache.get("acme", "obj_a");
		await m.run();
		expect(m.calls).toHaveLength(1);
		m.advance(RETRY_MS + 1);
		m.cache.get("acme", "obj_a");
		await m.run();
		expect(m.calls).toHaveLength(2);
		expect(m.cache.get("acme", "obj_a").state).toBe("ok");
	});

	test("primed objects cost no call; invalidate asks again", async () => {
		const m = manual();
		m.cache.prime("acme", [hit("obj_p")]);
		expect(m.cache.get("acme", "obj_p").state).toBe("ok");
		await m.run();
		expect(m.calls).toHaveLength(0);
		m.cache.invalidate("acme", "obj_p");
		m.cache.get("acme", "obj_p");
		await m.run();
		expect(m.calls).toHaveLength(1);
	});
});

describe("a tab's object address", () => {
	test("an item's key, or kind:ref for one object's page; nothing for a list, a file or a view", () => {
		expect(objectAddressOf("items", ["shed-41"])).toBe("SHED-41");
		expect(objectAddressOf("docs", ["doc_plan"])).toBe("doc:doc_plan");
		expect(objectAddressOf("automations", ["aut_1"])).toBe("automation:aut_1");
		expect(objectAddressOf("items", [])).toBeNull();
		expect(objectAddressOf("items", ["board"])).toBeNull();
		expect(objectAddressOf("docs", ["~new"])).toBeNull();
		expect(objectAddressOf("files", ["a"])).toBeNull();
		expect(objectAddressOf("docs", ["a", "b"])).toBeNull();
		expect(objectAddressOf("docs", ["x".repeat(80)])).toBeNull();
	});

	test("a chat tab carries its conversation's address", () => {
		expect(objectAddressOf("chat", ["cnv_abc"])).toBe("conversation:cnv_abc");
		expect(objectAddressOf("chat", [])).toBeNull();
	});
});

describe("chip and preview", () => {
	test("addresses follow the route contract", () => {
		expect(objectHref("acme", hit("obj_a"))).toBe("/acme/SHED/items/SHED-41");
		expect(objectHref("acme", hit("obj_a", { kind: "doc", key: null, projectKey: null, refId: "doc_9" }))).toBe("/acme/all/docs/doc_9");
		expect(objectHref("acme", hit("obj_a", { kind: "file", key: null, path: "notes/a b.md" }))).toBe("/acme/SHED/files/notes/a%20b.md");
		expect(objectHref("acme", hit("obj_a", { kind: "person", refId: "usr_1" }))).toBe("/acme/people/usr_1");
	});

	test("a chip of another project shows its dot (xproj); of this one, none", () => {
		const entry = { state: "ok" as const, object: hit("obj_a") };
		expect(chipModel(entry, "acme", {}, "SHED")).toMatchObject({ xproj: false, project: undefined, type: "issue", id: "SHED-41", href: "/acme/SHED/items/SHED-41" });
		expect(chipModel(entry, "acme", {}, "MOON")).toMatchObject({ xproj: true, project: { key: "SHED", hue: hueOf("SHED") } });
		expect(hueOf("SHED")).toBe(hueOf("SHED"));
		const doc = { state: "ok" as const, object: hit("obj_d", { kind: "doc", key: null }) };
		expect(chipModel(doc, "acme", {}, "MOON").id).toBe("SHED");
		expect(chipModel(doc, "acme", {}, "SHED").id).toBeUndefined();
	});

	test("each state: loading keeps the fallback title, missing and no-access have no link", () => {
		expect(chipModel({ state: "loading", object: null }, "acme", { kind: "doc", title: "Plan" })).toMatchObject({ state: "loading", type: "doc", title: "Plan", href: undefined });
		expect(chipModel({ state: "missing", object: null }, "acme", { title: "Old" }).href).toBeUndefined();
		const now = Date.parse("2026-12-30T12:00:00Z");
		const ok = previewModel({ state: "ok", object: hit("obj_a") }, "acme", {}, now);
		expect(ok).toMatchObject({ state: "ok", head: "Item · SHED", title: "Title obj_a", href: "/acme/SHED/items/SHED-41" });
		expect(ok.meta).toEqual(["SHED-41", "Updated 2 h ago"]);
		expect(previewModel({ state: "no-access", object: null }, "acme", { kind: "doc", title: "Secret" })).toMatchObject({ title: "No access", icon: "lock", meta: [] });
		expect(previewModel({ state: "missing", object: null }, "acme", { title: "Old" })).toMatchObject({ title: "Old", icon: "circle-slash" });
		expect(previewModel({ state: "archived", object: hit("obj_a") }, "acme").href).toBe("/acme/SHED/items/SHED-41");
		expect(previewModel({ state: "loading", object: null }, "acme", { key: "SHED-9" }).title).toBe("SHED-9");
	});
});

describe("backlinks", () => {
	const settle = () => new Promise((r) => setTimeout(r, 0));
	const answer = { truncated: false, backlinks: [{ id: "l1", relation: "mentions", quote: null, createdAt: "2026-12-30T10:00:00Z", object: hit("a") }] };

	test("shows the answer and primes the cache with the linking objects", async () => {
		const cache = new ObjectCache({ transport: async () => [], schedule: () => {} });
		const list = new BacklinkList({ cache, load: async () => answer });
		list.show("acme", "obj_x");
		expect(list.result).toBeNull();
		await settle();
		expect(list.result?.backlinks.length).toBe(1);
		expect(cache.get("acme", "a").state).toBe("ok");
	});

	test("an answer after the cleanup is dropped; a failure is kept", async () => {
		const cache = new ObjectCache({ transport: async () => [], schedule: () => {} });
		const late = new BacklinkList({ cache, load: async () => answer });
		late.show("acme", "obj_x")();
		await settle();
		expect(late.result).toBeNull();
		const broken = new BacklinkList({ cache, load: async () => Promise.reject(new Error("no")) });
		broken.show("acme", "obj_x");
		await settle();
		expect(broken.failed).toBe(true);
	});
});

describe("entity hover", () => {
	test("a mod's entity is the context of its entity.hover views; Yard's own kinds have none", () => {
		expect(hoverEntity("studio.video", "ent_1")).toEqual({ id: "studio.video:ent_1", kind: "studio.video" });
		expect(hoverEntity("studio.clip", "studio.clip:ent_2")).toEqual({ id: "studio.clip:ent_2", kind: "studio.clip" });
		expect(hoverEntity("item", "itm_1")).toBeNull();
		expect(hoverEntity(undefined, "x")).toBeNull();
	});

	test("a ref in text previews what its chip says, with no lookup", () => {
		expect(refPreviewModel("item:SHED-41", "Fix the door")).toMatchObject({ state: "ok", head: "Item", title: "Fix the door", meta: ["SHED-41"] });
		expect(refPreviewModel("item:SHED-41")).toMatchObject({ title: "SHED-41", meta: [] });
		expect(refPreviewModel("studio.video:ent_1", "Devlog #12")).toMatchObject({ head: "Studio · Video", title: "Devlog #12" });
		expect(refPreviewModel("nokind")).toBeNull();
		expect(refPreviewModel("item:")).toBeNull();
	});
});
