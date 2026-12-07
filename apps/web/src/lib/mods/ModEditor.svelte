<script lang="ts">
	/*
	 * A mod's files in an editor (`/mods/<id>/edit`), as in the prototype's "Make a mod": the breadcrumb with Draft and how
	 * many files, the files as tabs with the open one in Monaco ("yours to edit"), Save as draft and Discard; at the right
	 * the drafts to review (Approve, Refine with a note, Reject, with their problems and the access they ask for) and, once
	 * the mod exists, turning it on for me or the workspace. The agent's chat is the page's (`PageWithChat`). The model
	 * (`ModEditorState`) reads and saves.
	 */
	import { Banner, Button, EmptyState, Icon, Select, Spinner, Status, Tag, TextArea, TextField } from "@yard/shared/ui";
	import CodeEditor from "#lib/code/CodeEditor.svelte";
	import type { ModEditorState } from "./mod-editor.svelte.ts";

	interface Props {
		editor: ModEditorState;
		/** `/<org>/w/<workspace>`. */
		base: string;
		canEdit: boolean;
		/** "Ask the agent about this file": the page's chat gets a question started. */
		onask?: (path: string) => void;
	}

	let { editor, base, canEdit, onask }: Props = $props();

	const mod = $derived(editor.mod);
	let adding = $state<string | null>(null);
	let refining = $state<string | null>(null);
	let note = $state("");

	const language = (path: string) => {
		const ext = path.split(".").pop()?.toLowerCase() ?? "";
		return ({ yaml: "YAML", yml: "YAML", js: "JavaScript", ts: "TypeScript", json: "JSON", md: "Markdown", svelte: "Svelte", css: "CSS", html: "HTML" } as Record<string, string>)[ext] ?? (ext ? ext.toUpperCase() : "File");
	};
	const by = (name: string | null) => name ?? "someone";

	function addFile(): void {
		if (adding !== null && editor.add(adding)) adding = null;
	}

	async function refine(id: string): Promise<void> {
		const draft = editor.waiting.find((d) => d.id === id);
		if (draft && (await editor.decide(draft, "refine", note.trim() || undefined))) {
			refining = null;
			note = "";
		}
	}
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="mod-editor">
	<header class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-5 py-3 max-sm:px-4">
		<nav class="flex min-w-0 flex-1 items-center gap-1.5 text-body text-fg-muted" aria-label="Breadcrumb">
			<Icon name="puzzle" size={14} class="flex-none" />
			<a href={`${base}/mods`} class="flex-none text-fg-muted no-underline hover:underline">Mods</a>
			<Icon name="chevron-right" size={12} class="flex-none" />
			{#if mod && !mod.pending}<a href={`${base}/mods/${mod.id}`} class="min-w-0 truncate font-semibold text-fg no-underline hover:underline">{mod.name}</a>{:else}<span class="min-w-0 truncate font-semibold text-fg">{mod?.name ?? "Mod"}</span>{/if}
			{#if editor.draft}<Status tone="warn" label={mod?.pending ? "Draft · new" : `Draft · on v${String(mod?.manifest?.version ?? mod?.version ?? "")}`} />{:else if mod && !mod.pending}<Tag>v{mod.version}</Tag>{/if}
			{#if mod}<span class="flex-none text-small" data-mod-editor-files={editor.paths.length}>{editor.paths.length} file{editor.paths.length === 1 ? "" : "s"}{editor.dirty ? ` · ${editor.changed.length} changed by you` : ""}</span>{/if}
		</nav>
		{#if mod}
			<div class="flex min-w-0 flex-wrap items-center gap-2">
				<TextField size="sm" ariaLabel="What you changed" placeholder="What you changed" value={editor.summary} disabled={!canEdit || !editor.dirty} oninput={(value) => (editor.summary = value)} onenter={() => void editor.save()} class="w-52 max-sm:w-full" />
				<Button variant="secondary" size="sm" disabled={!editor.dirty || !!editor.busy} onclick={() => editor.discard()}>Discard</Button>
				<Button variant="primary" size="sm" loading={editor.busy === "save"} disabled={!canEdit || !editor.dirty} onclick={() => void editor.save()} data-mod-editor-save><Icon name="check" size={14} />Save as draft</Button>
			</div>
		{/if}
	</header>

	{#if editor.loading}
		<div class="flex flex-1 items-center justify-center p-10"><Spinner size={16} /></div>
	{:else if editor.error || !mod}
		<div class="p-6"><Banner tone="red">The mod could not be read{editor.error ? `: ${editor.error}` : "."}</Banner></div>
	{:else}
		{#if editor.newer}
			<div class="flex flex-wrap items-center gap-2 border-b border-line bg-warn-bg px-5 py-2 text-small max-sm:px-4" data-mod-editor-newer>
				<span class="min-w-0 flex-1">A newer draft arrived while you were editing.</span>
				<Button variant="secondary" size="sm" onclick={() => editor.discard()}>Show it (drop my edits)</Button>
				<Button variant="ghost" size="sm" disabled={!canEdit} onclick={() => void editor.save()}>Save mine over it</Button>
			</div>
		{/if}
		<div class="flex min-h-0 min-w-0 flex-1">
			<section class="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Files">
				<div class="flex min-w-0 items-end gap-1 border-b border-line px-3 max-md:hidden" role="tablist" aria-label="Files">
					{#each editor.paths as path (path)}
						{@const changed = editor.changed.includes(path)}
						<button type="button" role="tab" aria-selected={editor.open === path} class={["-mb-px flex max-w-56 items-center gap-1.5 border-x-0 border-b-2 border-t-0 bg-transparent px-3 py-2 font-mono text-small", editor.open === path ? "border-accent text-fg" : "border-transparent text-fg-muted hover:text-fg"]} title={path} onclick={() => editor.select(path)} data-mod-editor-file={path}>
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
					<span class="pb-2 text-small text-fg-muted">{canEdit ? "yours to edit" : "read only"}</span>
				</div>
				<div class="flex min-w-0 flex-wrap items-center gap-2 border-b border-line px-4 py-2">
					<div class="w-full md:hidden">
						<Select hideLabel label="File" full value={editor.open ?? ""} options={editor.paths.map((p) => ({ value: p, label: `${editor.changed.includes(p) ? "● " : ""}${p}` }))} onchange={(path) => editor.select(path)} />
					</div>
					{#if editor.open}
						<span class="flex-none text-small text-fg-muted">{language(editor.open)}{editor.changed.includes(editor.open) ? " · edited by you" : ""}</span>
						<span class="flex-1"></span>
						{#if editor.changed.includes(editor.open)}<Button variant="ghost" size="sm" onclick={() => editor.discard(editor.open!)}>Undo changes</Button>{/if}
						{#if canEdit && editor.open !== "mod.json"}<Button variant="ghost" size="sm" onclick={() => editor.remove(editor.open!)}><Icon name="trash" size={14} />Delete file</Button>{/if}
						{#if onask}<Button variant="secondary" size="sm" onclick={() => onask(editor.open!)}><Icon name="chat" size={14} />Ask the agent about it</Button>{/if}
					{/if}
				</div>
				<div class="relative min-h-[320px] min-w-0 flex-1">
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

			<aside class="flex w-80 flex-none flex-col gap-4 overflow-y-auto border-l border-line p-4 max-lg:hidden" aria-label="Review" data-mod-editor-review>
				<h2 class="m-0 text-small font-semibold text-fg-muted">To review {#if editor.waiting.length}<span>{editor.waiting.length}</span>{/if}</h2>
				{#each editor.waiting as draft, i (draft.id)}
					<article class="flex flex-col gap-2 rounded-card border border-line p-3 text-small" data-mod-editor-draft={draft.id}>
						<div class="flex flex-wrap items-center gap-1.5">
							<span class="min-w-0 flex-1 font-semibold">{draft.summary}</span>
							{#if draft.status === "refining"}<Status tone="info" label="Sent back" />{/if}
							{#if i === 0}<Tag>Shown</Tag>{/if}
						</div>
						<span class="text-fg-muted">{by(draft.byName)} · {draft.changes.length} file{draft.changes.length === 1 ? "" : "s"}: {draft.changes.map((c) => c.path).join(", ")}</span>
						{#if draft.newNeeds.length}<Status tone="warn" label={`Asks for: ${draft.newNeeds.join(", ")}`} />{/if}
						{#if draft.problems.length}
							<ul class="m-0 flex flex-col gap-1 pl-4 text-danger" data-mod-editor-problems>{#each draft.problems as p (p.path + p.message)}<li><code>{p.path}</code>: {p.message}</li>{/each}</ul>
						{/if}
						{#if draft.feedback}<p class="m-0 text-fg-muted">Your note: {draft.feedback}</p>{/if}
						{#if refining === draft.id}
							<TextArea ariaLabel="What to change" placeholder="What should change? The agent sees this." rows={3} value={note} autofocus oninput={(v) => (note = v)} />
							<div class="flex flex-wrap gap-2">
								<Button variant="primary" size="sm" loading={editor.busy === `${draft.id}:refine`} onclick={() => void refine(draft.id)}>Send back</Button>
								<Button variant="ghost" size="sm" onclick={() => (refining = null)}>Cancel</Button>
							</div>
						{:else if canEdit && mod.canAdmin}
							<div class="flex flex-wrap gap-2">
								<Button variant="primary" size="sm" disabled={draft.problems.length > 0 || editor.dirty} title={draft.problems.length ? "Fix its problems first" : editor.dirty ? "Save or discard your edits first" : undefined} loading={editor.busy === `${draft.id}:approve`} onclick={() => void editor.decide(draft, "approve")}>Approve</Button>
								<Button variant="secondary" size="sm" onclick={() => ((refining = draft.id), (note = ""))}>Refine</Button>
								<Button variant="ghost" size="sm" loading={editor.busy === `${draft.id}:reject`} onclick={() => void editor.decide(draft, "reject")}>Reject</Button>
							</div>
						{:else}
							<p class="m-0 text-fg-muted">{mod.home === "org" ? "An org admin approves changes to org mods." : "Someone who can edit the workspace approves it."}</p>
						{/if}
					</article>
				{:else}
					<p class="m-0 text-small text-fg-muted">{mod.pending ? "Nothing to review yet." : "No drafts waiting. Edits here, and the agent's, arrive as drafts; nothing is live before someone approves it."}</p>
				{/each}

				{#if !mod.pending}
					<section class="flex flex-col gap-2 border-t border-line pt-4 text-small" aria-label="Turn it on" data-mod-editor-on>
						<h2 class="m-0 text-small font-semibold text-fg-muted">Where it is on</h2>
						{#if mod.problems.length}
							<p class="m-0 text-danger">It has problems, so it stays off until they are fixed.</p>
						{:else}
							<p class="m-0 text-fg-muted">{mod.on ? "On for you." : "Off for you."} {mod.installs.find((i) => i.scope === "workspace")?.enabled ? "On in this workspace." : ""}</p>
							<div class="flex flex-wrap gap-2">
								{#if !mod.on}<Button variant="secondary" size="sm" loading={editor.busy === "on:user"} onclick={() => void editor.turnOn("user")}>Just me</Button>{/if}
								{#if canEdit && !mod.installs.find((i) => i.scope === "workspace")?.enabled}<Button variant="primary" size="sm" loading={editor.busy === "on:workspace"} onclick={() => void editor.turnOn("workspace")}>Turn on for the workspace</Button>{/if}
							</div>
						{/if}
						<a href={`${base}/mods/${mod.id}`} class="text-accent-text">Its page: history, setup and webhooks</a>
					</section>
				{/if}
			</aside>
		</div>
	{/if}
</div>
