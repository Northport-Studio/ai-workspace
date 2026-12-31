// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { saveProgress, savedProgress, SETUP_STEPS } from "./setup.svelte.ts";

describe("setup progress", () => {
	const stored = new Map<string, string>();
	let had: unknown;
	beforeEach(() => {
		stored.clear();
		had = (globalThis as { localStorage?: unknown }).localStorage;
		Object.assign(globalThis, { localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) } });
	});
	afterEach(() => {
		Object.assign(globalThis, { localStorage: had });
	});

	test("a reload comes back to the organization, the step it left and the first project's name", () => {
		saveProgress({ org: "acme", step: 2, user: "usr_1", project: "Website" });
		expect(savedProgress("usr_1")).toEqual({ org: "acme", step: 2, user: "usr_1", project: "Website" });
		saveProgress({ org: "acme", step: 1, user: "usr_1" });
		expect(savedProgress("usr_1")).toEqual({ org: "acme", step: 1, user: "usr_1" });
	});

	test("another person on the same browser does not pick it up", () => {
		saveProgress({ org: "acme", step: 2, user: "usr_1" });
		expect(savedProgress("usr_2")).toBeNull();
	});

	test("finishing forgets it", () => {
		saveProgress({ org: "acme", step: 2, user: "usr_1" });
		saveProgress(null);
		expect(savedProgress("usr_1")).toBeNull();
	});

	test("a broken or out-of-range entry is ignored", () => {
		stored.set("yard.setup.progress", "{not json");
		expect(savedProgress(null)).toBeNull();
		saveProgress({ org: "acme", step: SETUP_STEPS.length, user: null });
		expect(savedProgress(null)).toBeNull();
		saveProgress({ org: "", step: 1, user: null });
		expect(savedProgress(null)).toBeNull();
	});
});
