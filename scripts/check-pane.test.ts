import { describe, expect, test } from "bun:test";
import { compare, format, owner, parse, reasons, scan } from "./check-pane.ts";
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

describe("the ledger", () => {
	test("each file's owner is the step that re-skins its group", () => {
		expect(owner("packages/shared/ui/controls/Select.svelte")).toBe("F30");
		expect(owner("packages/shared/ui/app/ProposalCard.svelte")).toBe("F31");
		expect(owner("packages/shared/ui/app/ShareDialog.svelte")).toBe("F32");
		expect(owner("packages/shared/ui/app/sidebar/Row.svelte")).toBe("F33");
		expect(owner("packages/shared/ui/container/Header.svelte")).toBe("F33 W(items-detail)");
		expect(owner("packages/shared/ui/canvas/BlockFrame.svelte")).toBe("F34");
		expect(owner("packages/shared/ui/Button.svelte")).toBe("F35");
		expect(owner("apps/web/src/lib/account/AgentsTab.svelte")).toBe("F35");
	});

	test("written and read back", () => {
		const text = format([{ file: "b/B.svelte", owner: "F34", why: ["px-text"] }, { file: "a/A.svelte", owner: "F33 W(items-detail)", why: ["old-theme", "yard-icon"] }]);
		expect(parse(text)).toEqual([
			{ file: "a/A.svelte", owner: "F33 W(items-detail)" },
			{ file: "b/B.svelte", owner: "F34" },
		]);
	});

	test("may only shrink", () => {
		const ledger = parse("a/A.svelte  F35  old-theme\nb/B.svelte  F35  old-theme\n");
		const now = new Map([
			["a/A.svelte", ["old-theme" as const]],
			["c/C.svelte", ["px-text" as const]],
		]);
		const problems = compare(ledger, now, parse("a/A.svelte  F35  old-theme\n"));
		expect(problems).toHaveLength(3);
		expect(problems[0]).toContain("c/C.svelte uses pre-Pane styling");
		expect(problems[1]).toContain("b/B.svelte is clean");
		expect(problems[2]).toContain("b/B.svelte was added");
		expect(compare(parse("a/A.svelte  F35\n"), new Map([["a/A.svelte", ["old-theme" as const]]]))).toEqual([]);
	});
});
