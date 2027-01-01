import { describe, expect, test } from "bun:test";
// The runes compile through the web app's test plugin, loaded first so this also runs from the repo root.
import "../../../../apps/web/src/lib/testing/runes.ts";

const { changedKeys, same, SettingsForm } = await import("./settings-form.svelte.ts");

describe("same / changedKeys", () => {
	test("primitives, arrays and objects compare by value", () => {
		expect(same(1, 1)).toBe(true);
		expect(same("a", "b")).toBe(false);
		expect(same(["a"], ["a"])).toBe(true);
		expect(same({ a: 1 }, { a: 2 })).toBe(false);
		expect(same(null, undefined)).toBe(false);
	});
	test("lists only the keys that differ", () => {
		expect(changedKeys({ a: 1, b: [1], c: "x" }, { a: 1, b: [1, 2], c: "y" })).toEqual(["b", "c"]);
	});
});

describe("SettingsForm", () => {
	test("a change makes it dirty, changing it back makes it clean", () => {
		const form = new SettingsForm({ name: "Northport", slug: "northport" });
		expect(form.dirty).toBe(false);
		form.set("name", "Northport Studio");
		expect(form.dirty).toBe(true);
		expect(form.count).toBe(1);
		expect(form.isChanged("name")).toBe(true);
		form.set("name", "Northport");
		expect(form.dirty).toBe(false);
	});

	test("an error blocks save until the field changes", () => {
		const form = new SettingsForm({ slug: "northport" });
		form.set("slug", "North Port");
		form.error("slug", "Use lowercase letters, numbers and dashes");
		expect(form.canSave).toBe(false);
		form.set("slug", "north-port");
		expect(form.errors.slug).toBeUndefined();
		expect(form.canSave).toBe(true);
	});

	test("discard goes back to what was saved", () => {
		const form = new SettingsForm({ tags: ["a"] });
		form.set("tags", ["a", "b"]);
		form.discard();
		expect(form.draft.tags).toEqual(["a"]);
		expect(form.dirty).toBe(false);
	});

	test("save stores what the server returns and ends clean", async () => {
		const form = new SettingsForm({ name: "a", slug: "a" });
		form.set("name", "  b ");
		let sent: unknown;
		const ok = await form.save(async (values, changed) => {
			sent = changed;
			return { ...values, name: values.name.trim() };
		});
		expect(ok).toBe(true);
		expect(sent).toEqual(["name"]);
		expect(form.saved.name).toBe("b");
		expect(form.dirty).toBe(false);
		expect(form.saving).toBe(false);
	});

	test("a failed save keeps the draft and says why", async () => {
		const form = new SettingsForm({ name: "a" });
		form.set("name", "b");
		const ok = await form.save(async () => {
			throw new Error("Slug taken");
		});
		expect(ok).toBe(false);
		expect(form.failure).toBe("Slug taken");
		expect(form.draft.name).toBe("b");
		expect(form.dirty).toBe(true);
	});

	test("save does nothing when clean", async () => {
		const form = new SettingsForm({ name: "a" });
		let called = false;
		expect(await form.save(async () => void (called = true))).toBe(false);
		expect(called).toBe(false);
	});

	test("reset keeps fields being edited and follows the rest", () => {
		const form = new SettingsForm({ name: "a", zone: "UTC" });
		form.set("name", "b");
		form.reset({ name: "c", zone: "Europe/Oslo" });
		expect(form.draft).toEqual({ name: "b", zone: "Europe/Oslo" });
		expect(form.changed).toEqual(["name"]);
		form.reset({ name: "c", zone: "UTC" }, { keepDraft: false });
		expect(form.dirty).toBe(false);
	});
});
