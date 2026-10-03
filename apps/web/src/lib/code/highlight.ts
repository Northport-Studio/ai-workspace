/**
 * Syntax highlighting for read-only code: the repository explorer, code
 * blocks on the canvas and diffs. highlight.js and its grammars are loaded on
 * first use, one grammar at a time, so none of it is in the initial bundle.
 * Token colours are in `highlight.css`.
 */
import type { HLJSApi, LanguageFn } from "highlight.js";

/** Files larger than this are shown as plain text. */
export const MAX_HIGHLIGHT_BYTES = 400 * 1024;

type Loader = () => Promise<{ default: LanguageFn }>;

/** highlight.js grammar name → how to load it. */
const LOADERS: Record<string, Loader> = {
	typescript: () => import("highlight.js/lib/languages/typescript"),
	javascript: () => import("highlight.js/lib/languages/javascript"),
	json: () => import("highlight.js/lib/languages/json"),
	css: () => import("highlight.js/lib/languages/css"),
	scss: () => import("highlight.js/lib/languages/scss"),
	xml: () => import("highlight.js/lib/languages/xml"),
	markdown: () => import("highlight.js/lib/languages/markdown"),
	python: () => import("highlight.js/lib/languages/python"),
	go: () => import("highlight.js/lib/languages/go"),
	rust: () => import("highlight.js/lib/languages/rust"),
	java: () => import("highlight.js/lib/languages/java"),
	ruby: () => import("highlight.js/lib/languages/ruby"),
	bash: () => import("highlight.js/lib/languages/bash"),
	yaml: () => import("highlight.js/lib/languages/yaml"),
	ini: () => import("highlight.js/lib/languages/ini"),
	sql: () => import("highlight.js/lib/languages/sql"),
	c: () => import("highlight.js/lib/languages/c"),
	cpp: () => import("highlight.js/lib/languages/cpp"),
	dockerfile: () => import("highlight.js/lib/languages/dockerfile"),
	kotlin: () => import("highlight.js/lib/languages/kotlin"),
	swift: () => import("highlight.js/lib/languages/swift"),
	php: () => import("highlight.js/lib/languages/php"),
	csharp: () => import("highlight.js/lib/languages/csharp"),
	lua: () => import("highlight.js/lib/languages/lua"),
	scala: () => import("highlight.js/lib/languages/scala"),
	dart: () => import("highlight.js/lib/languages/dart"),
	elixir: () => import("highlight.js/lib/languages/elixir"),
	haskell: () => import("highlight.js/lib/languages/haskell"),
	perl: () => import("highlight.js/lib/languages/perl"),
	r: () => import("highlight.js/lib/languages/r"),
	makefile: () => import("highlight.js/lib/languages/makefile"),
	diff: () => import("highlight.js/lib/languages/diff"),
	graphql: () => import("highlight.js/lib/languages/graphql"),
	protobuf: () => import("highlight.js/lib/languages/protobuf"),
	powershell: () => import("highlight.js/lib/languages/powershell"),
	objectivec: () => import("highlight.js/lib/languages/objectivec"),
};

/** Grammars that embed others (JSX in scripts, scripts and styles in markup). */
const EMBEDS: Record<string, string[]> = {
	typescript: ["xml"],
	javascript: ["xml"],
	xml: ["javascript", "css"],
	markdown: ["xml"],
};

const EXTENSIONS: Record<string, string> = {
	ts: "typescript",
	tsx: "typescript",
	mts: "typescript",
	cts: "typescript",
	js: "javascript",
	jsx: "javascript",
	mjs: "javascript",
	cjs: "javascript",
	json: "json",
	jsonc: "json",
	css: "css",
	scss: "scss",
	html: "xml",
	htm: "xml",
	xml: "xml",
	svg: "xml",
	svelte: "xml",
	vue: "xml",
	md: "markdown",
	markdown: "markdown",
	py: "python",
	go: "go",
	rs: "rust",
	java: "java",
	rb: "ruby",
	sh: "bash",
	bash: "bash",
	zsh: "bash",
	yaml: "yaml",
	yml: "yaml",
	toml: "ini",
	ini: "ini",
	sql: "sql",
	c: "c",
	h: "c",
	cpp: "cpp",
	cc: "cpp",
	cxx: "cpp",
	hpp: "cpp",
	hh: "cpp",
	dockerfile: "dockerfile",
	kt: "kotlin",
	kts: "kotlin",
	swift: "swift",
	php: "php",
	cs: "csharp",
	lua: "lua",
	scala: "scala",
	sc: "scala",
	dart: "dart",
	ex: "elixir",
	exs: "elixir",
	hs: "haskell",
	pl: "perl",
	pm: "perl",
	r: "r",
	mk: "makefile",
	diff: "diff",
	patch: "diff",
	graphql: "graphql",
	gql: "graphql",
	proto: "protobuf",
	ps1: "powershell",
	m: "objectivec",
	mm: "objectivec",
	xhtml: "xml",
	xsl: "xml",
	plist: "xml",
	astro: "xml",
	less: "css",
	sass: "scss",
	fish: "bash",
	env: "bash",
	conf: "ini",
	cfg: "ini",
	json5: "json",
	webmanifest: "json",
	ipynb: "json",
};

