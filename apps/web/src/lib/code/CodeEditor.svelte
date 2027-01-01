<script lang="ts" module>
	/** Each editor gets its own documents: two editors on the same path (the explorer over the Files view) must not share one. */
	let editors = 0;
</script>

<script lang="ts">
	/*
	 * A Monaco editor for one file. Stateless about the file: the text comes in
	 * as `value`, edits go out through `onchange`. Monaco itself is loaded the
	 * first time an editor is shown. ⌘/Ctrl+F is Monaco's own find; ⌘/Ctrl+P,
	 * ⌘/Ctrl+Shift+F and ⌘/Ctrl+click on an import are handed to the owner.
	 */
	import { onMount, untrack } from "svelte";
	import { followAppearance, shownTheme } from "./code-editor-theme.svelte.ts";
	import { Spinner } from "@yard/shared/ui";
	import { freshLoad } from "#lib/stale-reload.ts";
	import type { Monaco } from "./monaco.ts";
	import type { SpecifierHit } from "./navigation.ts";

	/** Lines `from`–`to`, 1-based and inclusive. */
	export interface LineRange {
		from: number;
		to: number;
	}

	interface Props {
		value: string;
		/** Identifies the file: a new path gets a fresh document (undo history, cursor) and its language. */
		path: string;
		/** A line to scroll to and put the caret on (1-based), and the text found there to mark. A new object scrolls again. */
		reveal?: { line: number; query?: string } | null;
		readOnly?: boolean;
		onchange?: (value: string) => void;
		/** ⌘/Ctrl+S inside the editor. */
		onsave?: () => void;
		/** The lines picked, shown as a selection. Follows `onselectionchange`; set it to move or drop the selection. */
		selection?: LineRange | null;
		/** The lines the selection covers changed: null when nothing is selected. */
		onselectionchange?: (range: LineRange | null) => void;
		/** Lines to mark (highlights of a repo block). */
		marked?: LineRange[];
		/** ⌘/Ctrl+click (or F12) on an import specifier, or a name an import brought in. */
		onnavigate?: (hit: SpecifierHit) => void;
		/** ⌘/Ctrl+P inside the editor. */
		onquickopen?: () => void;
		/** ⌘/Ctrl+Shift+F inside the editor, with the selected text. */
		onsearch?: (selected: string) => void;
		/** What Monaco found wrong in the document (syntax), each time that changes: the Problems panel's editor rows. */
		onmarkers?: (markers: EditorMarker[]) => void;
		/** Opt in (Raw): the minimap at the right edge. Off by default. */
		minimap?: boolean;
		/** Opt in (Raw): lines (1-based) edited since the file was read, marked in the gutter. */
		changed?: number[];
		/** Opt in (Raw): where the caret is, each time it moves. */
		oncursor?: (at: { line: number; col: number }) => void;
		/** Opt in (Code): ⌘/Ctrl+J, "Ask about selection", with the lines picked and their text (the caret's line when none are). */
		onask?: (picked: LineRange & { text: string }) => void;
	}

	/** One of Monaco's markers, in the words of the Problems panel. */
	export interface EditorMarker {
		line: number;
		col: number;
		severity: "error" | "warning" | "info";
		message: string;
	}

	let { value, path, reveal = null, readOnly = false, onchange, onsave, selection = null, onselectionchange, marked = [], onnavigate, onquickopen, onsearch, onmarkers, minimap = false, changed = [], oncursor, onask }: Props = $props();

	type Editor = ReturnType<Monaco["editor"]["create"]>;
	type Api = typeof import("./monaco.ts");

	const id = ++editors;
	let host = $state<HTMLDivElement>(); // ui-state: the element the editor is mounted in
	let api = $state.raw<Api | null>(null); // ui-state: the editor library, once loaded
	let editor = $state.raw<Editor | null>(null); // ui-state: the editor widget mounted here
	/** The document on screen; replaced per path. */
	let model = $state.raw<ReturnType<Monaco["editor"]["createModel"]> | null>(null); // ui-state: the widget's model of the text it is given
	let failed = $state(false); // ui-state: the editor library failed to load
	/** Set while the editor's text is being replaced from `value`, so that is not reported as an edit. */
	let applying = false;
	/** Set while the selection is being set from `selection`, so that is not reported back. */
	let selecting = false;

	/** The whole lines a selection covers; a selection that ends at the start of a line leaves that line out. */
	function linesOf(range: { startLineNumber: number; endLineNumber: number; endColumn: number; isEmpty(): boolean }): LineRange | null {
		if (range.isEmpty()) return null;
		const to = range.endColumn === 1 && range.endLineNumber > range.startLineNumber ? range.endLineNumber - 1 : range.endLineNumber;
		return { from: range.startLineNumber, to };
	}

	onMount(() => {
		let disposed = false;
		let created: Editor | null = null;
		void freshLoad(() => import("./monaco.ts"))().then(
			(module) => {
				if (disposed || !host) return;
				module.defineThemes();
				created = module.monaco.editor.create(host, {
					model: null,
					theme: module.themeName(shownTheme()),
					readOnly,
					readOnlyMessage: { value: "This file is read-only here." },
					automaticLayout: true,
					fontFamily: module.monoFont(),
					fontSize: 14,
					lineHeight: 22,
					minimap: { enabled: untrack(() => minimap), renderCharacters: false, maxColumn: 80 },
					scrollBeyondLastLine: false,
					padding: { top: 12, bottom: 12 },
					lineNumbersMinChars: 3,
					renderLineHighlight: "line",
					overviewRulerLanes: 0,
					overviewRulerBorder: false,
					hideCursorInOverviewRuler: true,
					fixedOverflowWidgets: true,
					tabSize: 2,
					// TypeScript's types of variables and returns, shown inline (`monaco.ts` asks the worker for them).
					inlayHints: { enabled: "on", fontSize: 12 },
					scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
					// ⌘/Ctrl+click lands on the specifier itself before it is followed: that must not open "references".
					gotoLocation: { alternativeDefinitionCommand: "" },
				});
				created.onDidChangeModelContent(() => {
					if (!applying && created) onchange?.(created.getValue());
				});
				created.onDidChangeCursorSelection((event) => {
					// A new document or new text resets the caret: that is not the person picking lines.
					if (selecting || event.source === "modelChange" || event.reason === module.monaco.editor.CursorChangeReason.ContentFlush) return;
					onselectionchange?.(linesOf(event.selection));
				});
				created.onDidChangeCursorPosition((event) => oncursor?.({ line: event.position.lineNumber, col: event.position.column }));
				const { KeyMod, KeyCode } = module.monaco;
				created.addCommand(KeyMod.CtrlCmd | KeyCode.KeyS, () => onsave?.());
				// Actions, not commands: an action belongs to this editor, a command to whichever editor came last.
				created.addAction({ id: "yard.quickOpen", label: "Go to File…", keybindings: [KeyMod.CtrlCmd | KeyCode.KeyP], run: () => onquickopen?.() });
				created.addAction({
					id: "yard.searchFiles",
					label: "Search in Files",
					keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyF],
					run: (current) => {
						const picked = current.getSelection();
						const text = picked && !picked.isEmpty() && picked.startLineNumber === picked.endLineNumber ? (current.getModel()?.getValueInRange(picked) ?? "") : "";
						onsearch?.(text);
					},
				});
				created.addAction({
					id: "yard.askSelection",
					label: "Ask about Selection",
					keybindings: [KeyMod.CtrlCmd | KeyCode.KeyJ],
					run: (current) => {
						const doc = current.getModel();
						const picked = current.getSelection();
						if (!doc || !picked || !onask) return;
						const lines = linesOf(picked) ?? { from: picked.startLineNumber, to: picked.startLineNumber };
						onask({ ...lines, text: doc.getValueInRange(new module.monaco.Range(lines.from, 1, lines.to, doc.getLineMaxColumn(lines.to))) });
					},
				});
				// Monaco measures the font when it starts; the design's mono font may arrive after that.
				void document.fonts.ready.then(() => !disposed && module.monaco.editor.remeasureFonts());
				api = module;
				editor = created;
			},
			() => (failed = true),
		);
		return () => {
			disposed = true;
			const current = created?.getModel();
			created?.dispose();
			current?.dispose();
		};
	});

	// One document per path.
	$effect(() => {
		const current = editor;
		const loaded = api;
		const file = path;
		if (!current || !loaded) return;
		const uri = loaded.monaco.Uri.from({ scheme: "yard", authority: `e${id}`, path: `/${file}` });
		loaded.monaco.editor.getModel(uri)?.dispose();
		// The text is only this document's starting point: later changes to `value` go through the effect below.
		const next = loaded.monaco.editor.createModel(
			untrack(() => value),
			loaded.languageOverride(file),
			uri,
		);
		const previous = current.getModel();
		current.setModel(next);
		previous?.dispose();
		model = next;
	});

	// Text that changed outside the editor (loaded again, reverted) replaces what it shows.
	$effect(() => {
		const current = model;
		const next = value;
		if (!current || current.isDisposed() || current.getValue() === next) return;
		applying = true;
		current.setValue(next);
		applying = false;
	});

	// ⌘/Ctrl+click on an import in this document.
	$effect(() => {
		const current = model;
		const loaded = api;
		if (!current || !loaded || !onnavigate) return;
		return loaded.onNavigate(current.uri, (hit) => onnavigate?.(hit));
	});

	// The document's markers, for the Problems panel.
	$effect(() => {
		const current = model;
		const loaded = api;
		if (!current || !loaded || !onmarkers) return;
		const { MarkerSeverity } = loaded.monaco;
		const report = () => {
			if (current.isDisposed()) return;
			const found = loaded.monaco.editor.getModelMarkers({ resource: current.uri });
			onmarkers?.(found.map((m) => ({ line: m.startLineNumber, col: m.startColumn, message: m.message, severity: m.severity === MarkerSeverity.Error ? "error" : m.severity === MarkerSeverity.Warning ? "warning" : "info" })));
		};
		report();
		const sub = loaded.monaco.editor.onDidChangeMarkers((uris) => uris.some((uri) => uri.toString() === current.uri.toString()) && report());
		return () => sub.dispose();
	});

	// After the document is set: the one it scrolls is the one just loaded.
	let found: ReturnType<Editor["createDecorationsCollection"]> | null = null;
	$effect(() => {
		const current = editor;
		const loaded = api;
		const at = reveal;
		void model;
		if (!current || !loaded) return;
		found ??= current.createDecorationsCollection();
		found.clear();
		if (!at) return;
		const doc = current.getModel();
		const last = doc?.getLineCount() ?? 1;
		const target = Math.min(Math.max(1, at.line), last);
		const text = doc?.getLineContent(target) ?? "";
		const column = at.query ? text.toLowerCase().indexOf(at.query.toLowerCase()) + 1 : 0;
		// Moving the caret there is not a pick of lines: the picked lines, if any, are set after this.
		selecting = true;
		current.setPosition({ lineNumber: target, column: Math.max(1, column) });
		selecting = false;
		current.revealLineInCenter(target);
		if (column > 0 && at.query) found.set([{ range: new loaded.monaco.Range(target, column, target, column + at.query.length), options: { inlineClassName: "yard-code-found" } }]);
	});

	// The picked lines, set from outside (a highlight was opened, or the pick was used up).
	$effect(() => {
		const current = editor;
		const loaded = api;
		const wanted = selection;
		void model;
		if (!current || !loaded) return;
		untrack(() => {
			const now = current.getSelection();
			const have = now ? linesOf(now) : null;
			if (have?.from === wanted?.from && have?.to === wanted?.to) return;
			selecting = true;
			if (wanted) {
				const last = current.getModel()?.getLineCount() ?? 1;
				const to = Math.min(wanted.to, last);
				current.setSelection(new loaded.monaco.Selection(Math.min(wanted.from, last), 1, to, current.getModel()?.getLineMaxColumn(to) ?? 1));
				current.revealLinesInCenterIfOutsideViewport(wanted.from, to);
			} else if (now) current.setPosition(now.getStartPosition());
			selecting = false;
		});
	});

	// Highlighted lines.
	let marks: ReturnType<Editor["createDecorationsCollection"]> | null = null;
	$effect(() => {
		const current = editor;
		const loaded = api;
		const ranges = marked;
		void model;
		if (!current || !loaded) return;
		marks ??= current.createDecorationsCollection();
		marks.set(ranges.map((range) => ({ range: new loaded.monaco.Range(range.from, 1, range.to, 1), options: { isWholeLine: true, className: "yard-code-marked", linesDecorationsClassName: "yard-code-marked-gutter" } })));
	});

	// Edited lines, marked in the gutter (Raw opts in).
	let edits: ReturnType<Editor["createDecorationsCollection"]> | null = null;
	$effect(() => {
		const current = editor;
		const loaded = api;
		const lines = changed;
		void model;
		if (!current || !loaded) return;
		edits ??= current.createDecorationsCollection();
		edits.set(lines.map((line) => ({ range: new loaded.monaco.Range(line, 1, line, 1), options: { isWholeLine: true, linesDecorationsClassName: "yard-code-changed-gutter" } })));
	});

	$effect(() => editor?.updateOptions({ readOnly }));
	$effect(() => {
		const on = minimap;
		editor?.updateOptions({ minimap: { enabled: on } });
	});
	// Light or dark changed: the editor takes Pane's other theme.
	followAppearance(() => api, () => editor);
</script>

<div class="relative min-h-0 min-w-0 flex-1" data-code-editor data-ready={editor ? "true" : "false"}>
	<div bind:this={host} class="absolute inset-0"></div>
	{#if failed}
		<div class="absolute inset-0 grid place-items-center p-[20px] text-center text-(length:--text-sm)/(--lh) text-danger-text">The editor could not be loaded. Check your connection and reload the page.</div>
	{:else if !editor}
		<div class="absolute inset-0 grid place-items-center"><Spinner size={16} /></div>
	{/if}
</div>

<style>
	/* Monaco draws decorations in its own DOM, outside this component's scope. */
	:global(.yard-code-found) {
		border-radius: var(--radius-control);
		background: color-mix(in srgb, var(--warn) 38%, transparent);
	}
	:global(.yard-code-marked) {
		background: color-mix(in srgb, var(--accent) 12%, transparent);
	}
	:global(.yard-code-changed-gutter) {
		margin-left: 3px;
		width: 3px !important;
		background: var(--accent);
	}
	:global(.yard-code-marked-gutter) {
		margin-left: 3px;
		width: 3px !important;
		background: var(--accent-text);
	}
</style>
