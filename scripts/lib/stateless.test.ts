import { describe, expect, test } from "bun:test";
import { appComponentRules, codeOnly, propNames, sharedUiRules, specifiers, stateCalls } from "./stateless.ts";

const component = (script: string, markup = "<p>x</p>") => `<script lang="ts">\n${script}\n</script>\n\n${markup}\n`;

describe("stateless rules", () => {
	test("a view component may keep only marked UI state", () => {
		const path = "packages/shared/ui/view/ViewThing.svelte";
		expect(sharedUiRules(path, component("let { rows }: Props = $props();\nlet picked = $state<string[]>([]);"))).toEqual(["view-state"]);
		expect(sharedUiRules(path, component("let { rows }: Props = $props();\nlet tab = $state(0); // ui-state: which tab is open"))).toEqual([]);
		expect(sharedUiRules(path, component("let { rows }: Props = $props();\n// ui-state: whether the menu is open\nlet open = $state(false);"))).toEqual([]);
		expect(sharedUiRules(path, component("let { rows }: Props = $props();\nlet open = $state(false); // ui-state:"))).toEqual(["view-state"]);
		expect(sharedUiRules("packages/shared/ui/controls/Menu.svelte", component("let open = $state(false);"))).toEqual([]);
	});

	test("a shared component may not copy a prop into its state unless it marks the draft", () => {
		const path = "packages/shared/ui/app/Thing.svelte";
		expect(sharedUiRules(path, component("let { rules, onsave }: Props = $props();\nlet text = $state(rules);"))).toEqual(["prop-copy"]);
		expect(sharedUiRules(path, component("let { item: given = null }: Props = $props();\nlet copy = $state.raw({ ...given });"))).toEqual(["prop-copy"]);
		expect(sharedUiRules(path, component("let { p }: Props = $props();\nconst fresh = () => p.title;\nlet draft = $state(untrack(fresh));"))).toEqual(["prop-copy"]);
		expect(sharedUiRules(path, component("let { rules }: Props = $props();\nlet text = $state(rules); // ui-state: the draft being written"))).toEqual([]);
		expect(sharedUiRules(path, component("let { rules }: Props = $props();\nlet width = $state(WIDTH);\nlet other = $state(x.rules);"))).toEqual([]);
	});

	test("shared UI does not fetch, open sockets or use web storage; a string that names one is fine", () => {
		expect(sharedUiRules("packages/shared/ui/x/A.svelte", component("const go = () => fetch('/v1/x');"))).toEqual(["io-in-ui"]);
		expect(sharedUiRules("packages/shared/ui/x/a.ts", "export const seen = () => localStorage.getItem('k');")).toEqual(["io-in-ui"]);
		expect(sharedUiRules("packages/shared/ui/x/b.ts", "const s = new WebSocket(url);")).toEqual(["io-in-ui"]);
		expect(sharedUiRules("packages/shared/ui/x/B.svelte", component('const snippet = `await fetch("${url}")`; // fetch() in a comment'))).toEqual([]);
		expect(sharedUiRules("packages/shared/ui/x/C.svelte", component("const go = () => git.fetch(true);"))).toEqual([]);
	});

	test("an app component does no I/O and copies no prop unmarked, but may keep a state of its own", () => {
		expect(appComponentRules(component("onMount(async () => (data = await (await fetch(url)).json()));"))).toEqual(["io-in-ui"]);
		expect(appComponentRules(component("const seen = localStorage.getItem('k');"))).toEqual(["io-in-ui"]);
		expect(appComponentRules(component("let { rule }: Props = $props();\nlet draft = $state({ ...rule });"))).toEqual(["prop-copy"]);
		expect(appComponentRules(component("let { rule }: Props = $props();\nlet draft = $state({ ...rule }); // ui-state: the rule being edited"))).toEqual([]);
		expect(appComponentRules(component("let { rule }: Props = $props();\nlet open = $state(false);\nconst go = () => store.fetch();"))).toEqual([]);
	});

	test("helpers: props, state calls, strings and imports", () => {
		expect(propNames("let { a, b = 1, c: d, e = { x: 1, y: 2 }, ...rest }: Props = $props();")).toEqual(["a", "b", "d", "e", "rest"]);
		expect(propNames("const x = 1;")).toEqual([]);
		expect(stateCalls("let a = $state(f(b));\nlet c = $state.raw<string[]>([]); // ui-state: picks")).toEqual([
			{ line: 0, init: "f(b)", marked: false },
			{ line: 1, init: "[]", marked: true },
		]);
		expect(codeOnly('a("x\\"y") // z\n/* q\n */b')).toBe('a("") \n\nb');
		expect(specifiers('import type { A } from "a";\nimport { b } from "b";\nimport "c";\nconst d = await import("d");')).toEqual(["b", "c", "d"]);
	});
});
