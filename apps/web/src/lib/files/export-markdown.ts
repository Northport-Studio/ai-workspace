/**
 * Exporting what a Markdown view shows (a doc, a note, a Markdown file, a project's report): its text as a `.md`
 * file, or the page as a PDF. The PDF is the browser's own: the rendered Markdown is printed from a hidden frame,
 * so the print dialog opens with "Save as PDF", the text stays text, and nothing is sent anywhere.
 */
import { escapeHtml } from "@yard/shared";
import { referencesAsText } from "@yard/shared/doc";
import { renderMarkdown } from "#lib/chat/markdown.ts";

/** A file name for `title`: what a file system takes, without the extension, never empty. */
export function exportName(title: string): string {
	const name = title
		.replace(/\.(md|markdown|mdx)$/i, "")
		.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 120);
	return name || "Untitled";
}

/** The whole of a file whose preview holds only its head, read from its address. Throws when it cannot be read. */
export async function readWholeFile(url: string): Promise<string> {
	const res = await fetch(url, { credentials: "include" });
	if (!res.ok) throw new Error(`The file could not be read (${res.status}).`);
	return res.text();
}

/** Saves `text` as `<title>.md`. */
export function saveMarkdown(text: string, title: string): void {
	const url = URL.createObjectURL(new Blob([text.endsWith("\n") ? text : `${text}\n`], { type: "text/markdown;charset=utf-8" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = `${exportName(title)}.md`;
	link.rel = "noopener";
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/*
 * The printed page: black on white whatever the app's theme, the reading face, and the parts of the app's
 * Markdown (pictures, galleries, tables in their scroll box) laid out for paper.
 */
const PRINT_CSS = `
@page { margin: 18mm 16mm; }
:root { color-scheme: light; }
html, body { margin: 0; background: white; color: black; }
body { font: 11pt/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; overflow-wrap: anywhere; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.2em 0 0.45em; break-after: avoid; }
h1 { font-size: 20pt; } h2 { font-size: 15pt; } h3 { font-size: 12.5pt; } h4, h5, h6 { font-size: 11pt; }
body > :first-child, .export-title + * { margin-top: 0; }
.export-title { font-size: 22pt; margin: 0 0 0.8em; }
p, ul, ol, pre, blockquote, table, figure { margin: 0 0 0.75em; }
ul, ol { padding-left: 1.4em; }
li > p { margin: 0; }
a { color: inherit; text-decoration: underline; }
code, pre, kbd { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 9.5pt; }
:not(pre) > code { background: rgb(0 0 0 / 0.06); border-radius: 3px; padding: 0.05em 0.3em; }
pre { background: rgb(0 0 0 / 0.04); border: 1px solid rgb(0 0 0 / 0.15); border-radius: 4px; padding: 8px 10px; white-space: pre-wrap; break-inside: avoid; }
blockquote { border-left: 3px solid rgb(0 0 0 / 0.25); margin-left: 0; padding-left: 12px; color: rgb(0 0 0 / 0.7); }
hr { border: none; border-top: 1px solid rgb(0 0 0 / 0.2); margin: 1.2em 0; }
table { border-collapse: collapse; width: 100%; break-inside: auto; }
tr { break-inside: avoid; }
th, td { border: 1px solid rgb(0 0 0 / 0.2); padding: 4px 8px; text-align: left; vertical-align: top; }
th { background: rgb(0 0 0 / 0.05); }
.md-table { overflow: visible !important; }
img, video { max-width: 100%; height: auto; break-inside: avoid; }
a:has(> img) { text-decoration: none; }
input[type="checkbox"] { margin: 0 0.4em 0 0; }
button, [data-chat-image-more], [data-schema-toggle] { display: none !important; }
math { font-size: 1.1em; }
.math-block { margin: 0 0 0.75em; text-align: center; overflow-x: auto; break-inside: avoid; }
`;

/** The page that is printed: `html` (Markdown already rendered and sanitised), under `heading` when there is one. */
export function printDocument(html: string, title: string, heading?: string): string {
	const top = heading ? `<h1 class="export-title">${escapeHtml(heading)}</h1>` : "";
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(exportName(title))}</title><style>${PRINT_CSS}</style></head><body>${top}${html}</body></html>`;
}

/** Waits until the pictures of `doc` have loaded or failed, at most `ms`. */
function pictures(doc: Document, ms: number): Promise<void> {
	const pending = [...doc.images].filter((img) => !img.complete);
	if (!pending.length) return Promise.resolve();
	const settled = (img: HTMLImageElement) =>
		new Promise<void>((done) => {
			img.addEventListener("load", () => done(), { once: true });
			img.addEventListener("error", () => done(), { once: true });
		});
	return Promise.race([Promise.all(pending.map(settled)).then(() => undefined), new Promise<void>((done) => setTimeout(done, ms))]);
}

/**
 * Opens the print dialog on `html` (rendered, sanitised Markdown) alone, to save it as `<title>.pdf`. The frame is
 * sandboxed without scripts; it is taken away once the dialog is closed.
 */
export async function printMarkdown(html: string, title: string, heading?: string): Promise<void> {
	const frame = document.createElement("iframe");
	frame.setAttribute("sandbox", "allow-same-origin allow-modals");
	frame.setAttribute("aria-hidden", "true");
	frame.tabIndex = -1;
	frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
	const ready = new Promise<void>((done) => frame.addEventListener("load", () => done(), { once: true }));
	frame.srcdoc = printDocument(html, title, heading);
	document.body.append(frame);
	await ready;
	const view = frame.contentWindow;
	if (!view) return void frame.remove();
	await pictures(view.document, 5000);
	// The browser names the PDF after the page's title: the app's own while the dialog is open.
	const before = document.title;
	document.title = exportName(title);
	const done = () => {
		document.title = before;
		frame.remove();
	};
	view.addEventListener("afterprint", done, { once: true });
	view.focus();
	view.print();
	// `print()` blocks until the dialog closes in most browsers; where it does not, `afterprint` has cleaned up or will.
	setTimeout(() => frame.isConnected && done(), 60_000);
}

/**
 * A note's Markdown as the printed page's HTML, its math (`$…$`, `$$…$$`) drawn as a doc's PDF draws it: as MathML,
 * which the browser draws itself, so the page needs no stylesheet or font. KaTeX is loaded only when there is math.
 */
export async function notePrintHtml(text: string, workspaceUrl?: (path: string) => string | null): Promise<string> {
	if (!text.includes("$")) return renderMarkdown(text, { workspaceUrl });
	const { renderMath } = await import("@yard/shared/math");
	return renderMarkdown(text, { workspaceUrl, math: (latex, display) => renderMath(latex, { display, output: "mathml" }).html });
}

/**
 * A doc or a note, exported: its Markdown with Yard's references (`[[block:…]](label)`) written as their labels, so
 * it reads the same outside Yard. Its title heads the PDF.
 */
export function exportNote(markdown: string, title: string, as: "markdown" | "pdf"): void {
	const text = referencesAsText(markdown);
	if (as === "markdown") saveMarkdown(text, title);
	else void notePrintHtml(text).then((html) => printMarkdown(html, title));
}
