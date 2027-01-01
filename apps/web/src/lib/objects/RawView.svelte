<script lang="ts">
	/*
	 * Raw on an object page (plan A5, §2.1): the bundle as folder and files on the left (`.meta/` shown), the open files
	 * in tabs of Monaco on the right, an edit bar while a file has changes, and the status bar with the schema check.
	 * Save stays off while the schema finds an error. State: `raw.svelte.ts`, made by the page and given here.
	 */
	import { Banner, Button, DocTabs, Icon, Spinner, StatusBar, StatusItem, type DocTab } from "@yard/shared/ui";
	import CodeEditor from "#lib/code/CodeEditor.svelte";
	import { formatBytes, plural } from "@yard/shared";
	import { changedLines, formatOf, rawTreeRows, type RawEditState } from "./raw.svelte.ts";

	interface Props {
		raw: RawEditState;
		/** The bundle's folder name: `recorder-spec.ydoc`. */
		name: string;
		/** What View opens it as again: "a doc". */
		viewAs?: string;
	}

	let { raw, name, viewAs = "the object" }: Props = $props();

	let folded = $state<string[]>([]); // ui-state: folded folders of the bundle's tree; all open at first (bundles are small)
	let cursor = $state<{ line: number; col: number } | null>(null); // ui-state: where the editor's caret is

	const rows = $derived(rawTreeRows(raw.entries).filter((row) => !folded.some((f) => row.path.startsWith(`${f}/`))));
	const tabs = $derived<DocTab[]>(raw.tabs.map((path) => ({ id: path, title: path.slice(path.lastIndexOf("/") + 1), icon: path.endsWith(".json") ? "braces" : "file-text", dirty: raw.isDirty(path) })));
	const buffer = $derived(raw.current);
	const issues = $derived(raw.issues);
	const edited = $derived(buffer ? changedLines(buffer.base, buffer.text) : []);
	const suffix = $derived(name.includes(".") ? name.slice(name.lastIndexOf(".")) : "");
	const base = $derived(suffix ? name.slice(0, -suffix.length) : name);

	function toggleFolder(path: string) {
		folded = folded.includes(path) ? folded.filter((f) => f !== path) : [...folded, path];
	}
</script>

