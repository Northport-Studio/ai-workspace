/**
 * The languages the review digest compares by structure: a file extension → a tree-sitter grammar and a symbol
 * query. Adding a language is one entry here, its `.wasm` under `grammars/` and its query under `queries/`
 * (`grammars/README.md` says where each grammar comes from). A file of any other language is read as lines.
 *
 * Grammars load lazily, once per process, and parse inside WebAssembly: the text they read comes from a repository
 * the box can change, and the parser has no access to anything but that text.
 */
import { Language, Parser, Query } from "web-tree-sitter";
import runtimeWasm from "web-tree-sitter/tree-sitter.wasm" with { type: "file" };
import goWasm from "./grammars/tree-sitter-go.wasm" with { type: "file" };
import hclWasm from "./grammars/tree-sitter-hcl.wasm" with { type: "file" };
import javascriptWasm from "./grammars/tree-sitter-javascript.wasm" with { type: "file" };
import jsonWasm from "./grammars/tree-sitter-json.wasm" with { type: "file" };
import pythonWasm from "./grammars/tree-sitter-python.wasm" with { type: "file" };
import rustWasm from "./grammars/tree-sitter-rust.wasm" with { type: "file" };
import sqlWasm from "./grammars/tree-sitter-sql.wasm" with { type: "file" };
import tomlWasm from "./grammars/tree-sitter-toml.wasm" with { type: "file" };
import tsxWasm from "./grammars/tree-sitter-tsx.wasm" with { type: "file" };
import typescriptWasm from "./grammars/tree-sitter-typescript.wasm" with { type: "file" };
import yamlWasm from "./grammars/tree-sitter-yaml.wasm" with { type: "file" };
import goQuery from "./queries/go.scm" with { type: "text" };
import hclQuery from "./queries/hcl.scm" with { type: "text" };
import javascriptQuery from "./queries/javascript.scm" with { type: "text" };
import jsonQuery from "./queries/json.scm" with { type: "text" };
import pythonQuery from "./queries/python.scm" with { type: "text" };
import rustQuery from "./queries/rust.scm" with { type: "text" };
import sqlQuery from "./queries/sql.scm" with { type: "text" };
import tomlQuery from "./queries/toml.scm" with { type: "text" };
import typescriptQuery from "./queries/typescript.scm" with { type: "text" };
import yamlQuery from "./queries/yaml.scm" with { type: "text" };

export interface LanguageEntry {
	/** Shown to the reviewer: "TypeScript, structure". */
	name: string;
	/** Lower-case extensions with the dot, or whole file names. */
	match: RegExp;
	wasm: string;
	query: string;
	/** Node types that are comments: ignored when two bodies are compared. */
	comments: string[];
	/** Where a symbol's own name is not enough to tell callers: config keys and SQL statements are never called. */
	callable: boolean;
}

export const LANGUAGES: LanguageEntry[] = [
	{ name: "TypeScript", match: /\.(ts|mts|cts)$/, wasm: typescriptWasm, query: typescriptQuery, comments: ["comment"], callable: true },
	{ name: "TSX", match: /\.tsx$/, wasm: tsxWasm, query: typescriptQuery, comments: ["comment"], callable: true },
	{ name: "JavaScript", match: /\.(js|mjs|cjs|jsx)$/, wasm: javascriptWasm, query: javascriptQuery, comments: ["comment"], callable: true },
	{ name: "Rust", match: /\.rs$/, wasm: rustWasm, query: rustQuery, comments: ["line_comment", "block_comment"], callable: true },
	{ name: "Go", match: /\.go$/, wasm: goWasm, query: goQuery, comments: ["comment"], callable: true },
	{ name: "Python", match: /\.(py|pyi)$/, wasm: pythonWasm, query: pythonQuery, comments: ["comment"], callable: true },
	{ name: "HCL", match: /\.(tf|hcl|tfvars)$/, wasm: hclWasm, query: hclQuery, comments: ["comment"], callable: false },
	{ name: "SQL", match: /\.sql$/, wasm: sqlWasm, query: sqlQuery, comments: ["comment", "marginalia"], callable: false },
	{ name: "JSON", match: /\.(json|jsonc)$/, wasm: jsonWasm, query: jsonQuery, comments: ["comment"], callable: false },
	{ name: "YAML", match: /\.(ya?ml)$/, wasm: yamlWasm, query: yamlQuery, comments: ["comment"], callable: false },
	{ name: "TOML", match: /\.toml$/, wasm: tomlWasm, query: tomlQuery, comments: ["comment"], callable: false },
];

/** The entry for a path, or null when it has no grammar. `.d.ts` files count as TypeScript. */
export function languageFor(path: string): LanguageEntry | null {
	const lower = path.toLowerCase();
	return LANGUAGES.find((l) => l.match.test(lower)) ?? null;
}

export interface LoadedLanguage {
	entry: LanguageEntry;
	parser: Parser;
	query: Query;
}

let runtime: Promise<void> | null = null;
const loaded = new Map<string, Promise<LoadedLanguage>>();

async function bytes(path: string): Promise<Uint8Array> {
	return new Uint8Array(await Bun.file(path).arrayBuffer());
}

/** The parser and query for an entry, loaded once. */
export function load(entry: LanguageEntry): Promise<LoadedLanguage> {
	let promise = loaded.get(entry.name);
	if (!promise) {
		promise = (async () => {
			runtime ??= (async () => {
				const wasmBinary = await bytes(runtimeWasm);
				await Parser.init({ wasmBinary, locateFile: () => runtimeWasm } as object);
			})();
			await runtime;
			const language = await Language.load(await bytes(entry.wasm));
			const parser = new Parser();
			parser.setLanguage(language);
			return { entry, parser, query: new Query(language, entry.query) };
		})();
		promise.catch(() => loaded.delete(entry.name));
		loaded.set(entry.name, promise);
	}
	return promise;
}
