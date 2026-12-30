// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { RenameTarget } from "./rename.svelte.ts";

describe("RenameTarget", () => {
	test("F2 without a target asks for nothing", () => {
		const r = new RenameTarget();
		expect(r.request()).toBe(false);
		expect(r.requestOf("a")).toBe(0);
	});

	test("F2 bumps only the targeted key", () => {
		const r = new RenameTarget();
		r.target("a");
		r.request();
		r.request();
		expect(r.requestOf("a")).toBe(2);
		expect(r.requestOf("b")).toBe(0);
	});

	test("provide registers the rename command", () => {
		const r = new RenameTarget();
		r.target("x");
		const runs: Record<string, () => void> = {};
		let released = false;
		const release = r.provide({
			provide: (id, run) => {
				runs[id] = run;
				return () => (released = true);
			},
		});
		runs.rename!();
		expect(r.requestOf("x")).toBe(1);
		release();
		expect(released).toBe(true);
	});
});
