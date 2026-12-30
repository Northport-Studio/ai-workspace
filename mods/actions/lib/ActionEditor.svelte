<script lang="ts">
	/*
	 * An action's files in an editor (`/actions/<slug>/edit`): the breadcrumb, the branch the edits go to with how many
	 * files changed, Discard, Test run and "Commit as vN" with its message; the files at the left (a select above the
	 * editor on a narrow window), the open file in Monaco, and at the right what the file uses (tools, secrets, the files
	 * it reads and writes) with "Ask an agent about this file". The model (`ActionEditorState`) does the reading and saving.
	 */
	import { Banner, Button, EmptyState, Icon, Select, Spinner, TextField } from "@yard/shared/ui";
	import CodeEditor from "@yard/web/lib/code/CodeEditor.svelte";
	import type { ActionEditorState } from "./editor.svelte.ts";
	import { bytes } from "./format.ts";

	interface Props {
		editor: ActionEditorState;
		/** `/<org>/w/<workspace>`. */
		base: string;
		/** "Ask an agent about this file": the page's chat gets a question started. */
		onask?: (path: string) => void;
	}

	let { editor, base, onask }: Props = $props();

	const action = $derived(editor.action);
	const actionHref = $derived(action ? `${base}/actions/${encodeURIComponent(action.slug)}` : `${base}/actions`);
	const canEdit = $derived(editor.options.canEdit());
	const language = (path: string) => {
		const ext = path.split(".").pop()?.toLowerCase() ?? "";
		return ({ py: "Python", sh: "Shell", yaml: "YAML", yml: "YAML", js: "JavaScript", ts: "TypeScript", json: "JSON", md: "Markdown", txt: "Text" } as Record<string, string>)[ext] ?? (ext ? ext.toUpperCase() : "File");
	};
	const chips = $derived([
		{ label: "Tools", items: editor.uses.tools, writes: false },
		{ label: "Secrets", items: editor.uses.secrets, writes: false },
		{ label: "Reads", items: editor.uses.reads, writes: false },
		{ label: "Writes", items: editor.uses.writes, writes: true },
	]);
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="action-editor">
	<header class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-3 max-sm:px-4">
		<nav class="flex min-w-0 flex-1 items-center gap-1.5 text-body text-fg-muted" aria-label="Breadcrumb">
			<Icon name="zap" size={14} class="flex-none" />
			<a href={`${base}/actions`} class="flex-none text-fg-muted no-underline hover:underline">Actions</a>
			<Icon name="chevron-right" size={12} class="flex-none" />
			<a href={actionHref} class="min-w-0 truncate text-fg-muted no-underline hover:underline">{action?.title ?? "Action"}</a>
			<Icon name="chevron-right" size={12} class="flex-none" />
			<span class="flex-none text-fg">Edit</span>
		</nav>
		{#if action}
			<span class="flex min-w-0 items-center gap-1.5 text-small text-fg-muted" data-editor-branch={editor.branch}>
				<Icon name="git-branch" size={14} class="flex-none" /><span class="min-w-0 truncate font-mono">{editor.branch}</span>
				<span class="flex-none" data-editor-changed={editor.changed.length}>· {editor.changed.length} changed</span>
			</span>
			<div class="flex min-w-0 flex-wrap items-center gap-2">
				<TextField size="sm" ariaLabel="Commit message" placeholder="What changed" value={editor.message} disabled={!canEdit} oninput={(value) => (editor.message = value)} onenter={() => void editor.commit()} class="w-56 max-sm:w-full" />
				<Button variant="secondary" size="sm" disabled={!editor.dirty || editor.committing} onclick={() => editor.discard()}>Discard</Button>
				<Button variant="secondary" size="sm" loading={editor.testing} disabled={!canEdit || (!editor.dirty && !editor.proposed)} title={!editor.dirty && !editor.proposed ? "Change a file first" : "Commits the change and runs it as a test"} onclick={() => void editor.testRun()}><Icon name="play" size={14} />Test run</Button>
				<Button variant="primary" size="sm" loading={editor.committing} disabled={!canEdit || !editor.dirty} onclick={() => void editor.commit()}><Icon name="git-commit-horizontal" size={14} /><span data-editor-commit>Commit as v{editor.nextVersion}</span></Button>
			</div>
		{/if}
	</header>

	{#if editor.loading}
		<div class="flex flex-1 items-center justify-center p-10"><Spinner size={16} /></div>
	{:else if editor.error || !action}
		<div class="p-6"><Banner tone="red">The action could not be read{editor.error ? `: ${editor.error}` : "."}</Banner></div>
	{:else}
		{#if editor.proposed}
			<div class="border-b border-line px-5 py-2 text-small text-fg-muted max-sm:px-4" data-editor-proposed>
				Committed as a proposal on <span class="font-mono">{editor.proposed.branch}</span>.
				<a href={`${actionHref}?tab=versions`} class="text-accent-text underline">See it in Versions</a>
			</div>
		{/if}
		<div class="flex min-h-0 min-w-0 flex-1">
			<aside class="flex w-56 flex-none flex-col gap-1 overflow-y-auto border-r border-line p-3 max-md:hidden" aria-label="Files">
				<h2 class="m-0 px-2 pb-1 text-small font-semibold text-fg-muted">Files</h2>
				{#each editor.files as file (file.path)}
					{@const changed = editor.changed.includes(file.path)}
					<button type="button" class={["flex min-w-0 items-center gap-2 rounded-control border-none px-2 py-1.5 text-left font-mono text-small", editor.open === file.path ? "bg-surface-active text-fg" : "bg-transparent text-fg hover:bg-surface-hover"]} aria-current={editor.open === file.path ? "true" : undefined} title={`${file.path} · ${bytes(file.size)}`} onclick={() => void editor.select(file.path)} data-editor-file={file.path}>
						<Icon name="file" size={14} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate">{file.path}</span>
						{#if changed}<span class="flex-none font-sans font-semibold text-warn-text" title="Changed">M</span>{:else}<span class="flex-none font-sans text-fg-muted">{bytes(file.size)}</span>{/if}
					</button>
				{:else}
					<p class="m-0 px-2 text-small text-fg-muted">No files yet.</p>
				{/each}
			</aside>

			<section class="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="File">
				<div class="flex min-w-0 flex-wrap items-center gap-2 border-b border-line px-4 py-2">
					<div class="w-full md:hidden">
						<Select hideLabel label="File" full value={editor.open ?? ""} options={editor.files.map((f) => ({ value: f.path, label: `${editor.changed.includes(f.path) ? "● " : ""}${f.path}` }))} onchange={(path) => void editor.select(path)} />
					</div>
					{#if editor.open}
						<span class="min-w-0 truncate font-mono text-body font-semibold max-md:hidden">{editor.open}</span>
						<span class="flex-none text-small text-fg-muted">{language(editor.open)}{editor.changed.includes(editor.open) ? " · edited by you" : ""}</span>
						<span class="flex-1"></span>
						{#if editor.changed.includes(editor.open)}<Button variant="ghost" size="sm" onclick={() => editor.discard(editor.open!)}>Undo changes</Button>{/if}
						{#if onask}<Button variant="secondary" size="sm" onclick={() => onask(editor.open!)}><Icon name="message-square" size={14} />Ask an agent about this file</Button>{/if}
					{/if}
				</div>
				<div class="relative min-h-[320px] min-w-0 flex-1">
					{#if editor.opening}
						<div class="flex h-full items-center justify-center"><Spinner size={14} /></div>
					{:else if editor.open}
						<CodeEditor path={`actions/${action.slug}/${editor.open}`} value={editor.text} readOnly={!canEdit} onchange={(value) => editor.edit(value)} onsave={() => void editor.commit()} />
					{:else}
						<EmptyState title="No file open"><span>Pick a file at the left.</span></EmptyState>
					{/if}
				</div>
			</section>

			<aside class="flex w-64 flex-none flex-col gap-4 overflow-y-auto border-l border-line p-4 max-lg:hidden" aria-label="What it uses" data-editor-uses>
				<h2 class="m-0 text-small font-semibold text-fg-muted">Uses</h2>
				{#each chips as group (group.label)}
					{#if group.items.length}
						<div class="flex min-w-0 flex-col gap-1.5">
							<span class="text-small font-semibold">{group.label}</span>
							<div class="flex min-w-0 flex-wrap gap-1.5">
								{#each group.items as item (item)}<code class={["max-w-full truncate rounded-control px-1.5 py-0.5 font-mono text-small", group.writes ? "bg-info-bg text-info-text" : "border border-line bg-bg-subtle"]} title={item}>{item}</code>{/each}
							</div>
						</div>
					{/if}
				{/each}
				{#if chips.every((group) => !group.items.length)}<p class="m-0 text-small text-fg-muted">The steps of this action name no tools, secrets or files.</p>{/if}
				<p class="m-0 text-small text-fg-muted">Commits go to <span class="font-mono">{editor.branch}</span> as a proposed version; runs in progress keep their version.</p>
			</aside>
		</div>
	{/if}
</div>
