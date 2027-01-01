import { describe, expect, test } from "bun:test";
import { appComponentRules, codeOnly, moduleInstances, propNames, sharedUiRules, specifiers, stateCalls, valueImports } from "./stateless.ts";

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

	test("an app component does no I/O, copies no prop and keeps no state unmarked, and makes no system", () => {
		expect(appComponentRules(component("onMount(async () => (data = await (await fetch(url)).json()));"))).toEqual(["io-in-ui"]);
		expect(appComponentRules(component("const seen = localStorage.getItem('k');"))).toEqual(["io-in-ui"]);
		expect(appComponentRules(component("let { rule }: Props = $props();\nlet draft = $state({ ...rule });"))).toEqual(["prop-copy"]);
		expect(appComponentRules(component("let { rule }: Props = $props();\nlet draft = $state({ ...rule }); // ui-state: the rule being edited"))).toEqual([]);
		expect(appComponentRules(component("let { rule }: Props = $props();\nlet open = $state(false);"))).toEqual(["unmarked-state"]);
		expect(appComponentRules(component("let open = $state(false); // ui-state: whether the menu is open\nconst go = () => store.fetch();"))).toEqual([]);
		expect(appComponentRules(component("const view = new CanvasState(ws);"))).toEqual(["own-state-class"]);
		expect(appComponentRules(component("const s = new Set();\nconst label = 'new FooState(';"))).toEqual([]);
	});

	test("module instances: what a module makes at load, and what a component imports", () => {
		const mod = moduleInstances(
			'export const auth = new AuthState();\nexport let count = $state(0);\nconst hidden = new Map();\nexport { hidden as shown };\nexport const make = () => new X();\nexport { a as b } from "./a.ts";\nexport * from "./c.ts";',
		);
		expect([...mod.names].sort()).toEqual(["auth", "count", "shown"]);
		expect(mod.reexports).toEqual([{ spec: "./a.ts", names: [{ from: "a", as: "b" }] }, { spec: "./c.ts", names: "*" }]);
		expect(moduleInstances("export default new Toasts();").names.has("default")).toBe(true);
		expect(valueImports('import type { A } from "a";\nimport B, { c, type D, e as f } from "b";\nimport * as ns from "n";')).toEqual([
			{ spec: "b", names: ["default", "c", "e"] },
			{ spec: "n", names: ["*"] },
		]);
	});

	test("helpers: props, state calls, strings and imports", () => {
		expect(propNames("let { a, b = 1, c: d, e = { x: 1, y: 2 }, ...rest }: Props = $props();")).toEqual(["a", "b", "d", "e", "rest"]);
		expect(propNames("const x = 1;")).toEqual([]);
		expect(stateCalls("let a = $state(f(b));\nlet c = $state.raw<string[]>([]); // ui-state: picks")).toEqual([
			{ line: 0, init: "f(b)", marked: false },
			{ line: 1, init: "[]", marked: true },
		]);
		// A mark ending the statement above is that statement's; a mark alone on the line above is this one's.
		expect(stateCalls("let a = $state(0); // ui-state: open\nlet b = $state(1);\n// ui-state: hover\nlet c = $state(2);").map((s) => s.marked)).toEqual([true, false, true]);
		expect(codeOnly('a("x\\"y") // z\n/* q\n */b')).toBe('a("") \n\nb');
		expect(specifiers('import type { A } from "a";\nimport { b } from "b";\nimport "c";\nconst d = await import("d");')).toEqual(["b", "c", "d"]);
	});

	test("the ported Pane components' marks: the first line of a longer comment, a block comment, a shared module list", () => {
		expect(stateCalls("// ui-state: the dialog panel element,\n// used for the focus trap\nlet dialog = $state();").map((s) => s.marked)).toEqual([true]);
		expect(stateCalls("/* ui-state: which row is open */\nlet open = $state(null);").map((s) => s.marked)).toEqual([true]);
		expect(stateCalls("// the rows\nlet rows = $state([]);").map((s) => s.marked)).toEqual([false]);
		expect(stateCalls("let a = $state(0); // ui-state: a\n// more about b\nlet b = $state(1);").map((s) => s.marked)).toEqual([true, false]);
		const toasts = moduleInstances("// ui-state: toasts on screen, oldest first.\nexport const toasts = $state<Toast[]>([]);\nexport const store = $state({});");
		expect([...toasts.names]).toEqual(["store"]);
	});
});
