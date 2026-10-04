// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ImportResolver, normalize, parseJsonc, specifierAt } from "./navigation.ts";
import { addTab, closeTab, groupMatches, rankFiles, splitMatch } from "./search.ts";

const doc = (text: string) => {
	const lines = text.split("\n");
	return { getLineCount: () => lines.length, getLineContent: (n: number) => lines[n - 1] ?? "" };
};

describe("specifierAt", () => {
	const source = doc(
		[
			'import { Button, cx } from "@yard/shared/ui";',
			"import BulkActionBar from './BulkActionBar.svelte';",
			"import {",
			"  treeRows,",
			'} from "#lib/code/roots.ts";',
			'const lazy = await import("../lazy.ts");',
			'const label = "not an import";',
			"<BulkActionBar />",
			"@import 'theme.css';",
		].join("\n"),
	);

	test("a column inside the quotes, or on a quote, gives the specifier and its span", () => {
		expect(specifierAt(source, 1, 30)).toEqual({ specifier: "@yard/shared/ui", line: 1, start: 29, end: 44 });
		expect(specifierAt(source, 1, 28)?.specifier).toBe("@yard/shared/ui");
		expect(specifierAt(source, 2, 30)?.specifier).toBe("./BulkActionBar.svelte");
		expect(specifierAt(source, 6, 30)?.specifier).toBe("../lazy.ts");
		expect(specifierAt(source, 9, 11)?.specifier).toBe("theme.css");
	});

	test("a name brought in by an import gives that import's specifier, also across lines", () => {
		expect(specifierAt(source, 8, 4)).toEqual({ specifier: "./BulkActionBar.svelte", line: 8, start: 2, end: 15 });
		expect(specifierAt(source, 1, 12)?.specifier).toBe("@yard/shared/ui");
		expect(specifierAt(source, 4, 5)?.specifier).toBe("#lib/code/roots.ts");
	});

	test("a string that is not an import, or a name nothing imports, gives nothing", () => {
		expect(specifierAt(source, 7, 20)).toBeNull();
		expect(specifierAt(source, 7, 8)).toBeNull();
	});
});

describe("normalize and parseJsonc", () => {
	test("dots fold; climbing out of the root is refused", () => {
		expect(normalize("a/b/../c/./d")).toBe("a/c/d");
		expect(normalize("a/../../b")).toBeNull();
	});

	test("comments and trailing commas are allowed, as tsconfig writes them", () => {
		expect(parseJsonc('{ // paths\n "a": "http://x", /* b */ "c": [1, 2,], }')).toEqual({ a: "http://x", c: [1, 2] });
		expect(parseJsonc("{ nope")).toBeNull();
	});
});

