<script lang="ts">
	/*
	 * A mod's editor (`/mods/<id>/edit`, plan O33), as the prototype's "mod-editor" in Pane: the head bar with Mods ›
	 * the mod, Draft, where it was suggested and how many files, then Test in a chat, Just me / the org and Install.
	 * Under it the drafts toolbar (the open file, Undo / Delete / Ask about it, what you changed, Discard, Save as
	 * draft ⌘S, Approve / Reject the shown draft). The body is three panes: the chat with the agent ("Make it with AI",
	 * drawn by the page), the files as a tree with the open one in Monaco, and the drafts to review, live preview and
	 * keys. The bus log is the bottom panel. In a main area under 1180px one pane shows at a time; on a phone the editor is not drawn
	 * ("Open on a larger screen", disabled, with why). The models are `ModEditorState` (files, drafts) and
	 * `ModWorkbenchState` (preview, bus, keys, install).
	 */
	import type { Snippet } from "svelte";
	import { plural } from "@yard/shared";
	import { Badge, BottomPanel, Button, EmptyState, Icon, Segmented, Spinner, TextField, Toolbar, ToolbarButton, Tree } from "@yard/shared/ui";
	import CodeEditor from "#lib/code/CodeEditor.svelte";
	import BusLog from "./editor/BusLog.svelte";
	import DraftReview from "./editor/DraftReview.svelte";
	import ModKeys from "./editor/ModKeys.svelte";
	import ModPreview from "./editor/ModPreview.svelte";
	import type { ModWorkbenchState } from "./editor/mod-workbench.svelte.ts";
	import { fileTree, foldersOf } from "./editor/workbench.ts";
	import type { ModEditorState } from "./mod-editor.svelte.ts";

	interface Props {
		editor: ModEditorState;
		workbench: ModWorkbenchState;
		/** The Mods list this mod is seen from. */
		modsHref: string;
		/** The mod's own page (history, setup, webhooks). */
		pageHref: string;
		canEdit: boolean;
		/** The org's name (or the project's) for Install's choice. */
		placeName: string;
		/** Where the mod was suggested ("Invoice tool"), when known. */
		origin?: string | null;
		/** The chat with the agent: the left pane. */
		chat?: Snippet;
		/** A phone's width: the editor is not drawn, only why and the chat. */
		phone?: boolean;
		/** "Ask the agent about this file": the chat gets a question started. */
		onask?: (path: string) => void;
		/** Test in a chat. */
		ontest?: () => void;
	}

	let { editor, workbench, modsHref, pageHref, canEdit, placeName, origin = null, chat, phone = false, onask, ontest }: Props = $props();

	const mod = $derived(editor.mod);
	const shown = $derived(editor.waiting[0] ?? null);
	const canDecide = $derived(!!mod && canEdit && mod.canAdmin);
	const tree = $derived(fileTree(editor.paths));
	let adding = $state<string | null>(null); // ui-state: a new file's path being typed
	let pane = $state<"chat" | "files" | "preview">("files"); // ui-state: the pane shown in a narrow main area
	let closed = $state<string[]>([]); // ui-state: the folders the person closed in the files tree
	let opened = $state<string[]>([]); // ui-state: the folders the person opened in the files tree
	let busOpen = $state(true); // ui-state: the bus panel is open
	let busHeight = $state(140); // ui-state: the bus panel's height
	let width = $state(1440); // ui-state: the editor's own width, measured

	/** All three panes from 1180px of main area; from 800px the chat stays and files or preview shows; narrower, one. */
	const layout = $derived(width >= 1180 ? "wide" : width >= 800 && chat ? "mid" : "narrow");
	const choices = $derived([
		...(chat && layout === "narrow" ? [{ value: "chat", label: "Chat" }] : []),
		{ value: "files", label: "Files" },
		{ value: "preview", label: `Preview${editor.waiting.length ? ` · ${editor.waiting.length} to review` : ""}` },
	]);
	const showing = $derived(layout === "mid" && pane === "chat" ? "files" : pane);

	/** Every folder starts open; the person's closes and opens win. */
	const expanded = $derived([...new Set([...editor.paths.flatMap(foldersOf), ...opened])].filter((id) => !closed.includes(id)));

	const language = (path: string) => {
		const ext = path.split(".").pop()?.toLowerCase() ?? "";
		return ({ yaml: "YAML", yml: "YAML", js: "JavaScript", ts: "TypeScript", json: "JSON", md: "Markdown", svelte: "Svelte", css: "CSS", html: "HTML" } as Record<string, string>)[ext] ?? (ext ? ext.toUpperCase() : "File");
	};
	const version = $derived(String((mod?.manifest?.version as string | undefined) ?? mod?.version ?? "0.1.0"));

	function toggle(id: string): void {
		if (expanded.includes(id)) {
			closed = [...closed, id];
			opened = opened.filter((o) => o !== id);
		} else {
			opened = [...opened, id];
			closed = closed.filter((c) => c !== id);
		}
	}

	function pick(id: string): void {
		if (id.endsWith("/")) toggle(id);
		else editor.select(id);
	}

	function addFile(): void {
		if (adding !== null && editor.add(adding)) adding = null;
	}

	function save(): void {
		if (canEdit && editor.dirty && !editor.busy) void editor.save();
	}

	/** ⌘S anywhere on the page saves the draft (Monaco has its own, `onsave`). */
	function onkeydown(e: KeyboardEvent): void {
		if (phone || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s") return;
		if ((e.target as HTMLElement | null)?.closest?.(".monaco-editor")) return;
		e.preventDefault();
		save();
	}
</script>

<svelte:window {onkeydown} />

<div class="mod-editor" data-view="mod-editor" data-phone={phone || undefined} data-layout={layout} bind:clientWidth={width}>
	<div class="p-main-head">
		<nav class="p-main-title p-crumbs" aria-label="Breadcrumb">
			<a href={modsHref}>Mods</a>
			<Icon name="chevron-right" class="p-i" />
			{#if mod && !mod.pending}<a href={pageHref} class="p-ell">{mod.name}</a>{:else}<span class="p-ell" aria-current="page">{mod?.name ?? "Mod"}</span>{/if}
		</nav>
		{#if editor.draft}<Badge tone="warning">Draft · {mod?.pending ? `v${version}` : `on v${version}`}</Badge>{:else if mod && !mod.pending}<Badge tone="outline">v{mod.version}</Badge>{/if}
		{#if mod && !phone}<span class="p-c3 p-sm p-ell meta" data-mod-editor-files={editor.paths.length}>{origin ? `suggested in ${origin} · ` : ""}{plural(editor.paths.length, "file")}{editor.dirty ? ` · ${editor.changed.length} changed by you` : ""}</span>{/if}
		{#if mod && !phone}
			<div class="p-main-actions" data-mod-editor-on>
				{#if ontest}<Button variant="secondary" size="sm" icon="message-square" onclick={ontest} data-mod-editor-test>Test in a chat</Button>{/if}
				<Segmented size="sm" role="radio" label="Install for" value={workbench.target === "user" ? "user" : "place"} items={[{ value: "user", label: "Just me" }, { value: "place", label: placeName, disabled: !canEdit }]} onchange={(v) => (workbench.target = v === "user" ? "user" : workbench.orgScope)} />
				{#if workbench.installed}
					<Button variant="secondary" size="sm" disabled>{workbench.target === "user" ? "On for you" : `On for ${workbench.target === "org" ? "the org" : "the project"}`}</Button>
				{:else}
					<span title={workbench.installBlocked ?? undefined}>
						<Button variant="primary" size="sm" disabled={!!workbench.installBlocked} loading={editor.busy === `on:${workbench.target}`} onclick={() => void workbench.install()} data-mod-editor-install>{workbench.target === "user" ? "Install for me" : workbench.target === "org" ? "Install for the org" : "Install for the project"}</Button>
					</span>
				{/if}
			</div>
		{/if}
	</div>

	{#if phone}
		<div class="phone" data-mod-editor-phone>
			<EmptyState title="The editor needs a larger screen" icon="laptop" size="page">
				<span>Its files, preview and bus log sit side by side and need at least 768px. You can still ask the agent for a change below; drafts wait for review.</span>
				{#snippet action()}
					<span class="phone-acts">
						<Button variant="secondary" size="sm" icon="monitor" disabled title="This screen is too narrow for the editor: open this page on a tablet or computer." data-mod-editor-larger>Open on a larger screen</Button>
						{#if mod && !mod.pending}<Button variant="ghost" size="sm" href={pageHref}>Its page</Button>{/if}
					</span>
				{/snippet}
			</EmptyState>
			{#if chat}<div class="phone-chat">{@render chat()}</div>{/if}
		</div>
	{:else if editor.loading}
		<div class="wait"><Spinner size={16} /></div>
	{:else if editor.error || !mod}
		<div class="p-main-body"><p class="p-banner danger" role="alert">The mod could not be read{editor.error ? `: ${editor.error}` : "."}</p></div>
	{:else}
		{#if editor.newer}
			<div class="p-banner warning newer" data-mod-editor-newer>
				<span class="p-grow">A newer draft arrived while you were editing.</span>
				<Button variant="secondary" size="sm" onclick={() => editor.discard()}>Show it (drop my edits)</Button>
				<Button variant="ghost" size="sm" disabled={!canEdit} onclick={() => void editor.save()}>Save mine over it</Button>
			</div>
		{/if}

		<div class="bar">
			<Toolbar size="sm" plain label="Draft" class="drafts" data-mod-editor-toolbar>
				{#if editor.open}
					<span class="p-mono p-sm p-ell open" title={editor.open}>{editor.open}</span>
					<span class="p-c3 p-sm lang">{language(editor.open)}{editor.changed.includes(editor.open) ? " · edited by you" : canEdit ? "" : " · read only"}</span>
					{#if editor.changed.includes(editor.open)}<ToolbarButton icon="undo-2" label="Undo changes" onclick={() => editor.discard(editor.open!)} />{/if}
					{#if canEdit && editor.open !== "mod.json"}<ToolbarButton icon="trash-2" label="Delete file" danger onclick={() => editor.remove(editor.open!)} />{/if}
					{#if onask}<ToolbarButton icon="bot" label="Ask the agent about it" onclick={() => onask(editor.open!)} />{/if}
				{/if}
				<span class="p-grow"></span>
				{#if editor.dirty}
					<TextField size="sm" ariaLabel="What you changed" placeholder="What you changed" value={editor.summary} disabled={!canEdit} oninput={(value) => (editor.summary = value)} onenter={save} class="summary" />
					<Button variant="ghost" size="sm" icon="x" disabled={!!editor.busy} onclick={() => editor.discard()} data-mod-editor-discard>Discard</Button>
				{/if}
				<Button variant="secondary" size="sm" icon="save" title="Save as draft (⌘S)" loading={editor.busy === "save"} disabled={!canEdit || !editor.dirty} onclick={save} data-mod-editor-save>Save as draft</Button>
				{#if shown && canDecide}
					<Button variant="primary" size="sm" icon="check" disabled={shown.problems.length > 0 || editor.dirty} title={shown.problems.length ? "Fix its problems first" : editor.dirty ? "Save or discard your edits first" : `Approve “${shown.summary}”`} loading={editor.busy === `${shown.id}:approve`} onclick={() => void editor.decide(shown, "approve")} data-mod-editor-approve>Approve</Button>
					<Button variant="ghost" size="sm" loading={editor.busy === `${shown.id}:reject`} onclick={() => void editor.decide(shown, "reject")} data-mod-editor-reject>Reject</Button>
				{/if}
			</Toolbar>
		</div>

		<div class="switch">
			<Segmented size="sm" label="Show" value={showing} items={choices} onchange={(v) => (pane = v as typeof pane)} />
		</div>

		<div class="body" data-pane={showing}>
			{#if chat}
				<div class="col chat">{@render chat()}</div>
			{/if}

			<section class="col files" aria-label="Files">
				<div class="tree">
					<div class="tree-head">
						<span class="p-c3 p-sm p-grow">{canEdit ? "Files · yours to edit" : "Files · read only"}</span>
						{#if canEdit && adding === null}<ToolbarButton icon="plus" label="New file" iconOnly onclick={() => (adding = "")} data-mod-editor-new />{/if}
					</div>
					{#if adding !== null}
						<div class="adding">
							<TextField size="sm" mono ariaLabel="New file's path" placeholder="views/card.yaml" value={adding} autofocus oninput={(v) => (adding = v)} onenter={addFile} onkeydown={(e) => e.key === "Escape" && (adding = null)} onblur={() => !adding && (adding = null)} />
						</div>
					{/if}
					{#if tree.length}
						<Tree nodes={tree} {expanded} selected={editor.open ?? undefined} rounded label="Files" ontoggle={toggle} onselect={pick} data-mod-editor-tree />
					{:else}
						<p class="p-c3 p-sm none">No files yet.</p>
					{/if}
				</div>
				<div class="code">
					{#if editor.open}
						{#key editor.open}
							<CodeEditor path={`mods/${mod.id}/${editor.open}`} value={editor.text} readOnly={!canEdit} onchange={(value) => editor.edit(value)} onsave={save} />
						{/key}
					{:else}
						<EmptyState title={mod.pending || editor.paths.length === 0 ? "No files yet" : "No file open"}>
							<span>{editor.paths.length === 0 ? "Ask the agent in the chat to write the mod, or add a file." : "Pick a file in the tree."}</span>
						</EmptyState>
					{/if}
				</div>
			</section>

			<aside class="col side" aria-label="Review, preview and keys" data-mod-editor-side>
				<DraftReview {editor} {canEdit} />
				<ModPreview items={workbench.preview} host={workbench.host} modName={mod.name} />
				<ModKeys {workbench} {canEdit} />
				{#if !mod.pending}<a href={pageHref} class="p-sm">Its page: history, setup and webhooks</a>{/if}
			</aside>
		</div>

		<BottomPanel
			open={busOpen}
			tabs={[{ id: "bus", label: "Bus", count: workbench.log.length || undefined }]}
			active="bus"
			height={busHeight}
			min={80}
			max={480}
			onToggle={() => (busOpen = !busOpen)}
			onResize={(px) => (busHeight = px)}
		>
			{#snippet panel()}
				<BusLog declared={workbench.declared} log={workbench.log} />
			{/snippet}
		</BottomPanel>
	{/if}
</div>

<style>
	.mod-editor {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	.mod-editor .p-main-title {
		flex: 0 1 auto;
		min-width: 0;
	}
	.meta {
		flex: 1 1 0;
	}
	.wait {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		padding: 40px;
	}
	.newer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin: 0;
		border-radius: 0;
		border-width: 0 0 1px;
	}
	.bar {
		flex: none;
		padding: 4px 12px;
		border-bottom: 1px solid var(--line);
		min-width: 0;
	}
	.bar :global(.drafts) {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.open {
		max-width: 240px;
	}
	.lang {
		white-space: nowrap;
	}
	.bar :global(.summary) {
		width: 200px;
	}
	.switch {
		display: none;
		flex: none;
		padding: 6px 12px;
		border-bottom: 1px solid var(--line);
	}
	.body {
		display: flex;
		flex: 1;
		min-width: 0;
		min-height: 0;
	}
	.col {
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
	}
	.chat {
		flex: none;
		width: 300px;
		border-right: 1px solid var(--line);
	}
	.files {
		flex: 1;
		flex-direction: row;
	}
	.tree {
		display: flex;
		flex: none;
		flex-direction: column;
		width: 200px;
		padding: 6px;
		overflow-y: auto;
		border-right: 1px solid var(--line);
	}
	.tree-head {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 0 4px 4px 6px;
		min-height: 28px;
	}
	.adding {
		padding: 0 2px 6px;
	}
	.none {
		margin: 0;
		padding: 4px 6px;
	}
	.code {
		position: relative;
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		min-height: 240px;
	}
	.side {
		flex: none;
		gap: 20px;
		width: 320px;
		padding: 14px 16px;
		overflow-y: auto;
		border-left: 1px solid var(--line);
	}
	.side a {
		color: var(--accent-text);
	}
	.phone {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		overflow-y: auto;
	}
	.phone-acts {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 8px;
	}
	.phone-chat {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 320px;
		border-top: 1px solid var(--line);
	}
	/* The three panes need about 1180px (300 + 200 + Monaco + 320). Narrower, the chat stays and files or preview shows. */
	[data-layout="mid"] .switch,
	[data-layout="narrow"] .switch {
		display: block;
	}
	[data-layout="mid"] .tree {
		width: 180px;
	}
	[data-layout="mid"] .body > .files,
	[data-layout="mid"] .body > .side,
	[data-layout="narrow"] .body > .col {
		display: none;
		width: auto;
		flex: 1;
		border-left: 0;
	}
	[data-layout="narrow"] .body > .col {
		border: 0;
	}
	[data-layout="mid"] .body[data-pane="files"] > .files,
	[data-layout="mid"] .body[data-pane="preview"] > .side,
	[data-layout="narrow"] .body[data-pane="chat"] > .chat,
	[data-layout="narrow"] .body[data-pane="files"] > .files,
	[data-layout="narrow"] .body[data-pane="preview"] > .side {
		display: flex;
	}
</style>
