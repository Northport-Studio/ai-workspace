// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { escapeHtml, highlightLines, languageFor, MAX_HIGHLIGHT_BYTES, splitHighlighted, splitLines } from "./highlight.ts";

describe("languageFor", () => {
	test("maps extensions to grammars", () => {
		const cases: Record<string, string> = {
			"src/a.ts": "typescript",
			"src/App.tsx": "typescript",
			"index.js": "javascript",
			"View.jsx": "javascript",
			"package.json": "json",
			"app.css": "css",
			"theme.scss": "scss",
			"index.html": "xml",
			"icon.svg": "xml",
			"Page.svelte": "xml",
			"README.md": "markdown",
			"main.py": "python",
			"main.go": "go",
			"lib.rs": "rust",
			"Main.java": "java",
			"app.rb": "ruby",
			"run.sh": "bash",
			"ci.yaml": "yaml",
			"ci.yml": "yaml",
			"Cargo.toml": "ini",
			"schema.sql": "sql",
			"main.c": "c",
			"main.h": "c",
			"main.cpp": "cpp",
			"main.hpp": "cpp",
		};
		for (const [path, language] of Object.entries(cases)) expect([path, languageFor(path)]).toEqual([path, language]);
	});

	test("knows files named after their language", () => {
		expect(languageFor("docker/box/Dockerfile")).toBe("dockerfile");
		expect(languageFor("Dockerfile.dev")).toBe("dockerfile");
		expect(languageFor("api.dockerfile")).toBe("dockerfile");
		expect(languageFor("Gemfile")).toBe("ruby");
	});

	test("is case-insensitive and only looks at the file name", () => {
		expect(languageFor("SRC/MAIN.TS")).toBe("typescript");
		expect(languageFor("a.ts/notes")).toBeNull();
		expect(languageFor("some.dir/LICENSE")).toBeNull();
	});

	test("returns null for anything else", () => {
		expect(languageFor("photo.png")).toBeNull();
		expect(languageFor(".gitignore")).toBeNull();
		expect(languageFor("")).toBeNull();
	});
});

describe("escaping", () => {
	test("escapes markup characters", () => {
		expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#x27;&amp;&#x27;&lt;/a&gt;");
	});

	test("unknown languages come back as escaped lines", async () => {
		expect(await highlightLines("<script>alert(1)</script>\nsecond & last\n", "notes.txt")).toEqual(["&lt;script&gt;alert(1)&lt;/script&gt;", "second &amp; last"]);
	});

	test("large files are not highlighted", async () => {
		const big = `const a = "<b>";\n`.repeat(Math.ceil(MAX_HIGHLIGHT_BYTES / 17) + 1);
		const lines = await highlightLines(big, "big.ts");
		expect(lines[0]).toBe("const a = &quot;&lt;b&gt;&quot;;");
	});

	test("highlighted output never carries raw markup from the source", async () => {
		const lines = await highlightLines(`const html = "<img src=x onerror=alert(1)>";\n`, "x.ts");
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("hljs-keyword");
		expect(lines[0]).not.toContain("<img");
		expect(lines[0]).toContain("&lt;img");
	});
});

describe("lines", () => {
	test("a trailing newline does not add a line", () => {
		expect(splitLines("a\nb\n")).toEqual(["a", "b"]);
		expect(splitLines("a\r\nb")).toEqual(["a", "b"]);
		expect(splitLines("")).toEqual([""]);
	});

	test("tokens that span lines are closed and reopened", () => {
		expect(splitHighlighted('<span class="c">/* a\nb */</span> x')).toEqual(['<span class="c">/* a</span>', '<span class="c">b */</span> x']);
		expect(splitHighlighted('<span class="a"><span class="b">1\n2</span>\n3</span>')).toEqual(['<span class="a"><span class="b">1</span></span>', '<span class="a"><span class="b">2</span></span>', '<span class="a">3</span>']);
	});

	test("one line per source line, with multi-line comments intact", async () => {
		const code = "/**\n * Docs\n */\nexport const n = 1;\n";
		const lines = await highlightLines(code, "a.ts");
		expect(lines).toHaveLength(4);
		for (const line of lines.slice(0, 3)) expect(line).toMatch(/^<span class="hljs-comment">.*<\/span>$/);
	});
});
