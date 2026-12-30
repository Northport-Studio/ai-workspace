<script lang="ts">
	/*
	 * A mod's editor (`/mods/<id>/edit`), as the prototype's "mod-editor": the breadcrumb with Draft, where it was
	 * suggested and how many files, then Test in a chat, Just me / the org and Install. Under it three columns: the chat
	 * with the agent at the left ("Make it with AI", drawn by the page), the files as tabs with the open one in Monaco
	 * ("yours to edit", Save as draft) in the middle, and at the right the drafts to review, the live preview, the bus
	 * log and the keys. Below 1024px one column shows at a time. The models are `ModEditorState` (files, drafts) and
	 * `ModWorkbenchState` (preview, bus, keys, install).
	 */
	import type { Snippet } from "svelte";
	import { Banner, Button, EmptyState, Icon, Segmented, Select, Spinner, Status, Tag, TextField } from "@yard/shared/ui";
	import CodeEditor from "#lib/code/CodeEditor.svelte";
	import BusLog from "./editor/BusLog.svelte";
	import DraftReview from "./editor/DraftReview.svelte";
	import ModKeys from "./editor/ModKeys.svelte";
	import ModPreview from "./editor/ModPreview.svelte";
	import type { ModWorkbenchState } from "./editor/mod-workbench.svelte.ts";
	import type { ModEditorState } from "./mod-editor.svelte.ts";

	interface Props {
		editor: ModEditorState;
		workbench: ModWorkbenchState;
		/** `/<org>/w/<workspace>`. */
		base: string;
		canEdit: boolean;
		/** The org's name (or the workspace's) for Install's choice. */
		placeName: string;
		/** Where the mod was suggested ("Invoice tool"), when known. */
		origin?: string | null;
		/** The chat with the agent: the left column. */
		chat?: Snippet;
		/** "Ask the agent about this file": the chat gets a question started. */
		onask?: (path: string) => void;
		/** Test in a chat. */
		ontest?: () => void;
	}

	let { editor, workbench, base, canEdit, placeName, origin = null, chat, onask, ontest }: Props = $props();

	const mod = $derived(editor.mod);
	let adding = $state<string | null>(null); // ui-state: a new file's path being typed
	let pane = $state<"chat" | "files" | "preview">("files"); // ui-state: the column shown below 1024px

	const language = (path: string) => {
		const ext = path.split(".").pop()?.toLowerCase() ?? "";
		return ({ yaml: "YAML", yml: "YAML", js: "JavaScript", ts: "TypeScript", json: "JSON", md: "Markdown", svelte: "Svelte", css: "CSS", html: "HTML" } as Record<string, string>)[ext] ?? (ext ? ext.toUpperCase() : "File");
	};
	const shownBelow = (which: typeof pane) => (pane === which ? "max-lg:flex" : "max-lg:hidden");

	function addFile(): void {
		if (adding !== null && editor.add(adding)) adding = null;
	}
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="mod-editor">
	<header class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-5 py-2.5 max-sm:px-4">
		<nav class="flex min-w-0 flex-1 items-center gap-2 text-(length:--text-md)/(--lh) text-(--text-2)" aria-label="Breadcrumb">
			<a href={`${base}/mods`} class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2) no-underline hover:underline">Mods /</a>
			{#if mod && !mod.pending}<a href={`${base}/mods/${mod.id}`} class="min-w-0 truncate font-semibold text-fg no-underline hover:underline">{mod.name}</a>{:else}<span class="min-w-0 truncate font-semibold text-fg">{mod?.name ?? "Mod"}</span>{/if}
			{#if editor.draft}<Status tone="warn" label={mod?.pending ? `Draft · v${String((mod?.manifest?.version as string | undefined) ?? "0.1.0")}` : `Draft · on v${String(mod?.manifest?.version ?? mod?.version ?? "")}`} />{:else if mod && !mod.pending}<Tag>v{mod.version}</Tag>{/if}
			{#if mod}<span class="min-w-0 truncate text-(length:--text-sm)/(--lh)" data-mod-editor-files={editor.paths.length}>{origin ? `suggested in ${origin} · ` : ""}{editor.paths.length} file{editor.paths.length === 1 ? "" : "s"}{editor.dirty ? ` · ${editor.changed.length} changed by you` : ""}</span>{/if}
		</nav>
		{#if mod}
			<div class="flex min-w-0 flex-wrap items-center gap-2" data-mod-editor-on>
				{#if ontest}<Button variant="secondary" size="sm" onclick={ontest} data-mod-editor-test>Test in a chat</Button>{/if}
				<Segmented size="sm" role="radio" label="Install for" value={workbench.target === "user" ? "user" : "place"} items={[{ value: "user", label: "Just me" }, { value: "place", label: placeName, disabled: !canEdit }]} onchange={(v) => (workbench.target = v === "user" ? "user" : workbench.orgScope)} />
				{#if workbench.installed}
					<Button variant="secondary" size="sm" disabled>{workbench.target === "user" ? "On for you" : `On for ${workbench.target === "org" ? "the org" : "the workspace"}`}</Button>
				{:else}
					<span title={workbench.installBlocked ?? undefined}>
						<Button variant="primary" size="sm" disabled={!!workbench.installBlocked} loading={editor.busy === `on:${workbench.target}`} onclick={() => void workbench.install()} data-mod-editor-install>{workbench.target === "user" ? "Install for me" : workbench.target === "org" ? "Install for the org" : "Install for the workspace"}</Button>
					</span>
				{/if}
			</div>
		{/if}
	</header>

	{#if editor.loading}
		<div class="flex flex-1 items-center justify-center p-10"><Spinner size={16} /></div>
	{:else if editor.error || !mod}
		<div class="p-6"><Banner tone="red">The mod could not be read{editor.error ? `: ${editor.error}` : "."}</Banner></div>
	{:else}
		{#if editor.newer}
			<div class="flex flex-wrap items-center gap-2 border-b border-line bg-warn-bg px-5 py-2 text-(length:--text-sm)/(--lh) max-sm:px-4" data-mod-editor-newer>
				<span class="min-w-0 flex-1">A newer draft arrived while you were editing.</span>
				<Button variant="secondary" size="sm" onclick={() => editor.discard()}>Show it (drop my edits)</Button>
				<Button variant="ghost" size="sm" disabled={!canEdit} onclick={() => void editor.save()}>Save mine over it</Button>
			</div>
		{/if}
		<div class="flex-none border-b border-line px-4 py-2 lg:hidden">
			<Segmented size="sm" label="Show" value={pane} items={[...(chat ? [{ value: "chat", label: "Chat" }] : []), { value: "files", label: "Files" }, { value: "preview", label: `Preview${editor.waiting.length ? ` · ${editor.waiting.length} to review` : ""}` }]} onchange={(v) => (pane = v as typeof pane)} />
		</div>
		<div class="flex min-h-0 min-w-0 flex-1">
			{#if chat}
				<aside class={["min-h-0 w-[300px] flex-none flex-col border-r border-line max-lg:w-full max-lg:border-r-0 lg:flex", shownBelow("chat")]} aria-label="Make it with AI" data-mod-editor-chat>
					{@render chat()}
				</aside>
			{/if}

			<section class={["min-h-0 min-w-0 flex-1 flex-col lg:flex", shownBelow("files")]} aria-label="Files">
				<div class="flex min-w-0 items-end gap-1 border-b border-line px-3 max-md:hidden" role="tablist" aria-label="Files">
					{#each editor.paths as path (path)}
						{@const changed = editor.changed.includes(path)}
						<button type="button" role="tab" aria-selected={editor.open === path} class={["-mb-px flex max-w-56 items-center gap-1.5 border-x-0 border-b-2 border-t-0 bg-transparent px-3 py-2 font-mono text-(length:--text-sm)/(--lh)", editor.open === path ? "border-accent text-fg" : "border-transparent text-(--text-2) hover:text-fg"]} title={path} onclick={() => editor.select(path)} data-mod-editor-file={path}>
							<span class="min-w-0 truncate">{path}</span>
							{#if changed}<span class="flex-none font-sans font-semibold text-warn-text" title="Changed by you">M</span>{/if}
						</button>
					{/each}
					{#if canEdit}
						{#if adding === null}
							<Button variant="ghost" size="sm" onclick={() => (adding = "")}><Icon name="plus" size={14} />New file</Button>
						{:else}
							<TextField size="sm" mono ariaLabel="New file's path" placeholder="views/card.yaml" value={adding} autofocus oninput={(v) => (adding = v)} onenter={addFile} onkeydown={(e) => e.key === "Escape" && (adding = null)} onblur={() => !adding && (adding = null)} class="mb-1 w-48" />
						{/if}
					{/if}
					<span class="flex-1"></span>
					<span class="whitespace-nowrap pb-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{canEdit ? "yours to edit" : "read only"}</span>
				</div>
				<div class="flex min-w-0 flex-wrap items-center gap-2 border-b border-line px-4 py-2">
					<div class="w-full md:hidden">
						<Select hideLabel label="File" full value={editor.open ?? ""} options={editor.paths.map((p) => ({ value: p, label: `${editor.changed.includes(p) ? "● " : ""}${p}` }))} onchange={(path) => editor.select(path)} />
					</div>
					{#if editor.open}
						<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{language(editor.open)}{editor.changed.includes(editor.open) ? " · edited by you" : ""}</span>
						{#if editor.changed.includes(editor.open)}<Button variant="ghost" size="sm" onclick={() => editor.discard(editor.open!)}>Undo changes</Button>{/if}
						{#if canEdit && editor.open !== "mod.json"}<Button variant="ghost" size="sm" onclick={() => editor.remove(editor.open!)}><Icon name="trash-2" size={14} />Delete file</Button>{/if}
						{#if onask}<Button variant="ghost" size="sm" onclick={() => onask(editor.open!)}><Icon name="message-square" size={14} />Ask the agent about it</Button>{/if}
					{/if}
					<span class="flex-1"></span>
					{#if editor.dirty}
						<TextField size="sm" ariaLabel="What you changed" placeholder="What you changed" value={editor.summary} disabled={!canEdit} oninput={(value) => (editor.summary = value)} onenter={() => void editor.save()} class="w-48 max-sm:w-full" />
						<Button variant="secondary" size="sm" disabled={!!editor.busy} onclick={() => editor.discard()}>Discard</Button>
					{/if}
					<Button variant="primary" size="sm" loading={editor.busy === "save"} disabled={!canEdit || !editor.dirty} onclick={() => void editor.save()} data-mod-editor-save><Icon name="check" size={14} />Save as draft</Button>
				</div>
				<div class="relative flex min-h-[320px] min-w-0 flex-1 flex-col">
					{#if editor.open}
						{#key editor.open}
							<CodeEditor path={`mods/${mod.id}/${editor.open}`} value={editor.text} readOnly={!canEdit} onchange={(value) => editor.edit(value)} onsave={() => void editor.save()} />
						{/key}
					{:else}
						<EmptyState title={mod.pending || editor.paths.length === 0 ? "No files yet" : "No file open"}>
							<span>{editor.paths.length === 0 ? "Ask the agent in the chat to write the mod, or add a file." : "Pick a file above."}</span>
						</EmptyState>
					{/if}
				</div>
			</section>

			<aside class={["min-h-0 w-[330px] flex-none flex-col gap-6 overflow-y-auto border-l border-line p-4 max-lg:w-full max-lg:border-l-0 lg:flex", shownBelow("preview")]} aria-label="Preview, bus and keys" data-mod-editor-side>
				<DraftReview {editor} {canEdit} />
				<ModPreview items={workbench.preview} host={workbench.host} modName={mod.name} />
				<BusLog declared={workbench.declared} log={workbench.log} />
				<ModKeys {workbench} {canEdit} />
				{#if !mod.pending}<a href={`${base}/mods/${mod.id}`} class="text-(length:--text-sm)/(--lh) text-accent-text">Its page: history, setup and webhooks</a>{/if}
			</aside>
		</div>
	{/if}
</div>
