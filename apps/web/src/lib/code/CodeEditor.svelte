<script lang="ts">
	/*
	 * A Monaco editor for one file. Stateless about the file: the text comes in
	 * as `value`, edits go out through `onchange`. Monaco itself is loaded the
	 * first time an editor is shown.
	 */
	import { onMount, untrack } from "svelte";
	import { Spinner } from "@yard/shared/ui";
	import type { Monaco, MonacoTheme } from "./monaco.ts";

	interface Props {
		value: string;
		/** Identifies the file: a new path gets a fresh document (undo history, cursor) and its language. */
		path: string;
		/** A line to scroll to and put the caret on (1-based), when the file was opened from a `path:line` link. */
		line?: number;
		readOnly?: boolean;
		theme?: MonacoTheme;
		onchange: (value: string) => void;
		/** ⌘/Ctrl+S inside the editor. */
		onsave?: () => void;
	}

	let { value, path, line, readOnly = false, theme = "paper", onchange, onsave }: Props = $props();

	type Editor = ReturnType<Monaco["editor"]["create"]>;

	let host = $state<HTMLDivElement>();
	let api = $state.raw<{ monaco: Monaco; themeName: (theme: MonacoTheme) => string; languageOverride: (path: string) => string | undefined } | null>(null);
	let editor = $state.raw<Editor | null>(null);
	let failed = $state(false);
	/** Set while the editor's text is being replaced from `value`, so that is not reported as an edit. */
	let applying = false;

	onMount(() => {
		let disposed = false;
		let created: Editor | null = null;
		void import("./monaco.ts").then(
			(module) => {
				if (disposed || !host) return;
				module.defineThemes();
				created = module.monaco.editor.create(host, {
					model: null,
					theme: module.themeName(theme),
					readOnly,
					readOnlyMessage: { value: "This file is read-only here." },
					automaticLayout: true,
					fontFamily: module.monoFont(),
					fontSize: 12.5,
					lineHeight: 22,
					minimap: { enabled: false },
					scrollBeyondLastLine: false,
					padding: { top: 12, bottom: 12 },
					lineNumbersMinChars: 3,
					renderLineHighlight: "line",
					overviewRulerLanes: 0,
					overviewRulerBorder: false,
					hideCursorInOverviewRuler: true,
					fixedOverflowWidgets: true,
					tabSize: 2,
					scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
				});
				created.onDidChangeModelContent(() => {
					if (!applying && created) onchange(created.getValue());
				});
				created.addCommand(module.monaco.KeyMod.CtrlCmd | module.monaco.KeyCode.KeyS, () => onsave?.());
				// Monaco measures the font when it starts; the design's mono font may arrive after that.
				void document.fonts.ready.then(() => !disposed && module.monaco.editor.remeasureFonts());
				api = module;
				editor = created;
			},
			() => (failed = true),
		);
		return () => {
			disposed = true;
			const model = created?.getModel();
			created?.dispose();
			model?.dispose();
		};
	});

	// One document per path.
	$effect(() => {
		const current = editor;
		const loaded = api;
		const file = path;
		if (!current || !loaded) return;
		const uri = loaded.monaco.Uri.from({ scheme: "yard", path: `/${file}` });
		loaded.monaco.editor.getModel(uri)?.dispose();
		// The text is only this document's starting point: later changes to `value` go through the effect below.
		const model = loaded.monaco.editor.createModel(
			untrack(() => value),
			loaded.languageOverride(file),
			uri,
		);
		const previous = current.getModel();
		current.setModel(model);
		previous?.dispose();
	});

	// Text that changed outside the editor (loaded again, reverted) replaces what it shows.
	$effect(() => {
		const model = editor?.getModel();
		const next = value;
		if (!model || model.getValue() === next) return;
		applying = true;
		model.setValue(next);
		applying = false;
	});

	// After the two above: the document it scrolls is the one they just set.
	$effect(() => {
		const current = editor;
		const at = line;
		void path;
		if (!current || !at) return;
		const last = current.getModel()?.getLineCount() ?? 1;
		const target = Math.min(Math.max(1, at), last);
		current.setPosition({ lineNumber: target, column: 1 });
		current.revealLineInCenter(target);
	});

	$effect(() => editor?.updateOptions({ readOnly }));
	$effect(() => {
		if (editor && api) api.monaco.editor.setTheme(api.themeName(theme));
	});
</script>

<div class="relative min-h-0 min-w-0 flex-1" data-code-editor data-ready={editor ? "true" : "false"}>
	<div bind:this={host} class="absolute inset-0"></div>
	{#if failed}
		<div class="absolute inset-0 grid place-items-center p-[20px] text-center text-[12.5px] text-paper-red">The editor could not be loaded. Check your connection and reload the page.</div>
	{:else if !editor}
		<div class="absolute inset-0 grid place-items-center"><Spinner size={16} /></div>
	{/if}
</div>
