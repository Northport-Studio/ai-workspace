/**
 * A doc as a PDF (plan A33): the exported Markdown is rendered to a print page (markdown-it, raw HTML and pictures
 * off, so the page loads nothing) and printed by Chromium, headless, in the project's box. There is no pandoc or TeX
 * in the box; Chromium is (docker/box/Dockerfile). The page and the PDF are files under the runtime directory for the
 * length of the call only.
 */
import { escapeHtml } from "@yard/shared";
import { randomBytes } from "node:crypto";
import { createMarkdown } from "@yard/shared/markdown";
import { mathMarkdown } from "@yard/shared/math";
import { runtimeDir } from "../fs/layout.ts";
import { ensureDir, type Owner, removePath, statPath } from "../fs/ops.ts";
import { safeReadCapped, safeWrite } from "../fs/safe.ts";
import { RpcError } from "../rpc.ts";

const PDF_MAX_BYTES = 64 * 1024 * 1024;

// Math (`$…$`, `$$…$$`) as MathML, which Chromium draws itself: the page still loads no stylesheet or font.
const md = mathMarkdown(createMarkdown({ linkify: true, images: false }), "mathml");

/** Black on white, the reading face, laid out for A4 paper; the same page the web app prints. */
export const PRINT_CSS = `
@page { size: A4; margin: 18mm 16mm; }
:root { color-scheme: light; }
html, body { margin: 0; background: white; color: black; }
body { font: 11pt/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; overflow-wrap: anywhere; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.2em 0 0.45em; break-after: avoid; }
h1 { font-size: 20pt; } h2 { font-size: 15pt; } h3 { font-size: 12.5pt; } h4, h5, h6 { font-size: 11pt; }
body > :first-child { margin-top: 0; font-size: 22pt; }
p, ul, ol, pre, blockquote, table { margin: 0 0 0.75em; }
ul, ol { padding-left: 1.4em; }
li > p { margin: 0; }
a { color: inherit; text-decoration: underline; }
code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 9.5pt; }
:not(pre) > code { background: rgb(0 0 0 / 0.06); border-radius: 3px; padding: 0.05em 0.3em; }
pre { background: rgb(0 0 0 / 0.04); border: 1px solid rgb(0 0 0 / 0.15); border-radius: 4px; padding: 8px 10px; white-space: pre-wrap; break-inside: avoid; }
blockquote { border-left: 3px solid rgb(0 0 0 / 0.25); margin-left: 0; padding-left: 12px; color: rgb(0 0 0 / 0.7); }
hr { border: none; border-top: 1px solid rgb(0 0 0 / 0.2); margin: 1.2em 0; }
table { border-collapse: collapse; width: 100%; }
tr { break-inside: avoid; }
th, td { border: 1px solid rgb(0 0 0 / 0.2); padding: 4px 8px; text-align: left; vertical-align: top; }
th { background: rgb(0 0 0 / 0.05); }
math { font-size: 1.1em; }
.math-block { margin: 0 0 0.75em; text-align: center; overflow-x: auto; break-inside: avoid; }
`;

/** The page Chromium prints for a doc's exported Markdown. */
export function printPage(markdown: string, title: string): string {
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escapeHtml(title)}</title><style>${PRINT_CSS}</style></head><body>${md.render(markdown)}</body></html>`;
}

/** The command: paths as the box sees them. No header or footer (the date and file URL Chromium would print). */
export const chromiumArgv = (page: string, pdf: string, profile: string): string[] => [
	"chromium",
	"--headless",
	"--no-sandbox",
	"--disable-gpu",
	"--disable-extensions",
	"--no-first-run",
	`--user-data-dir=${profile}`,
	"--no-pdf-header-footer",
	"--print-to-pdf-no-header",
	`--print-to-pdf=${pdf}`,
	`file://${page}`,
];

export interface PdfDeps {
	/** Runs `argv` in the box; the exit code, or null when the tool is not there. */
	run: (argv: string[]) => Promise<number | null>;
	/** A path under the home as the box sees it. */
	boxPath: (rel: string) => string;
}

export async function markdownToPdf(home: string, owner: Owner, markdown: string, title: string, deps: PdfDeps): Promise<Buffer> {
	const dir = `${runtimeDir(home)}/export`;
	ensureDir(home, dir, owner);
	const id = `.yard-tmp-${randomBytes(8).toString("hex")}`;
	const page = `${dir}/${id}.html`;
	const pdf = `${dir}/${id}.pdf`;
	const profile = `${dir}/${id}-profile`;
	try {
		safeWrite(home, page, printPage(markdown, title));
		ensureDir(home, profile, owner);
		const code = await deps.run(chromiumArgv(deps.boxPath(page), deps.boxPath(pdf), deps.boxPath(profile)));
		if (code === null) throw new RpcError("tool_missing", "Chromium is not in this project's box");
		if (code !== 0 || !statPath(home, pdf)) throw new RpcError("export_failed", "the PDF could not be made");
		return safeReadCapped(home, pdf, PDF_MAX_BYTES).data;
	} finally {
		for (const path of [page, pdf, profile]) if (statPath(home, path)) removePath(home, path);
	}
}
