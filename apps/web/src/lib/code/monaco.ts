/**
 * Monaco, set up for Yard. Import this module with `await import(...)` only:
 * it pulls in the editor, its language services and their web workers, none
 * of which belong in the initial bundle.
 */
import "monaco-editor/esm/vs/editor/editor.all.js";
import "monaco-editor/esm/vs/basic-languages/monaco.contribution";
import "monaco-editor/esm/vs/language/css/monaco.contribution";
import "monaco-editor/esm/vs/language/html/monaco.contribution";
import "monaco-editor/esm/vs/language/json/monaco.contribution";
import "monaco-editor/esm/vs/language/typescript/monaco.contribution";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import CssWorker from "monaco-editor/esm/vs/language/css/css.worker?worker";
import HtmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker";
import JsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import TsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";
import { specifierAt, type SpecifierHit } from "./navigation.ts";

export type Monaco = typeof monaco;
export type MonacoTheme = "paper" | "dark";

const WORKERS: Record<string, new () => Worker> = {
	json: JsonWorker,
	css: CssWorker,
	scss: CssWorker,
	less: CssWorker,
	html: HtmlWorker,
	handlebars: HtmlWorker,
	razor: HtmlWorker,
	typescript: TsWorker,
	javascript: TsWorker,
};

(globalThis as { MonacoEnvironment?: monaco.Environment }).MonacoEnvironment = {
	getWorker: (_id, label) => new (WORKERS[label] ?? EditorWorker)(),
};

// Disposing an editor while it is still working (leaving the page mid-load) makes Monaco reject that
// work with a "Canceled" error nobody is waiting for. It is not a failure; keep it out of the console.
if (typeof window !== "undefined") {
	window.addEventListener("unhandledrejection", (event) => {
		if ((event.reason as { name?: string } | null)?.name === "Canceled") event.preventDefault();
	});
}

// Files are edited one at a time, out of their project: imports cannot be resolved, so only syntax is checked.
for (const defaults of [monaco.languages.typescript.typescriptDefaults, monaco.languages.typescript.javascriptDefaults]) {
	defaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
	defaults.setCompilerOptions({
		target: monaco.languages.typescript.ScriptTarget.ESNext,
		module: monaco.languages.typescript.ModuleKind.ESNext,
		jsx: monaco.languages.typescript.JsxEmit.Preserve,
		allowNonTsExtensions: true,
		allowJs: true,
	});
	// A file alone cannot see its imports, so the language service's own "go to definition" has nothing useful to
	// say about them; ⌘/Ctrl+click on an import is ours (below), and two answers would open a peek list instead.
	defaults.setModeConfiguration({ ...defaults.modeConfiguration, definitions: false });
}

// ── ⌘/Ctrl+click on an import ─────────────────────────────────────────────
//
// Monaco keeps language providers for the whole page, so this is set up once here, and each editor puts the
// handler for its own document in `navigators`. The definition provider only marks the specifier (that is what
// draws the underline under the pointer while ⌘/Ctrl is held); following it is the editor's business, because the
// target file has no document yet: the opener below takes the "go to" before Monaco looks for one.

const navigators = new Map<string, (hit: SpecifierHit) => void>();

/** ⌘/Ctrl+click (or F12) on an import in the document `uri` calls `go`. Returns the teardown. */
export function onNavigate(uri: monaco.Uri, go: (hit: SpecifierHit) => void): () => void {
	const key = uri.toString();
	navigators.set(key, go);
	return () => {
		if (navigators.get(key) === go) navigators.delete(key);
	};
}

for (const language of ["typescript", "javascript", "html", "css", "scss", "less"]) {
	monaco.languages.registerDefinitionProvider(language, {
		provideDefinition(model, position) {
			if (!navigators.has(model.uri.toString())) return null;
			const hit = specifierAt(model, position.lineNumber, position.column);
			if (!hit) return null;
			const range = new monaco.Range(hit.line, hit.start, hit.line, hit.end);
			return [{ uri: model.uri, range, originSelectionRange: range }];
		},
	});
}

monaco.editor.registerEditorOpener({
	openCodeEditor(source, resource, at) {
		const go = navigators.get(resource.toString());
		const model = source.getModel();
		if (!go || !at || !model || model.uri.toString() !== resource.toString()) return false;
		const line = "lineNumber" in at ? at.lineNumber : at.startLineNumber;
		const column = "column" in at ? at.column : at.startColumn;
		const hit = specifierAt(model, line, column);
		if (!hit) return false;
		go(hit);
		return true;
	},
});

