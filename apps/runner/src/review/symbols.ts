/**
 * The symbols of one side of a file, from its tree: functions, methods, classes, exported consts, routes, HCL blocks,
 * SQL statements and config keys, nested as they are in the file. Each symbol's own text leaves out its children
 * (a class without its methods), so a change is reported at the deepest symbol it touched. The rest of the file
 * (imports, top-level statements) is one more symbol, `(top level)`.
 */
import { createHash } from "node:crypto";
import type { Node } from "web-tree-sitter";
import type { LoadedLanguage } from "./languages.ts";

export interface Sym {
	path: string;
	kind: string;
	/** Qualified by its parents: `Router.get`, `variable.cluster_name`, `compilerOptions.strict`. */
	name: string;
	/** The last part of the name: what callers write. */
	short: string;
	exported: boolean;
	startLine: number;
	endLine: number;
	/** The symbol's lines without its children, which are listed apart. */
	ownLines: string[];
	/** Its tokens without comments and whitespace: two symbols with equal tokens do the same. */
	tokens: string[];
	/** The same with every occurrence of its own name replaced: equal across a rename. */
	bodyHash: string;
	/** Of `tokens`. */
	tokenHash: string;
	/** Of the comments it holds. */
	commentHash: string;
	/** Of its own lines as written. */
	textHash: string;
	/** The parameter list as written, for a function: what "default parameter added" compares. */
	params: string | null;
	children: Sym[];
}

export interface ParsedFile {
	symbols: Sym[];
	/** True when the parser had to recover from errors: the file is then read as lines. */
	error: boolean;
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);
const MAX_SYMBOLS = 5000;

interface Found {
	node: Node;
	kind: string;
	name: string;
	exported: boolean;
}

/** The node a definition really spans: an `export` around it, a Python decorator above it. */
function outer(node: Node): { node: Node; exported: boolean } {
	const parent = node.parent;
	if (parent?.type === "export_statement") return { node: parent, exported: true };
	if (parent?.type === "decorated_definition") return { node: parent, exported: false };
	return { node, exported: false };
}

