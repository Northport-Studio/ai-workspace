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
import { MONACO_THEMES, type ShownTheme } from "@yard/shared/ui/editor-themes.ts";
import { specifierAt, type SpecifierHit } from "./navigation.ts";

export type Monaco = typeof monaco;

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
	// Inline types where the file alone can tell them: a variable's, a parameter's, a function's return.
	defaults.setInlayHintsOptions({ includeInlayVariableTypeHints: true, includeInlayFunctionLikeReturnTypeHints: true, includeInlayParameterNameHints: "literals", includeInlayPropertyDeclarationTypeHints: true });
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

/**
 * Defines Pane's two editor themes (`@yard/pane/themes/monaco-{light,dark}.json`). Safe to call again. The last
 * line's number (after the final newline) is dimmed by default, below 4.5:1: it takes the other numbers' colour.
 */
export function defineThemes(): void {
	for (const shown of ["light", "dark"] as const) {
		const { base, inherit, rules, colors } = MONACO_THEMES[shown];
		const numbers = colors["editorLineNumber.foreground"];
		monaco.editor.defineTheme(themeName(shown), { base, inherit, rules, colors: numbers ? { ...colors, "editorLineNumber.dimmedForeground": numbers } : colors });
	}
}

/** The editor theme for the light or dark shown on the page. */
export const themeName = (shown: ShownTheme): string => `pane-${shown}`;

/** The mono font of the design, as the editor option wants it. */
export const monoFont = (): string => getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() || "monospace";

export { monaco };
