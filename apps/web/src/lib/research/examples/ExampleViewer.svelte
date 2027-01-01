<script lang="ts">
	/*
	 * The example viewer (Research, `[scope]/docs/research/examples/[example]`): the doc's examples on the left, the
	 * stage in the middle, the inspector on the right; on a phone the stage alone, with the list and the inspector in
	 * sheets. Every example opens: the manifest's `viewer` and its entry file choose the stage (viewer-choice.ts) — the
	 * three.js viewport for models and the 3D kinds, the locked sandbox for a page or a custom playground, a mod's
	 * viewer (the `research.example` slot), or the files viewer for the rest (tables, JSON, notebooks, pictures, PDFs,
	 * Markdown, code, and a fallback with Open and Download).
	 *
	 * Stateless: the route gives the examples (manifest + file URLs), says which is open, and reads files for it
	 * (`readText` for text, `readUrl` for a URL the browser can load: pictures, media, PDFs) — the viewer asks only for
	 * the files it shows. Models load in the viewport by their URLs. The person's params, and what a playground
	 * reported, are kept per example while the viewer is open.
	 */
	import type { Snippet } from "svelte";
	import { PHONE_BELOW } from "@yard/shared/ui/breakpoints.ts";
	import { BottomSheet, EmptyState, Icon } from "@yard/shared/ui";
	import ExampleInspector from "./ExampleInspector.svelte";
	import FilesStage from "./FilesStage.svelte";
	import SourceView from "./SourceView.svelte";
	import Stage3D from "./Stage3D.svelte";
	import WebSandbox from "./WebSandbox.svelte";
	import { entryOf, kindIcon, kindLabel, listLine, variantsOf, type ExampleFile, type ExampleView } from "./manifest.ts";
	import { defaultValues, labelOf, paramsToControls, type ParamValue, type ParamValues } from "./params.ts";
	import { applyPlaygroundMessage, EMPTY_PLAYGROUND, type PlaygroundState } from "./playground.ts";
	import { resolveSource, sideParams, textsNeeded, type Resolved } from "./sources.ts";
	import type { SceneBuilder, SideParams } from "./stage.ts";
	import { chooseViewer, fileFormat, TEXT_FORMATS, URL_FORMATS, type ModViewer } from "./viewer-choice.ts";

	interface Props {
		/** The examples of this research doc. */
		examples: ExampleView[];
		/** Others from the library, linked from this doc. */
		library?: ExampleView[];
		/** The open example's id. */
		current: string;
		onselect: (id: string) => void;
		/** Reads a text file of the open example (its URL's body); files with `text` are not asked for. */
		readText?: (file: ExampleFile, example: ExampleView) => Promise<string>;
		/** Scenes made in code, by entry path (fixtures, built-in demos). */
		builders?: Record<string, SceneBuilder>;
		/** "Ask agent for an example". */
		onask?: () => void;
		/** Buttons by the title (open the doc, share). */
		actions?: Snippet;
		/**
		 * A URL the browser can load a file from (a blob URL of its bytes, with its type), for pictures, media and PDFs.
		 * Files whose `url` is already a `data:` or `blob:` URL are not asked for.
		 */
		readUrl?: (file: ExampleFile, example: ExampleView) => Promise<string>;
		fileHref?: (path: string, example: ExampleView) => string | undefined;
		/** The example's folder in Files ("Open in Files"). */
		filesHref?: (example: ExampleView) => string | undefined;
		/** Mods' viewers on (views in the `research.example` slot), with what each says it draws. */
		mods?: ModViewer[];
		/** Draws a mod's viewer (the route's SlotHost): its key, the file it is for (null: the whole example). */
		modView?: Snippet<[string, string | null, ExampleView]>;
		/** Draw it as on a phone whatever its width (a phone mock); otherwise it goes by its own width. */
		phone?: boolean;
	}

	let { examples, library = [], current, onselect, readText, readUrl, builders = {}, onask, actions, fileHref, filesHref, mods = [], modView, phone }: Props = $props();

	let width = $state(0); // ui-state: the viewer's width, for the phone layout
	let values = $state<Record<string, ParamValues>>({}); // ui-state: the person's params per example while it is open
	let texts = $state<Record<string, Record<string, string>>>({}); // ui-state: text files read for each example, by path
	let failed = $state<Record<string, string>>({}); // ui-state: text files that could not be read, why
	let shaderErrors = $state<string[]>([]); // ui-state: the open shader's compile errors
	let chosen = $state<Record<string, string>>({}); // ui-state: the web variant whose source shows, per example
	let sheet = $state<"list" | "inspector" | null>(null); // ui-state: which sheet is open on a phone
	let urls = $state<Record<string, Record<string, string>>>({}); // ui-state: loadable URLs made for each example's files, by path
	let viewing = $state<Record<string, string>>({}); // ui-state: the file the person picked to show, per example
	let live = $state<Record<string, PlaygroundState>>({}); // ui-state: what each example's playground reported while open

	const narrow = $derived(phone ?? (width > 0 && width < PHONE_BELOW));
	/** Too narrow for three columns: the list goes over the stage, as a row. */
	const mid = $derived(!narrow && width > 0 && width < 1180);
	const example = $derived(examples.find((e) => e.id === current) ?? library.find((e) => e.id === current));
	const manifest = $derived(example?.manifest);
	const variants = $derived(manifest ? variantsOf(manifest) : []);
	const vals = $derived(example && manifest ? defaultValues(manifest.params, values[example.id]) : {});
	const controls = $derived(manifest ? paramsToControls(manifest.params, vals) : []);
	const read = $derived(example ? { ...Object.fromEntries(example.files.flatMap((f) => (f.text !== undefined ? [[f.path, f.text]] : []))), ...(texts[example.id] ?? {}) } : {});
	const paths = $derived(example ? example.files.map((f) => f.path).filter((p) => p !== "example.json") : []);
	const choice = $derived(example && manifest ? chooseViewer({ manifest, paths, mods: modView ? mods : [], built: variants.some((v) => !!builders[entryOf(manifest, v)]) }) : null);
	/** A file the person picked in the inspector: the files viewer shows it, over the chosen viewer. */
	const picked = $derived(example ? (viewing[example.id] ?? null) : null);
	const filesOpen = $derived(choice?.viewer === "files" || !!picked);
	const shownFile = $derived(picked ?? (choice?.viewer === "files" ? choice.file : null));
	const three = $derived(!filesOpen && choice?.viewer === "three");
	const web = $derived(!filesOpen && choice?.viewer === "web");
	const modKey = $derived(!filesOpen && choice?.viewer === "mod" ? choice.key : null);
	/** A page that is not a `web` example: a custom playground, drawn at the desktop width. */
	const playground = $derived(web && manifest?.kind !== "web");
	const shownVariants = $derived(three ? variants.slice(0, 2) : variants);
	const pick = $derived(example ? (chosen[example.id] ?? variants[0]?.id ?? "") : "");

	const sources = $derived.by(() => {
		const out: Record<string, Resolved> = {};
		if (!example || !manifest || !three) return out;
		for (const v of shownVariants) out[v.id] = resolveSource(manifest, v, example.files, read, builders);
		return out;
	});
	const sideOf = $derived.by(() => {
		const out: Record<string, SideParams> = {};
		if (!manifest) return out;
		for (const v of variants) out[v.id] = sideParams(manifest.params, vals, variants.length > 1 ? v : undefined);
		return out;
	});
	const webParams = $derived(Object.fromEntries(Object.entries(sideOf).map(([id, s]) => [id, s.values])));

	/** The files the stage needs as text, and the open web variant's for its source. */
	const needed = $derived.by(() => {
		if (!example || !manifest) return [] as string[];
		const paths = new Set<string>();
		if (three || web) for (const v of shownVariants) for (const p of textsNeeded(manifest, v, example.files)) paths.add(p);
		if (filesOpen && shownFile && TEXT_FORMATS.includes(fileFormat(shownFile))) {
			paths.add(shownFile);
			// A page in the files viewer: its css and js, to inline.
			if (fileFormat(shownFile) === "html") for (const p of textsNeeded({ ...manifest, entry: shownFile, variants: [] }, undefined, example.files)) paths.add(p);
		}
		return [...paths];
	});

	/** The open example's loadable URLs: its `data:`/`blob:` file URLs, and those the route made. */
	const loadable = $derived.by(() => {
		if (!example) return {} as Record<string, string>;
		const out: Record<string, string> = {};
		for (const f of example.files) if (f.url && /^(data|blob):/.test(f.url)) out[f.path] = f.url;
		return { ...out, ...(urls[example.id] ?? {}) };
	});
	// Ask the route for a URL of the file the files viewer shows (a picture, media, a PDF; a file with no preview, to
	// download), once each.
	$effect(() => {
		const e = example;
		const path = filesOpen ? shownFile : null;
		if (!e || !path || !readUrl || loadable[path] !== undefined) return;
		const format = fileFormat(path);
		if ((!URL_FORMATS.includes(format) && format !== "other") || format === "model") return;
		const key = `${e.id}\n${path}`;
		const file = e.files.find((f) => f.path === path);
		if (!file || asked.has(key)) return;
		asked.add(key);
		readUrl(file, e).then(
			(url) => (urls = { ...urls, [e.id]: { ...(urls[e.id] ?? {}), [path]: url } }),
			(err: unknown) => (failed = { ...failed, [key]: (err as Error)?.message || "It could not be read." }),
		);
	});
	/** The open example's files that could not be read, by path. */
	const failedHere = $derived.by(() => {
		if (!example) return {} as Record<string, string>;
		const prefix = `${example.id}\n`;
		return Object.fromEntries(Object.entries(failed).flatMap(([k, why]) => (k.startsWith(prefix) ? [[k.slice(prefix.length), why]] : [])));
	});
	const onmessage = (variant: string, data: unknown) => {
		if (!example) return;
		const id = example.id;
		const next = applyPlaygroundMessage(live[id] ?? EMPTY_PLAYGROUND, data, variants.length > 1 ? variant : undefined);
		if (next !== live[id]) live = { ...live, [id]: next };
	};

	// Ask the route for the text files the open example needs, once each.
	const asked = new Set<string>();
	$effect(() => {
		const e = example;
		if (!e || !readText) return;
		for (const path of needed) {
			const key = `${e.id}\n${path}`;
			if (read[path] !== undefined || asked.has(key)) continue;
			const file = e.files.find((f) => f.path === path);
			if (!file) continue;
			asked.add(key);
			readText(file, e).then(
				(text) => (texts = { ...texts, [e.id]: { ...(texts[e.id] ?? {}), [path]: text } }),
				(err: unknown) => (failed = { ...failed, [key]: (err as Error)?.message || "It could not be read." }),
			);
		}
	});

	// The files viewer says per file what could not be read; the viewport and the sandbox need all of theirs.
	const unread = $derived(example && (three || web) ? needed.filter((p) => read[p] === undefined && (failed[`${example.id}\n${p}`] || !readText || !example.files.some((f) => f.path === p))) : []);

	function setParam(key: string, value: ParamValue) {
		if (!example) return;
		values = { ...values, [example.id]: { ...(values[example.id] ?? {}), [key]: value } };
	}
	function select(id: string) {
		sheet = null;
		shaderErrors = [];
		if (id !== current) onselect(id);
	}

	/** What a variant holds fixed: `Forward+ sets pipeline forward; Deferred sets pipeline deferred.` */
	const paramNote = $derived(
		variants.length > 1 && variants.some((v) => v.params && Object.keys(v.params).length)
			? variants
					.filter((v) => v.params && Object.keys(v.params).length)
					.map((v) => `${v.label} sets ${Object.entries(v.params!).map(([k, x]) => `${manifest?.params.find((p) => p.key === k)?.label ?? labelOf(k).toLowerCase()} ${x}`).join(", ")}`)
					.join("; ") + "."
			: undefined,
	);
	const sandbox = $derived(
		web
			? playground
				? "A playground in a locked frame: no network, no cookies or storage, scripts can't reach Yard. It may report figures and log lines, shown under Live."
				: "Runs in a locked frame: no network, no cookies or storage, scripts can't reach Yard."
			: three
				? "Draws in this tab with WebGL, from the example's own files; nothing it loads runs as code."
				: modKey
					? "Drawn by a mod's viewer, in the mod's own frame."
					: filesOpen
						? "Files are shown, never run: a notebook as saved, an SVG as a picture. A page runs only in a locked frame."
						: undefined,
	);
	const VIEWER_LABEL = { three: "the 3D viewport", web: "the sandbox", files: "the files viewer" } as const;
	const viewerLine = $derived.by(() => {
		if (!choice) return undefined;
		const name = picked ? VIEWER_LABEL.files : choice.viewer === "mod" ? (mods.find((x) => x.key === choice.key)?.title ?? choice.key) : choice.viewer === "web" && playground ? "the sandbox, as a playground" : VIEWER_LABEL[choice.viewer];
		return choice.missing ? `${name} (it asks for ${choice.missing}, which is not on here)` : name;
	});
	function view(path: string) {
		if (!example) return;
		const next = { ...viewing };
		// The entry, when the stage is not the files viewer: back to its own viewer.
		if (choice?.viewer !== "files" && path === manifest?.entry && picked) delete next[example.id];
		else next[example.id] = path;
		viewing = next;
		sheet = null;
	}
	function back() {
		if (!example) return;
		const next = { ...viewing };
		delete next[example.id];
		viewing = next;
	}
	const sourcePath = $derived(manifest && web ? entryOf(manifest, variants.find((v) => v.id === pick)) : null);
