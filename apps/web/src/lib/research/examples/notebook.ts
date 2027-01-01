/**
 * A Jupyter notebook (`.ipynb`, nbformat 4) as cells and their saved outputs, read and never run. Pure: the viewer
 * draws Markdown cells rendered (sanitised), code as code, text and errors as text, pictures as images (data URLs,
 * an SVG only as an image), and HTML outputs only in the locked sandbox. What is too big is cut, and said.
 */

export const NOTEBOOK_MAX_CELLS = 400;
export const NOTEBOOK_TEXT_MAX = 20_000;
/** An image output larger than this (base64 characters) is not drawn. */
export const NOTEBOOK_IMAGE_MAX = 4 * 1024 * 1024;

export type NotebookOutput =
	| { kind: "text"; text: string; stream?: "stdout" | "stderr" }
	| { kind: "image"; src: string; alt: string }
	| { kind: "html"; html: string }
	| { kind: "error"; name: string; text: string }
	| { kind: "skipped"; why: string };

export interface NotebookCell {
	type: "markdown" | "code" | "raw";
	source: string;
	/** The execution count it was saved with. */
	count: number | null;
	outputs: NotebookOutput[];
}

export interface Notebook {
	language: string;
	cells: NotebookCell[];
	/** Cells left out past `NOTEBOOK_MAX_CELLS`. */
	more: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** nbformat keeps text as a string or a list of lines. */
const joined = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) ? v.filter((x) => typeof x === "string").join("") : "");
const cut = (s: string, max = NOTEBOOK_TEXT_MAX): string => (s.length > max ? `${s.slice(0, max)}\n… (cut at ${max.toLocaleString("en")} characters)` : s);
/** Terminal colour codes in tracebacks. */
export const stripAnsi = (s: string): string => s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

function readData(data: Record<string, unknown>): NotebookOutput | null {
	for (const mime of IMAGE_TYPES) {
		const b64 = joined(data[mime]).replace(/\s+/g, "");
		if (!b64) continue;
		if (b64.length > NOTEBOOK_IMAGE_MAX) return { kind: "skipped", why: `A ${mime} output too large to show.` };
		if (!/^[A-Za-z0-9+/]+=*$/.test(b64)) return { kind: "skipped", why: `A ${mime} output that is not base64.` };
		return { kind: "image", src: `data:${mime};base64,${b64}`, alt: joined(data["text/plain"]).slice(0, 200) || "Output" };
	}
	const svg = joined(data["image/svg+xml"]);
	if (svg) {
		if (svg.length > NOTEBOOK_IMAGE_MAX) return { kind: "skipped", why: "An SVG output too large to show." };
		// As an image: scripts and links in an SVG do nothing there.
		return { kind: "image", src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, alt: "SVG output" };
	}
	const html = joined(data["text/html"]);
	if (html) return { kind: "html", html: cut(html, 200_000) };
	const md = joined(data["text/markdown"]);
	if (md) return { kind: "text", text: cut(md) };
	const json = data["application/json"];
	if (json !== undefined) return { kind: "text", text: cut(JSON.stringify(json, null, 2)) };
	const text = joined(data["text/plain"]);
	if (text) return { kind: "text", text: cut(text) };
	const types = Object.keys(data);
	return types.length ? { kind: "skipped", why: `An output Yard does not draw (${types.slice(0, 3).join(", ")}).` } : null;
}

function readOutput(raw: unknown): NotebookOutput | null {
	if (!isObj(raw)) return null;
	const type = raw.output_type;
	if (type === "stream") return { kind: "text", text: cut(stripAnsi(joined(raw.text))), stream: raw.name === "stderr" ? "stderr" : "stdout" };
	if (type === "error") {
		const name = `${typeof raw.ename === "string" ? raw.ename : "Error"}: ${typeof raw.evalue === "string" ? raw.evalue : ""}`.trim();
		// A traceback ends with the same "Name: value" line: drop it, the name is shown above.
		const lines = stripAnsi(Array.isArray(raw.traceback) ? raw.traceback.filter((l) => typeof l === "string").join("\n") : "").split("\n");
		while (lines.length && (!lines.at(-1)!.trim() || lines.at(-1)!.trim() === name)) lines.pop();
		return { kind: "error", name, text: cut(lines.join("\n")) };
	}
	if ((type === "display_data" || type === "execute_result") && isObj(raw.data)) return readData(raw.data);
	return null;
}

export type NotebookResult = { ok: true; notebook: Notebook } | { ok: false; error: string };

export function parseNotebook(text: string): NotebookResult {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (err) {
		return { ok: false, error: `It is not JSON: ${(err as Error).message}` };
	}
	if (!isObj(raw) || !Array.isArray(raw.cells)) return { ok: false, error: "It has no cells: not a Jupyter notebook (nbformat 4)." };
	const meta = isObj(raw.metadata) ? raw.metadata : {};
	const info = isObj(meta.language_info) ? meta.language_info : {};
	const kernel = isObj(meta.kernelspec) ? meta.kernelspec : {};
	const language = typeof info.name === "string" ? info.name : typeof kernel.language === "string" ? kernel.language : "python";
	const cells = raw.cells.slice(0, NOTEBOOK_MAX_CELLS).flatMap((c): NotebookCell[] => {
		if (!isObj(c)) return [];
		const type = c.cell_type === "markdown" || c.cell_type === "raw" ? c.cell_type : c.cell_type === "code" ? "code" : null;
		if (!type) return [];
		const outputs = type === "code" && Array.isArray(c.outputs) ? c.outputs.map(readOutput).filter((o): o is NotebookOutput => !!o) : [];
		return [{ type, source: cut(joined(c.source)), count: typeof c.execution_count === "number" ? c.execution_count : null, outputs }];
	});
	return { ok: true, notebook: { language, cells, more: Math.max(0, raw.cells.length - NOTEBOOK_MAX_CELLS) } };
}

/** A code cell's file name for the highlighter: `cell.py`, `cell.r`, `cell.jl`. */
export function cellFileName(language: string): string {
	const l = language.toLowerCase();
	const ext = l === "python" ? "py" : l === "r" ? "r" : l === "julia" ? "jl" : l === "javascript" ? "js" : l === "typescript" ? "ts" : l === "rust" ? "rs" : l === "scala" ? "scala" : l === "bash" || l === "sh" ? "sh" : "py";
	return `cell.${ext}`;
}