/** Languages Monaco does not know by extension, shown with the closest grammar it has. */
const LANGUAGE_BY_EXTENSION: Record<string, string> = { svelte: "html", vue: "html", toml: "ini", jsonc: "json", mts: "typescript", cts: "typescript" };

export function languageOverride(path: string): string | undefined {
	return LANGUAGE_BY_EXTENSION[path.slice(path.lastIndexOf(".") + 1).toLowerCase()];
}

let probe: CanvasRenderingContext2D | null = null;

/**
 * A theme variable (`--bg`, `--text-muted`, `--code-keyword`, …) as the `#rrggbb[aa]` Monaco wants. The
 * browser resolves it: the colour is painted on one pixel and read back. `alpha` scales its opacity.
 */
function token(name: string, alpha = 1): string {
	probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
	const value = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
	if (!probe || !value) return "#808080";
	probe.clearRect(0, 0, 1, 1);
	probe.fillStyle = value;
	probe.fillRect(0, 0, 1, 1);
	const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
	const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
	const opacity = ((a ?? 255) / 255) * alpha;
	return `#${hex(r ?? 0)}${hex(g ?? 0)}${hex(b ?? 0)}${opacity < 1 ? hex(opacity * 255) : ""}`;
}

/** A `#rrggbb` colour that light text reads on. */
function isDark(hex: string): boolean {
	const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
	return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0) < 0.5;
}

function rules(): monaco.editor.ITokenThemeRule[] {
	const color = (name: string) => token(name).slice(1, 7);
	return [
		{ token: "comment", foreground: color("code-comment"), fontStyle: "italic" },
		{ token: "keyword", foreground: color("code-keyword") },
		{ token: "string", foreground: color("code-string") },
		{ token: "regexp", foreground: color("code-string") },
		{ token: "number", foreground: color("code-number") },
		{ token: "constant", foreground: color("code-number") },
		{ token: "type", foreground: color("code-title") },
		{ token: "tag", foreground: color("code-tag") },
		{ token: "metatag", foreground: color("code-tag") },
		{ token: "attribute.name", foreground: color("code-number") },
		{ token: "attribute.value", foreground: color("code-string") },
		{ token: "delimiter", foreground: color("text-muted") },
		{ token: "identifier", foreground: color("text") },
	];
}

/**
 * Defines the Yard theme from the theme variables as they are right now: light or dark, whichever is shown.
 * Safe to call again; the editor calls it when the theme changes.
 */
export function defineThemes(): void {
	monaco.editor.defineTheme("yard", {
		base: isDark(token("bg")) ? "vs-dark" : "vs",
		inherit: true,
		rules: rules(),
		colors: {
			"editor.background": token("surface"),
			"editor.foreground": token("text"),
			"editorLineNumber.foreground": token("text-muted"),
			// The last line's number (after the final newline) is dimmed by default, below 4.5:1: the same muted text instead.
			"editorLineNumber.dimmedForeground": token("text-muted"),
			"editorLineNumber.activeForeground": token("text"),
			"editorCursor.foreground": token("accent"),
			"editor.selectionBackground": token("accent", 0.25),
			"editor.inactiveSelectionBackground": token("accent", 0.12),
			"editor.lineHighlightBackground": token("bg-subtle"),
			"editor.lineHighlightBorder": token("bg-subtle"),
			"editorIndentGuide.background1": token("line"),
			"editorIndentGuide.activeBackground1": token("line-strong"),
			"editorWhitespace.foreground": token("line-strong"),
			"editorBracketMatch.background": token("surface-active"),
			"editorBracketMatch.border": token("line-strong"),
			"editorWidget.background": token("surface"),
			"editorWidget.border": token("line-strong"),
			"editorGutter.background": token("surface"),
			"scrollbarSlider.background": token("text-muted", 0.25),
			"scrollbarSlider.hoverBackground": token("text-muted", 0.4),
			"scrollbarSlider.activeBackground": token("text-muted", 0.55),
			"editorOverviewRuler.border": token("line"),
			"inputValidation.infoBackground": token("surface"),
			"inputValidation.infoBorder": token("line-strong"),
			"inputValidation.infoForeground": token("text"),
			focusBorder: token("focus"),
		},
	});
}

/** Both surfaces use the one theme; it follows light and dark. */
export const themeName = (_theme: MonacoTheme): string => "yard";

/** The mono font of the design, as the editor option wants it. */
export const monoFont = (): string => getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() || "monospace";

export { monaco };