/** Whole file names that name their language. */
const FILE_NAMES: Record<string, string> = {
	dockerfile: "dockerfile",
	containerfile: "dockerfile",
	gemfile: "ruby",
	rakefile: "ruby",
	".bashrc": "bash",
	".zshrc": "bash",
	".babelrc": "json",
	".prettierrc": "json",
	".eslintrc": "json",
	makefile: "makefile",
	gnumakefile: "makefile",
	".env": "bash",
	".editorconfig": "ini",
	".npmrc": "ini",
	"cargo.lock": "ini",
};

/** The highlight.js grammar for a path, or null when it is shown as plain text. */
export function languageFor(path: string): string | null {
	const name = (path.split(/[\\/]/).pop() ?? "").toLowerCase();
	if (!name) return null;
	const named = FILE_NAMES[name];
	if (named) return named;
	// `Dockerfile.dev`, `api.Dockerfile`
	if (name.startsWith("dockerfile.")) return "dockerfile";
	const dot = name.lastIndexOf(".");
	if (dot < 1) return null;
	return EXTENSIONS[name.slice(dot + 1)] ?? null;
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" };

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => ESCAPES[char]!);

/** Lines of a file. A trailing newline does not make an extra, empty last line. */
export function splitLines(code: string): string[] {
	const lines = code.replace(/\r\n?/g, "\n").split("\n");
	if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
	return lines;
}

/**
 * Cuts highlighted markup into lines. A token that runs over several lines
 * (a block comment, a template string) is closed at the end of each line and
 * opened again on the next, so every line is well-formed on its own.
 */
export function splitHighlighted(html: string): string[] {
	const lines: string[] = [];
	const open: string[] = [];
	let line = "";
	const tag = /<span[^>]*>|<\/span>|\n/g;
	let last = 0;
	for (let match = tag.exec(html); match; match = tag.exec(html)) {
		line += html.slice(last, match.index);
		last = match.index + match[0].length;
		if (match[0] === "\n") {
			lines.push(line + "</span>".repeat(open.length));
			line = open.join("");
		} else {
			if (match[0] === "</span>") open.pop();
			else open.push(match[0]);
			line += match[0];
		}
	}
	lines.push(line + html.slice(last) + "</span>".repeat(open.length));
	return lines;
}

let core: Promise<HLJSApi> | null = null;
const registered = new Map<string, Promise<boolean>>();

function register(hljs: HLJSApi, language: string, withEmbeds = true): Promise<boolean> {
	let pending = registered.get(language);
	if (!pending) {
		const load = LOADERS[language];
		pending = load
			? load().then(
					(module) => {
						hljs.registerLanguage(language, module.default);
						return true;
					},
					() => {
						// A chunk that failed to load is tried again next time.
						registered.delete(language);
						return false;
					},
				)
			: Promise.resolve(false);
		registered.set(language, pending);
	}
	if (!withEmbeds || !EMBEDS[language]) return pending;
	// Embedded grammars are registered one level deep: enough for JSX, and for scripts and styles in markup.
	return Promise.all([pending, ...EMBEDS[language].map((embedded) => register(hljs, embedded, false))]).then(([ok]) => ok);
}

/**
 * One HTML string per line of `code`, highlighted for the language `path`
 * names. Unknown languages and files over 400 KB come back as escaped text.
 */
export async function highlightLines(code: string, path: string): Promise<string[]> {
	const text = code.replace(/\r\n?/g, "\n");
	const plain = () => splitLines(text).map(escapeHtml);
	const language = languageFor(path);
	if (!language || text.length > MAX_HIGHLIGHT_BYTES) return plain();
	try {
		core ??= import("highlight.js/lib/core").then((module) => module.default);
		const hljs = await core;
		if (!(await register(hljs, language))) return plain();
		const lines = splitHighlighted(hljs.highlight(text, { language, ignoreIllegals: true }).value);
		if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
		return lines;
	} catch {
		core = null;
		return plain();
	}
}
