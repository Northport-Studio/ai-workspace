/**
 * Ctrl/⌘+click on an import: which specifier is under the pointer, and which
 * file of the same root it names. Not a language server: it knows relative
 * paths, `package.json` `imports` (`#lib/…`) and `exports` of the packages in
 * the root, `tsconfig` / `jsconfig` `paths`, and SvelteKit's `$lib`.
 */

/** A specifier in a line, with the columns to underline (1-based, `end` exclusive). */
export interface SpecifierHit {
	specifier: string;
	line: number;
	start: number;
	end: number;
}

/** What `specifierAt` needs of a document: Monaco's model fits it. */
export interface LineSource {
	getLineCount(): number;
	getLineContent(line: number): string;
}

/** A line that can name another file: an import or export, `require`, a dynamic `import()`, a CSS `@import`. */
const IMPORTING = /(^|[^\w$.])(import|export|from|require)\b|@(import|use|forward)\b/;
const QUOTED = /(['"`])([^'"`\n]+?)\1/g;
const WORD = /[\w$]+/g;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The specifier under `column` of `line`: the quoted string of an import the
 * position is in, or, on a name, the specifier of the import that brought
 * that name in (`BulkActionBar` → `./BulkActionBar`).
 */
export function specifierAt(doc: LineSource, line: number, column: number): SpecifierHit | null {
	const text = doc.getLineContent(line);
	// The keyword has to be code, not part of a string (`"not an import"`).
	if (IMPORTING.test(text.replace(QUOTED, "''"))) {
		for (const match of text.matchAll(QUOTED)) {
			const start = (match.index ?? 0) + 2;
			const end = start + match[2]!.length;
			// The quotes themselves count too.
			if (column >= start - 1 && column <= end) return { specifier: match[2]!, line, start, end };
		}
	}
	let word: { text: string; start: number; end: number } | null = null;
	for (const match of text.matchAll(WORD)) {
		const start = (match.index ?? 0) + 1;
		const end = start + match[0].length;
		if (column >= start && column <= end) {
			word = { text: match[0], start, end };
			break;
		}
	}
	if (!word || /^\d/.test(word.text)) return null;
	// Imports sit at the top and may span lines: read the head of the file as one text.
	const count = doc.getLineCount();
	const head: string[] = [];
	for (let n = 1; n <= Math.min(count, 400); n++) head.push(doc.getLineContent(n));
	const name = escape(word.text);
	const pattern = new RegExp(`(?:^|[\\n;])\\s*(?:import|export)\\b[^'"\`;]*?[\\s{,*]${name}\\b[^'"\`;]*?\\bfrom\\s*(['"])([^'"\\n]+)\\1`);
	const found = pattern.exec(head.join("\n"));
	return found ? { specifier: found[2]!, line, start: word.start, end: word.end } : null;
}

// ── Resolving ──────────────────────────────────────────────────────────────

/** Reads a file of the root as text; null when it is not there. */
export type ReadText = (path: string) => Promise<string | null>;

/** Extensions tried after a bare path, in order. */
const EXTENSIONS = [".ts", ".tsx", ".d.ts", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".svelte", ".vue", ".json", ".css", ".scss", ".less"];
/** Compiled-name imports of TypeScript sources: `./a.js` is `./a.ts` on disk. */
const SOURCE_OF: Record<string, string[]> = { ".js": [".ts", ".tsx"], ".jsx": [".tsx"], ".mjs": [".mts"], ".cjs": [".cts"] };
/** Conditions read from an `exports` / `imports` entry, in this order. */
const CONDITIONS = ["svelte", "types", "import", "browser", "module", "default", "require", "node"];

const dirname = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

/** `a/b/../c/./d` → `a/c/d`; null for a path that climbs out of the root. */
export function normalize(path: string): string | null {
	const out: string[] = [];
	for (const part of path.split("/")) {
		if (part === "" || part === ".") continue;
		if (part === "..") {
			if (out.length === 0) return null;
			out.pop();
		} else out.push(part);
	}
	return out.join("/");
}

const join = (...parts: string[]) => normalize(parts.filter(Boolean).join("/"));

/** Every directory from `dir` up to the root, innermost first (`""` is the root). */
function upwards(dir: string): string[] {
	const dirs: string[] = [];
	let at = dir;
	for (;;) {
		dirs.push(at);
		if (!at) return dirs;
		at = dirname(at);
	}
}

/** JSON with comments and trailing commas, as `tsconfig.json` is written. Null when it does not parse. */
export function parseJsonc(text: string): unknown {
	let out = "";
	let i = 0;
	while (i < text.length) {
		const ch = text[i]!;
		if (ch === '"') {
			const start = i++;
			while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
			out += text.slice(start, ++i);
		} else if (ch === "/" && text[i + 1] === "/") {
			while (i < text.length && text[i] !== "\n") i++;
		} else if (ch === "/" && text[i + 1] === "*") {
			const close = text.indexOf("*/", i + 2);
			i = close < 0 ? text.length : close + 2;
		} else {
			out += ch;
			i++;
		}
	}
	try {
		return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
	} catch {
		return null;
	}
}

/** The first path an `exports` / `imports` target gives, through nested conditions and fallback arrays. */
function target(entry: unknown): string | null {
	if (typeof entry === "string") return entry;
	if (Array.isArray(entry)) {
		for (const item of entry) {
			const found = target(item);
			if (found) return found;
		}
		return null;
	}
	if (entry && typeof entry === "object") {
		const record = entry as Record<string, unknown>;
		for (const key of [...CONDITIONS, ...Object.keys(record)]) {
			const found = key in record ? target(record[key]) : null;
			if (found) return found;
		}
	}
	return null;
}

/** Looks `key` up in a subpath map (`"#lib/*": "./src/lib/*"`); every match, most specific pattern first. */
function lookup(map: Record<string, unknown>, key: string): string[] {
	const exact = map[key] !== undefined ? target(map[key]) : null;
	if (exact) return [exact];
	const hits: { length: number; path: string }[] = [];
	for (const [pattern, value] of Object.entries(map)) {
		const star = pattern.indexOf("*");
		if (star < 0) continue;
		const before = pattern.slice(0, star);
		const after = pattern.slice(star + 1);
		if (!key.startsWith(before) || !key.endsWith(after) || key.length < before.length + after.length) continue;
		const rest = key.slice(before.length, key.length - after.length);
		const path = target(value);
		if (path) hits.push({ length: before.length, path: path.replaceAll("*", rest) });
	}
	return hits.sort((a, b) => b.length - a.length).map((hit) => hit.path);
}

interface PackageJson {
	dir: string;
	name?: string;
	imports?: Record<string, unknown>;
	exports?: unknown;
	main?: string;
	module?: string;
	svelte?: string;
}

interface TsPaths {
	/** Where `paths` are relative to. */
	base: string;
	paths: Record<string, string[]>;
}

/** Turns import specifiers into files of one root. Configuration files are read once each, on first need. */
export class ImportResolver {
	#json = new Map<string, Promise<unknown>>();
	#packages: Promise<PackageJson[]> | null = null;

	constructor(
		private readonly files: () => readonly string[],
		private readonly read: ReadText,
	) {}

	#readJson(path: string): Promise<unknown> {
		let found = this.#json.get(path);
		if (!found) {
			found = this.read(path)
				.then((text) => (text === null ? null : parseJsonc(text)))
				.catch(() => null);
			this.#json.set(path, found);
		}
		return found;
	}

	/** A file of the root that `path` names, trying extensions and `index` files. */
	#file(path: string | null, set: ReadonlySet<string>): string | null {
		if (path === null) return null;
		const clean = path.replace(/\/+$/, "");
		if (set.has(clean)) return clean;
		const dot = clean.lastIndexOf(".");
		const ext = dot > clean.lastIndexOf("/") ? clean.slice(dot) : "";
		for (const swap of SOURCE_OF[ext] ?? []) if (set.has(clean.slice(0, dot) + swap)) return clean.slice(0, dot) + swap;
		for (const add of EXTENSIONS) if (set.has(clean + add)) return clean + add;
		for (const add of EXTENSIONS) if (set.has(`${clean}/index${add}`)) return `${clean}/index${add}`;
		return null;
	}

	async #nearestPackage(from: string, set: ReadonlySet<string>, has: (pkg: PackageJson) => boolean): Promise<PackageJson | null> {
		for (const dir of upwards(dirname(from))) {
			const path = dir ? `${dir}/package.json` : "package.json";
			if (!set.has(path)) continue;
			const json = (await this.#readJson(path)) as Omit<PackageJson, "dir"> | null;
			if (json && has({ ...json, dir })) return { ...json, dir };
		}
		return null;
	}

	/** Every package of the root by its `package.json`, for bare specifiers of a monorepo's own packages. */
	#allPackages(files: readonly string[]): Promise<PackageJson[]> {
		this.#packages ??= Promise.all(
			files
				.filter((file) => (file === "package.json" || file.endsWith("/package.json")) && !file.includes("node_modules/"))
				.slice(0, 80)
				.map(async (file) => ({ ...((await this.#readJson(file)) as object | null), dir: dirname(file) }) as PackageJson),
		);
		return this.#packages;
	}

	async #tsPaths(from: string, set: ReadonlySet<string>): Promise<TsPaths | null> {
		for (const dir of upwards(dirname(from))) {
			for (const name of ["tsconfig.json", "jsconfig.json"]) {
				const path = dir ? `${dir}/${name}` : name;
				if (!set.has(path)) continue;
				const found = await this.#pathsOf(path, set, 0);
				if (found) return found;
			}
		}
		return null;
	}

	/** `compilerOptions.paths` of a config, or of the one it `extends` (relative ones only). */
	async #pathsOf(path: string, set: ReadonlySet<string>, depth: number): Promise<TsPaths | null> {
		const json = (await this.#readJson(path)) as { extends?: string | string[]; compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } } | null;
		if (!json) return null;
		const dir = dirname(path);
		const options = json.compilerOptions ?? {};
		if (options.paths) return { base: join(dir, options.baseUrl ?? ".") ?? dir, paths: options.paths };
		if (depth >= 3) return null;
		for (const parent of [json.extends ?? []].flat()) {
			if (!parent.startsWith(".")) continue;
			const next = join(dir, parent);
			const file = next && (set.has(next) ? next : set.has(`${next}.json`) ? `${next}.json` : null);
			const found = file ? await this.#pathsOf(file, set, depth + 1) : null;
			if (found) return found;
		}
		return null;
	}

	/** The file `specifier`, imported from `from`, names; null when it is not a file of this root. */
	async resolve(from: string, specifier: string): Promise<string | null> {
		const files = this.files();
		const set = new Set(files);
		const spec = specifier.replace(/[?].*$/, "").trim();
		if (!spec) return null;

		if (spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..") return this.#file(join(dirname(from), spec), set);
		if (spec.startsWith("/")) return this.#file(normalize(spec), set);

		if (spec.startsWith("#")) {
			const pkg = await this.#nearestPackage(from, set, (p) => !!p.imports);
			for (const path of pkg?.imports ? lookup(pkg.imports, spec) : []) {
				const found = this.#file(join(pkg!.dir, path), set);
				if (found) return found;
			}
		}

		const paths = await this.#tsPaths(from, set);
		for (const path of paths ? lookup(paths.paths, spec) : []) {
			const found = this.#file(join(paths!.base, path), set);
			if (found) return found;
		}

		if (spec === "$lib" || spec.startsWith("$lib/")) {
			for (const dir of upwards(dirname(from))) {
				if (!["svelte.config.js", "svelte.config.ts", "svelte.config.mjs"].some((name) => set.has(dir ? `${dir}/${name}` : name))) continue;
				return this.#file(join(dir, "src/lib", spec.slice(4)), set);
			}
		}

		// A package of the root itself (a monorepo's workspace package).
		const parts = spec.split("/");
		const name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
		const sub = spec.slice(name.length);
		if (!name || (spec.startsWith("@") && parts.length < 2)) return null;
		const pkg = (await this.#allPackages(files)).find((candidate) => candidate.name === name);
		if (!pkg) return null;
		const exports = pkg.exports;
		const map: Record<string, unknown> | null =
			exports && typeof exports === "object" && !Array.isArray(exports) && Object.keys(exports).some((key) => key.startsWith(".")) ? (exports as Record<string, unknown>) : exports !== undefined ? { ".": exports } : null;
		const candidates = map ? lookup(map, `.${sub}`) : [];
		if (!sub) candidates.push(...[pkg.svelte, pkg.module, pkg.main, "src/index", "index"].filter((path): path is string => !!path));
		else candidates.push(sub.slice(1), `src${sub}`);
		for (const path of candidates) {
			const found = this.#file(join(pkg.dir, path), set);
			if (found) return found;
		}
		return null;
	}
}
