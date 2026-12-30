import { describe, expect, test } from "bun:test";
import { checkTokens, rewrite, step } from "./check-tokens.ts";
import type { SourceFile } from "./lib/walk.ts";

const file = (rel: string, text: string): SourceFile => ({ path: `/repo/${rel}`, rel, text });
const problems = (rel: string, text: string) => {
	const error = console.error;
	const log = console.log;
	console.error = () => {};
	console.log = () => {};
	try {
		return checkTokens([file(rel, text)]);
	} finally {
		console.error = error;
		console.log = log;
	}
};

describe("font sizes", () => {
	test("12px is the floor in CSS", () => {
		expect(problems("packages/shared/ui/A.svelte", "<style>.a { font-size: 12px; }</style>")).toEqual([]);
		expect(problems("packages/shared/ui/A.svelte", "<style>.a { font-size: 11px; }</style>")).toHaveLength(1);
		expect(problems("packages/shared/ui/a.css", ".a { font-size: 0.7rem; }")).toHaveLength(1);
		expect(problems("packages/shared/ui/a.css", ".a { font-size: 0.75rem; }")).toEqual([]);
	});

	test("the 11px step only in counts, badges, keys and the status bar", () => {
		expect(problems("packages/shared/ui/controls/Kbd.svelte", '<kbd class="text-tiny">K</kbd>')).toEqual([]);
		expect(problems("packages/shared/ui/Badge.svelte", "<style>.b { font-size: 11px; }</style>")).toEqual([]);
		expect(problems("packages/shared/ui/shell/StatusBar.svelte", "<style>.s { font-size: var(--text-xs); }</style>")).toEqual([]);
		expect(problems("packages/shared/ui/Row.svelte", '<span class="text-tiny">3</span>')).toHaveLength(1);
		expect(problems("packages/shared/ui/Badge.svelte", "<style>.b { font-size: 10px; }</style>")).toHaveLength(1);
	});

	test("--fix maps sizes onto Pane's steps", () => {
		expect(step(11)).toBe("sm");
		expect(step(11, true)).toBe("tiny");
		expect(step(12)).toBe("sm");
		expect(step(13)).toBe("md");
		expect(step(14)).toBe("md");
		expect(step(15)).toBe("reading");
		expect(step(18)).toBe("h2");
		expect(step(24)).toBe("h1");
		expect(step(32)).toBe("display");
		expect(rewrite('<p class="text-[13px] md:text-[11px]">', false)).toBe('<p class="text-md md:text-sm">');
		expect(rewrite(".a { font-size: 15px; }", true)).toBe(".a { font-size: var(--text-lg); }");
	});
});

describe("radii", () => {
	test("Pane's corners, round, or nothing", () => {
		for (const ok of ["var(--r-2)", "var(--radius-panel)", "50%", "999px", "9999px", "0", "var(--radius-control) var(--radius-control) 0 0", "inherit"])
			expect(problems("packages/shared/ui/a.css", `.a { border-radius: ${ok}; }`)).toEqual([]);
		expect(problems("packages/shared/ui/a.css", ".a { border-radius: 4px; }")).toHaveLength(1);
		expect(problems("packages/shared/ui/a.css", ".a { border-radius: 0 6px 6px 0; }")).toHaveLength(1);
		expect(problems("packages/shared/ui/A.svelte", '<div style="border-radius: 0.5rem"></div>')).toHaveLength(1);
	});

	test("--fix picks check, control or panel", () => {
		expect(rewrite(".a { border-radius: 2px; }", true)).toBe(".a { border-radius: var(--radius-check); }");
		expect(rewrite(".a { border-radius: 3px; }", true)).toBe(".a { border-radius: var(--radius-control); }");
		expect(rewrite(".a { border-radius: 8px; }", true)).toBe(".a { border-radius: var(--radius-panel); }");
		expect(rewrite(".a { border-radius: 999px; }", true)).toBe(".a { border-radius: 999px; }");
	});
});

describe("colours", () => {
	test("raw hex is a problem in components, and tokens.css is exempt", () => {
		expect(problems("packages/shared/ui/a.css", ".a { color: #ff0000; }")).toHaveLength(1);
		expect(problems("packages/shared/ui/tokens.css", ".a { color: #ff0000; }")).toEqual([]);
	});

	test("the focus colour is retired: the ring is focus-ring, other uses the accent", () => {
		expect(problems("packages/shared/ui/A.svelte", '<div class="border-focus"></div>')).toHaveLength(1);
		expect(problems("packages/shared/ui/a.css", ".a { outline: 2px solid var(--focus-color); }")).toHaveLength(1);
		expect(problems("packages/shared/ui/A.svelte", '<button class="focus-visible:focus-ring"></button>')).toEqual([]);
		expect(rewrite('<div class="border-focus ring-focus"></div>', false)).toBe('<div class="border-accent ring-accent"></div>');
	});

	test("the F54 aliases are gone: gray steps, brand colours, text-small and text-body", () => {
		expect(problems("packages/shared/ui/A.svelte", '<p class="md:text-small">')).toHaveLength(1);
		expect(problems("packages/shared/ui/a.ts", 'const c = "text-body";')).toHaveLength(1);
		expect(problems("packages/shared/ui/a.ts", 'const c = "bg-gray-12";')).toHaveLength(1);
		expect(problems("packages/shared/ui/A.svelte", '<div class="hover:text-brand-orange">')).toHaveLength(1);
		expect(problems("packages/shared/ui/A.svelte", '<div style="color: var(--gray-9)">')).toHaveLength(1);
		expect(problems("packages/shared/ui/A.svelte", '<p class="text-sm text-md" style="color: var(--brand-tomato)">')).toEqual([]);
	});
});