<div class="raw" data-raw-view>
	<aside class="files" aria-label="Files of {name}">
		<div class="head">
			<span class="p-bundle"><Icon name="folder" class="p-i sm" /><span class="p-bundle-name">{base}</span>{#if suffix}<span class="p-ext">{suffix}</span>{/if}</span>
			<span class="p-c3 p-sm">{plural(raw.summary.files, "file")} · {formatBytes(raw.summary.size)}</span>
		</div>
		<div class="p-tree tree" role="tree" aria-label="Bundle files">
			{#each rows as row (row.path)}
				<button
					type="button"
					class={["p-row", row.path === raw.path && "is-selected"]}
					role="treeitem"
					aria-selected={row.path === raw.path}
					aria-expanded={row.dir ? !folded.includes(row.path) : undefined}
					style="--lvl:{row.depth}"
					onclick={() => (row.dir ? toggleFolder(row.path) : void raw.open(row.path))}
				>
					{#if row.dir}
						<span class="p-tw"><Icon name="chevron-right" class="p-i" /></span>
						<Icon name={folded.includes(row.path) ? "folder" : "folder-open"} class="p-i folder" />
					{:else}
						<span class="p-tw"></span>
						<Icon name={row.name.endsWith(".json") ? "braces" : row.name.endsWith(".md") ? "file-text" : "file"} class="p-i" />
					{/if}
					<span class="p-row-title">{row.name}</span>
					{#if row.note}<span class="p-row-meta" data-raw-note>{row.note}</span>{/if}
					{#if !row.dir && raw.isDirty(row.path)}<span class="p-dot-c dirty" aria-label="edited"></span>{/if}
					{#if row.dir}<span class="p-row-meta p-num" aria-label={plural(row.children ?? 0, "entry", "entries")}>{row.children}</span>{:else}<span class="p-row-meta">{formatBytes(row.size)}</span>{/if}
				</button>
			{/each}
		</div>
		<p class="foot p-c3 p-sm">Raw shows every file in the bundle, .meta/ included. View opens it as {viewAs} again.</p>
	</aside>

	<section class="edit" aria-label="Raw file">
		{#if tabs.length}
			<DocTabs {tabs} active={raw.path ?? ""} closable label="Open files" onselect={(id) => void raw.open(id)} onclose={(id) => raw.close(id)} />
		{/if}
		{#if raw.error}
			<div class="note"><Banner tone="red">{raw.error}</Banner></div>
		{:else if raw.loading && !buffer}
			<div class="empty"><Spinner size={16} /></div>
		{:else if buffer}
			{#if buffer.locked}<div class="note"><Banner tone="info">{buffer.locked}</Banner></div>{/if}
			{#if raw.refused}<div class="note"><Banner tone="red">{raw.refused}</Banner></div>{/if}
			<div class="editor">
				<CodeEditor value={buffer.text} path={buffer.path} readOnly={!!buffer.locked} minimap changed={edited} oncursor={(at) => (cursor = at)} onchange={(text) => raw.edit(text)} onsave={() => void raw.save()} />
			</div>
			{#if raw.isDirty(buffer.path)}
				<div class="editbar" data-raw-editbar>
					<span class="p-sm">Edited · {raw.changes} {raw.changes === 1 ? "change" : "changes"}</span>
					{#if issues.length}<span class="p-sm err">{issues.length} {issues.length === 1 ? "error" : "errors"} · fix it to save</span>{/if}
					<span class="grow"></span>
					<Button variant="ghost" size="sm" onclick={() => raw.revert()}>Revert</Button>
					<Button variant="primary" size="sm" icon="save" disabled={!raw.canSave} loading={raw.saving} label="Save (⌘S)" onclick={() => void raw.save()}>Save</Button>
				</div>
			{/if}
			<StatusBar>
				{#if raw.schema}
					{#if issues.length}
						<StatusItem icon="circle-alert" tone="err" label="{issues.length} {issues.length === 1 ? 'error' : 'errors'}: {issues[0]?.path ? `${issues[0].path}: ` : ''}{issues[0]?.message}" />
					{:else}
						<StatusItem icon="check" tone="ok" label="Valid {raw.schema}" />
					{/if}
				{/if}
				<StatusItem label={formatOf(buffer.path)} />
				{#snippet right()}
					{#if cursor}<StatusItem label="Ln {cursor.line}, Col {cursor.col}" data-raw-cursor />{/if}
					<StatusItem label="Spaces: 2" />
					<StatusItem label="UTF-8" />
				{/snippet}
			</StatusBar>
		{:else}
			<div class="empty p-c3 p-sm">Pick a file on the left.</div>
		{/if}
	</section>
</div>

<style>
	.raw {
		display: grid;
		grid-template-columns: 260px minmax(0, 1fr);
		flex: 1;
		min-height: 0;
	}
	.files {
		display: flex;
		flex-direction: column;
		min-height: 0;
		border-right: 1px solid var(--line);
		background: var(--panel);
	}
	.head {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.tree {
		flex: 1;
		overflow: auto;
		padding: var(--s1) 0;
	}
	.tree .p-row {
		width: 100%;
		border: 0;
		text-align: left;
		font: inherit;
		cursor: pointer;
	}
	/* Only a row Pane does not fill: the selected row keeps Pane's colours (the accent, its text on it). */
	.tree .p-row:not(:global(.is-selected)):not(:hover) {
		background: none;
		color: inherit;
	}
	.dirty {
		--c: var(--accent);
	}
	.foot {
		margin: 0;
		padding: var(--s3);
		border-top: 1px solid var(--line);
	}
	.edit {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	.editor {
		display: flex;
		flex: 1;
		min-height: 240px;
	}
	.note {
		padding: var(--s2) var(--s3) 0;
	}
	.editbar {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s2) var(--s3);
		border-top: 1px solid var(--line);
		background: var(--panel);
	}
	.err {
		color: var(--danger);
	}
	.grow {
		flex: 1;
	}
	.empty {
		display: grid;
		flex: 1;
		place-items: center;
	}
	@media (max-width: 640px) {
		.raw {
			grid-template-columns: 1fr;
			grid-template-rows: auto 1fr;
		}
		.files {
			max-height: 40vh;
			border-right: 0;
			border-bottom: 1px solid var(--line);
		}
	}
</style>