describe("ImportResolver", () => {
	const disk: Record<string, string> = {
		"package.json": JSON.stringify({ name: "root", workspaces: ["apps/*", "packages/*"] }),
		"apps/web/package.json": JSON.stringify({ name: "web", imports: { "#lib/*": "./src/lib/*" } }),
		"apps/web/svelte.config.js": "",
		"apps/web/tsconfig.json": '{ "extends": "./base.json", }',
		"apps/web/base.json": '{ "compilerOptions": { "baseUrl": ".", "paths": { "@app/*": ["src/app/*"] } } }',
		"apps/web/src/lib/api.ts": "",
		"apps/web/src/lib/code/roots.ts": "",
		"apps/web/src/lib/code/index.ts": "",
		"apps/web/src/lib/ui/Button.svelte": "",
		"apps/web/src/app/main.ts": "",
		"apps/web/src/routes/page.ts": "",
		"packages/shared/package.json": JSON.stringify({ name: "@yard/shared", exports: { ".": "./src/index.ts", "./ui": { svelte: "./ui/index.ts" }, "./contract/*": "./src/contract/*.ts" } }),
		"packages/shared/src/index.ts": "",
		"packages/shared/ui/index.ts": "",
		"packages/shared/src/contract/agent.ts": "",
	};
	const reads: string[] = [];
	const resolver = new ImportResolver(
		() => Object.keys(disk),
		async (path) => {
			reads.push(path);
			return disk[path] ?? null;
		},
	);
	const from = "apps/web/src/routes/page.ts";

	test("relative imports, with the extension added, swapped from .js, or an index file", async () => {
		expect(await resolver.resolve(from, "../lib/api")).toBe("apps/web/src/lib/api.ts");
		expect(await resolver.resolve(from, "../lib/api.js")).toBe("apps/web/src/lib/api.ts");
		expect(await resolver.resolve(from, "../lib/code")).toBe("apps/web/src/lib/code/index.ts");
		expect(await resolver.resolve(from, "../lib/ui/Button.svelte")).toBe("apps/web/src/lib/ui/Button.svelte");
		expect(await resolver.resolve(from, "./missing")).toBeNull();
		expect(await resolver.resolve(from, "../../../../../etc/passwd")).toBeNull();
	});

	test("package.json imports, tsconfig paths through extends, and $lib", async () => {
		expect(await resolver.resolve(from, "#lib/code/roots.ts")).toBe("apps/web/src/lib/code/roots.ts");
		expect(await resolver.resolve(from, "@app/main")).toBe("apps/web/src/app/main.ts");
		expect(await resolver.resolve(from, "$lib/api")).toBe("apps/web/src/lib/api.ts");
	});

	test("a package of the root itself, through its exports", async () => {
		expect(await resolver.resolve(from, "@yard/shared")).toBe("packages/shared/src/index.ts");
		expect(await resolver.resolve(from, "@yard/shared/ui")).toBe("packages/shared/ui/index.ts");
		expect(await resolver.resolve(from, "@yard/shared/contract/agent")).toBe("packages/shared/src/contract/agent.ts");
		expect(await resolver.resolve(from, "react")).toBeNull();
	});

	test("each configuration file is read once", () => {
		expect(reads.filter((path) => path === "apps/web/package.json").length).toBe(1);
		expect(reads.filter((path) => path === "apps/web/tsconfig.json").length).toBe(1);
	});
});

describe("quick open and search helpers", () => {
	const files = ["apps/web/src/lib/code/TaskDialog.svelte", "apps/web/src/index.ts", "docs/index.md", "src/i_n_d_e_x.ts", "README.md"];

	test("file names first, consecutive letters before scattered ones", () => {
		expect(rankFiles(files, "tadi")[0]).toBe("apps/web/src/lib/code/TaskDialog.svelte");
		expect(rankFiles(files, "index").slice(0, 2)).toEqual(["docs/index.md", "apps/web/src/index.ts"]);
		expect(rankFiles(files, "zzz")).toEqual([]);
		expect(rankFiles(files, "  ", 2)).toEqual(files.slice(0, 2));
	});

	test("hits group by file, lines in order", () => {
		const groups = groupMatches([
			{ path: "b.ts", line: 9, text: "x" },
			{ path: "a.ts", line: 3, text: "y" },
			{ path: "b.ts", line: 2, text: "z" },
		]);
		expect(groups.map((group) => group.path)).toEqual(["b.ts", "a.ts"]);
		expect(groups[0]!.hits.map((hit) => hit.line)).toEqual([2, 9]);
	});

	test("the matched text is marked, case ignored, indentation dropped", () => {
		expect(splitMatch("    const Foo = foo;", "foo")).toEqual([
			{ text: "const ", hit: false },
			{ text: "Foo", hit: true },
			{ text: " = ", hit: false },
			{ text: "foo", hit: true },
			{ text: ";", hit: false },
		]);
	});

	test("tabs open next to the one on screen; closing it shows a neighbour", () => {
		expect(addTab(["a", "b"], "c", "a")).toEqual(["a", "c", "b"]);
		expect(addTab(["a", "b"], "b", "a")).toEqual(["a", "b"]);
		expect(closeTab(["a", "b", "c"], "b", "b")).toEqual({ tabs: ["a", "c"], next: "c" });
		expect(closeTab(["a", "b", "c"], "c", "c")).toEqual({ tabs: ["a", "b"], next: "b" });
		expect(closeTab(["a", "b"], "a", "b")).toEqual({ tabs: ["b"], next: "b" });
		expect(closeTab(["a"], "a", "a")).toEqual({ tabs: [], next: null });
	});
});