</script>

{#snippet item(e: ExampleView)}
	<li>
		<button type="button" class="ex" aria-current={e.id === current ? "page" : undefined} onclick={() => select(e.id)} data-example-item={e.id}>
			<span class="thumb">{#if e.thumb}<img src={e.thumb} alt="" />{:else}<Icon name={kindIcon(e.manifest.kind)} size={16} />{/if}</span>
			<span class="txt">
				<span class="p-ell t">{e.manifest.title}</span>
				<span class="p-ell p-c3 p-sm">{listLine(e)}</span>
			</span>
		</button>
	</li>
{/snippet}

{#snippet list()}
	<nav class="list" aria-label="Examples">
		<div class="p-label head">Examples in this doc</div>
		{#if examples.length}
			<ul>{#each examples as e (e.id)}{@render item(e)}{/each}</ul>
		{:else}
			<p class="p-c3 p-sm none">This doc has no examples yet.</p>
		{/if}
		{#if library.length}
			<div class="p-label head">From the library</div>
			<ul>{#each library as e (e.id)}{@render item(e)}{/each}</ul>
		{/if}
		{#if onask}
			<button type="button" class="p-btn sm ask" onclick={onask}><Icon name="bot" size={14} />Ask agent for an example</button>
		{/if}
	</nav>
{/snippet}

{#snippet inspector()}
	{#if example}
		<ExampleInspector
			{example}
			{controls}
			onparam={setParam}
			paramsTitle={web ? "Controls" : "Parameters"}
			{paramNote}
			{shaderErrors}
			{sandbox}
			fileHref={fileHref ? (p) => fileHref(p, example) : undefined}
			source={sourcePath ? sourceSnippet : undefined}
			onview={view}
			viewing={filesOpen ? shownFile : null}
			live={live[example.id]}
			viewer={viewerLine}
		/>
	{/if}
{/snippet}

{#snippet sourceSnippet()}
	{#if sourcePath}<SourceView path={sourcePath} text={read[sourcePath]} />{/if}
{/snippet}

{#snippet stage()}
	{#if !example || !manifest}
		<div class="center"><EmptyState size="page" icon="flask-conical" title="No example open">Pick one from the list.</EmptyState></div>
	{:else if example.status === "building"}
		<div class="center"><EmptyState size="page" icon="loader-circle" title="Still being built">The agent is making this example; it opens here when it is ready.</EmptyState></div>
	{:else if example.status === "failed"}
		<div class="center"><EmptyState size="page" icon="triangle-alert" title="It did not build">The run that made this example failed. Its files, if any, are in the inspector.</EmptyState></div>
	{:else if unread.length}
		<div class="center">
			<EmptyState size="page" icon="file-code" title="Its files could not be read">{unread.join(", ")}: {failed[`${example.id}\n${unread[0]}`] ?? "not among the example's files, or nothing can read them here."}</EmptyState>
		</div>
	{:else if three}
		{#key example.id}
			<Stage3D {manifest} variants={shownVariants} {sources} params={sideOf} onshader={(e) => (shaderErrors = e)} compact={narrow} />
		{/key}
	{:else if web}
		{#key example.id}
			<WebSandbox {manifest} {variants} texts={read} params={webParams} chosen={pick} onchoose={(id) => (chosen = { ...chosen, [example.id]: id })} compact={narrow} startDevice={playground ? "desktop" : "phone"} {onmessage} />
		{/key}
	{:else if modKey && modView}
		<div class="mod" data-example-mod-viewer={modKey}>{@render modView(modKey, null, example)}</div>
	{:else}
		<div class="files">
			{#if picked && choice?.viewer !== "files"}
				<button type="button" class="p-btn ghost sm back" onclick={back}><Icon name="arrow-left" size={14} />Back to {viewerLine}</button>
			{/if}
			<FilesStage
				{example}
				file={shownFile}
				onfile={view}
				texts={read}
				urls={loadable}
				failed={failedHere}
				{mods}
				modView={modView ? fileMod : undefined}
				fileHref={fileHref ? (p) => fileHref(p, example) : undefined}
				filesHref={filesHref?.(example)}
				onmessage={(data) => onmessage("main", data)}
				compact={narrow}
			/>
		</div>
	{/if}
{/snippet}

{#snippet fileMod(key: string, path: string)}
	{#if modView && example}{@render modView(key, path, example)}{/if}
{/snippet}

<div class={["exv", narrow && "phone", mid && "mid"]} bind:clientWidth={width} data-example-viewer>
	{#if !narrow && !mid}{@render list()}{/if}

	<main class="main">
		{#if mid}<div class="strip">{@render list()}</div>{/if}
		{#if manifest}
			<header class="title">
				<div class="row1">
					<h1 class="p-h2 p-ell">{manifest.title}</h1>
					<span class="p-badge outline"><Icon name={kindIcon(manifest.kind)} size={14} />{kindLabel(manifest.kind)}</span>
					<span class="grow"></span>
					{#if actions}{@render actions()}{/if}
				</div>
				{#if manifest.summary}<p class="p-c2 summary">{manifest.summary}</p>{/if}
			</header>
		{/if}
		<div class="stage">{@render stage()}</div>
		{#if narrow}
			<div class="phonebar">
				<button type="button" class="p-btn sm" onclick={() => (sheet = "list")}><Icon name="layers" size={14} />Examples</button>
				<button type="button" class="p-btn sm" onclick={() => (sheet = "inspector")}><Icon name="sliders-horizontal" size={14} />{web ? "Controls" : "Parameters"} &amp; numbers</button>
			</div>
		{/if}
	</main>

	{#if !narrow}<aside class="insp" aria-label="Inspector">{@render inspector()}</aside>{/if}

	{#if narrow && sheet === "list"}
		<BottomSheet label="Examples" title="Examples" onclose={() => (sheet = null)} inline={phone}>{@render list()}</BottomSheet>
	{:else if narrow && sheet === "inspector"}
		<BottomSheet label="Inspector" title={manifest?.title ?? "Inspector"} onclose={() => (sheet = null)} inline={phone}>{@render inspector()}</BottomSheet>
	{/if}
</div>

<style>
	.exv {
		position: relative;
		display: grid;
		grid-template-columns: 220px minmax(0, 1fr) 280px;
		height: 100%;
		min-height: 0;
		background: var(--bg);
	}
	.exv.phone {
		grid-template-columns: minmax(0, 1fr);
	}
	.exv.mid {
		grid-template-columns: minmax(0, 1fr) 260px;
	}
	/* Mid width: the list as one row over the stage. */
	.strip .list {
		flex-direction: row;
		align-items: center;
		gap: var(--s1);
		padding: 0 0 var(--s2);
		border-right: 0;
		border-bottom: 1px solid var(--line);
		overflow-x: auto;
		overflow-y: hidden;
		flex: none;
	}
	.strip .head,
	.strip .none {
		display: none;
	}
	.strip ul {
		flex-direction: row;
	}
	.strip .ex {
		width: auto;
		max-width: 220px;
	}
	.strip .ask {
		margin: 0;
		flex: none;
	}
	.list {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: var(--s3) var(--s2);
		border-right: 1px solid var(--line);
		overflow: auto;
		min-height: 0;
	}
	.phone .list,
	:global(.p-sheet) .list {
		border-right: 0;
		padding: 0;
	}
	.head {
		padding: var(--s2) var(--s2) var(--s1);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.none {
		margin: 0;
		padding: 0 var(--s2);
	}
	.ex {
		all: unset;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		gap: var(--s2);
		width: 100%;
		padding: var(--s1) var(--s2);
		border-radius: var(--r-2);
		cursor: pointer;
	}
	.ex:hover {
		background: var(--hover);
	}
	.ex[aria-current="page"] {
		background: var(--select-soft);
	}
	.ex:focus-visible {
		outline: var(--focus-ring);
	}
	.thumb {
		flex: none;
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: var(--r-2);
		background: var(--sunken);
		box-shadow: inset 0 0 0 1px var(--line);
		color: var(--text-2);
		overflow: hidden;
	}
	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.txt {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.t {
		font-size: var(--text-sm);
		font-weight: var(--w-medium);
	}
	.ask {
		margin: var(--s3) var(--s2) 0;
		justify-content: center;
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding: var(--s4) var(--s5);
		min-width: 0;
		min-height: 0;
		overflow: auto;
	}
	.phone .main {
		padding: var(--s3);
	}
	.title {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
	}
	.row1 {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
	}
	.row1 :global(.p-badge) {
		gap: var(--s1);
		flex: none;
	}
	.grow {
		flex: 1;
	}
	.summary {
		margin: 0;
		max-width: 72ch;
	}
	.stage {
		flex: 1;
		min-height: 360px;
		display: flex;
		flex-direction: column;
	}
	.center {
		flex: 1;
		display: grid;
		place-items: center;
		border-radius: var(--r-3);
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--line);
		padding: var(--s5);
	}
	.files,
	.mod {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		min-height: 0;
	}
	.back {
		align-self: flex-start;
		gap: var(--s1);
	}
	.phonebar {
		display: flex;
		gap: var(--s2);
	}
	.phonebar :global(.p-btn) {
		flex: 1;
		justify-content: center;
	}
	.insp {
		border-left: 1px solid var(--line);
		overflow: auto;
		min-height: 0;
	}
</style>
