import { describe, expect, test } from "bun:test";
import { problemsOf, reasons, scan } from "./check-pane.ts";
import type { SourceFile } from "./lib/walk.ts";

const file = (rel: string, text: string): SourceFile => ({ path: `/repo/${rel}`, rel, text });

describe("what is pre-Pane", () => {
	test("the old Tailwind theme names, with or without variants", () => {
		expect(reasons('<div class="bg-surface">')).toEqual(["old-theme"]);
		expect(reasons('<p class="hover:text-fg-muted md:text-small">')).toEqual(["old-theme"]);
		expect(reasons('<div class="rounded-panel">')).toEqual(["old-theme"]);
		expect(reasons('<div class="bg-gray-3 text-brand-orange">')).toEqual(["old-theme"]);
		expect(reasons('<div class="bg-surface-hover text-fg p-row">')).toEqual([]);
		expect(reasons('<div class="text-bodyish">')).toEqual([]);
	});

	test("raw px text sizes", () => {
		expect(reasons('<p class="text-[13px]">')).toEqual(["px-text"]);
		expect(reasons("<style>.a { font-size: 13px; }</style>")).toEqual(["px-text"]);
		expect(reasons("<style>.a { font-size: var(--text-md); }</style>")).toEqual([]);
	});

	test("an icon name that is not in Pane's sprite", () => {
		expect(reasons('<Icon name="close" />')).toEqual(["yard-icon"]);
		expect(reasons('<Icon name="x" /><IconButton icon="settings" />')).toEqual([]);
		expect(reasons('<Button icon="gear">')).toEqual(["yard-icon"]);
	});

	test("only .svelte files are listed", () => {
		const now = scan([file("packages/shared/ui/A.svelte", '<div class="bg-surface">'), file("packages/shared/ui/a.ts", '"bg-surface"'), file("packages/shared/ui/B.svelte", "<p>x</p>")]);
		expect([...now.keys()]).toEqual(["packages/shared/ui/A.svelte"]);
	});
});

describe("no ledger", () => {
	test("every pre-Pane file fails, sorted", () => {
		const now = scan([file("b/B.svelte", '<p class="text-[13px]">'), file("a/A.svelte", '<div class="bg-surface">'), file("c/C.svelte", "<p>x</p>")]);
		const problems = problemsOf(now);
		expect(problems).toHaveLength(2);
		expect(problems[0]).toContain("a/A.svelte uses pre-Pane styling (old-theme)");
		expect(problems[1]).toContain("b/B.svelte uses pre-Pane styling (px-text)");
		expect(problemsOf(new Map())).toEqual([]);
	});
});
