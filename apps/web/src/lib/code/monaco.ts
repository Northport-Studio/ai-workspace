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
 * A design token as the `#rrggbb[aa]` Monaco wants. Tokens are written in
 * several notations (hex, rgba, oklch), so the browser resolves them: the
 * colour is painted on one pixel and read back. `alpha` scales its opacity.
 */
function token(name: string, alpha = 1): string {
	probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
	const value = getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();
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

/** Token colours shared by both themes; `pick` chooses the token name for the surface. */
function rules(pick: (paper: string, dark: string) => string): monaco.editor.ITokenThemeRule[] {
	const color = (paper: string, dark: string) => token(pick(paper, dark)).slice(1, 7);
	return [
		{ token: "comment", foreground: color("ink-5", "fg-6"), fontStyle: "italic" },
		{ token: "keyword", foreground: color("paper-accent", "accent-text") },
		{ token: "string", foreground: color("paper-green", "green") },
		{ token: "regexp", foreground: color("paper-green", "green") },
		{ token: "number", foreground: color("paper-amber", "amber") },
		{ token: "constant", foreground: color("paper-amber", "amber") },
		{ token: "type", foreground: color("paper-accent", "accent-link") },
		{ token: "tag", foreground: color("paper-red", "red-text") },
		{ token: "metatag", foreground: color("paper-red", "red-text") },
		{ token: "attribute.name", foreground: color("paper-amber", "amber") },
		{ token: "attribute.value", foreground: color("paper-green", "green") },
		{ token: "delimiter", foreground: color("ink-4", "fg-4") },
		{ token: "identifier", foreground: color("ink", "fg") },
	];
}

/**
 * Defines the two Yard themes from the design tokens as they are right now:
 * `yard-paper` (paper surface, used by the file workbench) and `yard-dark`
 * (dark surfaces). Safe to call again; later calls redefine them.
 */
export function defineThemes(): void {
	monaco.editor.defineTheme("yard-paper", {
		// Paper follows the theme: a dark sheet takes Monaco's dark base, a light one its light base.
		base: isDark(token("paper")) ? "vs-dark" : "vs",
		inherit: true,
		rules: rules((paper) => paper),
		colors: {
			"editor.background": token("paper-white"),
			"editor.foreground": token("ink"),
			"editorLineNumber.foreground": token("ink-5"),
			"editorLineNumber.activeForeground": token("ink-3"),
			"editorCursor.foreground": token("paper-accent"),
			"editor.selectionBackground": token("accent", 0.28),
			"editor.inactiveSelectionBackground": token("accent", 0.14),
			"editor.lineHighlightBackground": token("paper"),
			"editor.lineHighlightBorder": token("paper"),
			"editorIndentGuide.background1": token("paper-line"),
			"editorIndentGuide.activeBackground1": token("paper-check"),
			"editorWhitespace.foreground": token("paper-check"),
			"editorBracketMatch.background": token("paper-selected"),
			"editorBracketMatch.border": token("paper-check"),
			"editorWidget.background": token("paper"),
			"editorWidget.border": token("paper-line-2"),
			"editorGutter.background": token("paper-white"),
			"scrollbarSlider.background": token("ink-5", 0.3),
			"scrollbarSlider.hoverBackground": token("ink-5", 0.45),
			"scrollbarSlider.activeBackground": token("ink-5", 0.6),
			"editorOverviewRuler.border": token("paper-line"),
			"inputValidation.infoBackground": token("paper"),
			"inputValidation.infoBorder": token("paper-check"),
			"inputValidation.infoForeground": token("ink-3"),
			focusBorder: token("paper-accent"),
		},
	});
	monaco.editor.defineTheme("yard-dark", {
		base: "vs-dark",
		inherit: true,
		rules: rules((_paper, dark) => dark),
		colors: {
			"editor.background": token("surface"),
			"editor.foreground": token("fg-2"),
			"editorLineNumber.foreground": token("fg-8"),
			"editorLineNumber.activeForeground": token("fg-4"),
			"editorCursor.foreground": token("accent"),
			"editor.selectionBackground": token("accent", 0.3),
			"editor.inactiveSelectionBackground": token("accent", 0.15),
			"editor.lineHighlightBackground": token("surface-3"),
			"editor.lineHighlightBorder": token("surface-3"),
			"editorIndentGuide.background1": token("line"),
			"editorIndentGuide.activeBackground1": token("line-strong"),
			"editorWhitespace.foreground": token("fg-8"),
			"editorBracketMatch.background": token("hover-3"),
			"editorBracketMatch.border": token("line-strong"),
			"editorWidget.background": token("surface-4"),
			"editorWidget.border": token("line-3"),
			"editorGutter.background": token("surface"),
			"scrollbarSlider.background": token("fg", 0.14),
			"scrollbarSlider.hoverBackground": token("fg", 0.22),
			"scrollbarSlider.activeBackground": token("fg", 0.3),
			"editorOverviewRuler.border": token("line"),
			"inputValidation.infoBackground": token("surface-4"),
			"inputValidation.infoBorder": token("line-strong"),
			"inputValidation.infoForeground": token("fg-2"),
			focusBorder: token("accent"),
		},
	});
}

export const themeName = (theme: MonacoTheme): string => (theme === "paper" ? "yard-paper" : "yard-dark");

/** The mono font of the design, as the editor option wants it. */
export const monoFont = (): string => getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() || "monospace";

export { monaco };