function unquote(s: string): string {
	return s.replace(/^["'`]|["'`]$/g, "");
}

/** Names that the query cannot give on its own. */
function nameOf(entry: string, kind: string, node: Node, nameNode: Node | undefined, method: string | undefined): string {
	// Hono's `app.route("/v1", sub)` mounts a router; the others answer a method.
	if (kind === "route") return `${method === "route" ? "mount" : (method ?? "").toUpperCase()} ${nameNode?.text ?? ""}`.trim();
	if (entry === "Rust" && kind === "impl") {
		const trait = node.childForFieldName("trait");
		const type = node.childForFieldName("type");
		return trait ? `${trait.text} for ${type?.text ?? ""}` : (type?.text ?? "impl");
	}
	if (entry === "Go" && kind === "method") {
		const receiver = node.childForFieldName("receiver")?.text ?? "";
		const type = receiver.replace(/[()*]/g, " ").trim().split(/\s+/).pop() ?? "";
		return type ? `${type}.${nameNode?.text ?? ""}` : (nameNode?.text ?? "");
	}
	if (entry === "HCL" && kind === "block") {
		const [type, ...labels] = node.namedChildren.filter((c): c is Node => !!c && (c.type === "string_lit" || c.type === "identifier")).map((c) => unquote(c.text));
		return labels.join(".") || type || "block";
	}
	if (entry === "SQL") {
		const statement = node.namedChildren[0];
		const ref = statement?.descendantsOfType("object_reference")[0];
		const what = (statement?.type ?? "statement").replace(/_/g, " ");
		return ref ? `${what} ${ref.text.replace(/[`"]/g, "")}` : what;
	}
	return unquote(nameNode?.text ?? "");
}

function kindOf(entry: string, kind: string, node: Node): string {
	if (entry === "HCL" && kind === "block") return node.namedChildren[0]?.text ?? "block";
	if (entry === "SQL") return "statement";
	if (kind === "const") {
		// `const f = () => …` is a function.
		const declarator = node.descendantsOfType("variable_declarator")[0];
		const value = declarator?.childForFieldName("value");
		if (value && (value.type === "arrow_function" || value.type === "function_expression" || value.type === "function")) return "function";
	}
	return kind;
}

/** Parses one side of a file and lists its symbols. */
export function parseSymbols(lang: LoadedLanguage, path: string, text: string): ParsedFile {
	const tree = lang.parser.parse(text);
	if (!tree) return { symbols: [], error: true };
	try {
		const root = tree.rootNode;
		const error = root.hasError;
		const found = new Map<number, Found>();
		for (const match of lang.query.matches(root)) {
			const def = match.captures.find((c) => c.name.startsWith("definition."));
			if (!def) continue;
			const nameNode = match.captures.find((c) => c.name === "name")?.node;
			const method = match.captures.find((c) => c.name === "method")?.node.text;
			const rawKind = def.name.slice("definition.".length);
			const { node, exported } = outer(def.node);
			if (found.has(node.id)) continue;
			const name = nameOf(lang.entry.name, rawKind, def.node, nameNode ?? undefined, method);
			if (!name) continue;
			found.set(node.id, { node, kind: kindOf(lang.entry.name, rawKind, def.node), name, exported: exported || /^export\b/.test(node.text) });
			if (found.size > MAX_SYMBOLS) break;
		}
		const lines = text.replace(/\r\n?/g, "\n").split("\n");
		const sorted = [...found.values()].sort((a, b) => a.node.startIndex - b.node.startIndex || b.node.endIndex - a.node.endIndex);
		// Nest by range.
		type Pending = Found & { children: Pending[] };
		const top: Pending[] = [];
		const stack: Pending[] = [];
		for (const f of sorted) {
			const item: Pending = { ...f, children: [] };
			while (stack.length && stack[stack.length - 1]!.node.endIndex <= f.node.startIndex) stack.pop();
			(stack.length ? stack[stack.length - 1]!.children : top).push(item);
			stack.push(item);
		}
		const comments = new Set(lang.entry.comments);
		const build = (p: Pending, prefix: string): Sym => {
			const name = prefix ? `${prefix}.${p.name}` : p.name;
			const children = p.children.map((c) => build(c, name));
			return finish(p.node, p.kind, name, p.name, p.exported, p.children.map((c) => c.node), children);
		};
		const finish = (node: Node, kind: string, name: string, short: string, exported: boolean, childNodes: Node[], children: Sym[]): Sym => {
			const startLine = node.startPosition.row;
			const endLine = node.endPosition.row;
			const own: string[] = [];
			const childRows = childNodes.map((c) => [c.startPosition.row, c.endPosition.row, c] as const);
			for (let row = startLine; row <= endLine; row++) {
				const child = childRows.find(([s, e]) => row >= s && row <= e);
				if (child) {
					if (row === child[0]) own.push(`… ${children[childRows.indexOf(child)]!.kind} ${children[childRows.indexOf(child)]!.short}`);
					continue;
				}
				own.push(lines[row] ?? "");
			}
			const tokens: string[] = [];
			const commentText: string[] = [];
			const childIds = new Set(childNodes.map((c) => c.id));
			const walk = (n: Node) => {
				if (childIds.has(n.id)) {
					tokens.push(`⟨${n.type}⟩`);
					return;
				}
				if (comments.has(n.type)) {
					commentText.push(n.text);
					return;
				}
				if (n.childCount === 0) {
					if (n.text) tokens.push(n.text);
					return;
				}
				for (const c of n.children) if (c) walk(c);
			};
			walk(node);
			const params = node.descendantsOfType(["formal_parameters", "parameters", "parameter_list"])[0];
			return {
				path,
				kind,
				name,
				short: short.split(".").pop() ?? short,
				exported,
				startLine: startLine + 1,
				endLine: endLine + 1,
				ownLines: own,
				tokens,
				bodyHash: hash(tokens.map((t) => (t === short ? "⟨name⟩" : t)).join(" ")),
				tokenHash: hash(tokens.join(" ")),
				commentHash: hash(commentText.join("\n")),
				textHash: hash(own.join("\n")),
				params: params && params.startIndex - node.startIndex < 400 ? params.text : null,
				children,
			};
		};
		const symbols = top.map((p) => build(p, ""));
		const topLevel = finish(root, "module", "(top level)", "(top level)", false, top.map((p) => p.node), symbols);
		return { symbols: [topLevel, ...symbols], error };
	} finally {
		tree.delete();
	}
}

/** Every symbol of a file, parents before their children. The `(top level)` symbol comes first. */
export function flatten(symbols: Sym[]): Sym[] {
	const out: Sym[] = [];
	const go = (s: Sym) => {
		out.push(s);
		for (const c of s.children) go(c);
	};
	for (const s of symbols) {
		out.push(s);
		if (s.kind !== "module") for (const c of s.children) go(c);
	}
	return out;
}
