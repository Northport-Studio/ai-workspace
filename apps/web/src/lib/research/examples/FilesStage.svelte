<script lang="ts">
	/*
	 * The files viewer: one file of the example at a time, each drawn by what it is (FileView), a switcher when the
	 * bundle has more than one, and Open, Download and "Open in Files" for the file shown. What any example opens in
	 * when it is no 3D scene and no page (viewer-choice.ts).
	 */
	import type { Snippet } from "svelte";
	import { EmptyState, Icon } from "@yard/shared/ui";
	import FileView from "./FileView.svelte";
	import type { ExampleView } from "./manifest.ts";
	import { FORMAT_LABEL, fileFormat, type ModViewer } from "./viewer-choice.ts";

	interface Props {
		example: ExampleView;
		/** The file shown. */
		file: string | null;
		onfile: (path: string) => void;
		texts: Readonly<Record<string, string>>;
		/** URLs the browser can load, by path. */
		urls: Readonly<Record<string, string>>;
		/** Files that could not be read, why, by path. */
		failed: Readonly<Record<string, string>>;
		mods?: readonly ModViewer[];
		modView?: Snippet<[string, string]>;
		/** Open and Download. */
		fileHref?: (path: string) => string | undefined;
		/** The example's folder in Files. */
		filesHref?: string;
		onmessage?: (data: unknown) => void;
		compact?: boolean;
	}

	let { example, file, onfile, texts, urls, failed, mods = [], modView, fileHref, filesHref, onmessage, compact = false }: Props = $props();

	const files = $derived(example.files.filter((f) => f.path !== "example.json"));
	// Open and Download: the file's loadable URL when there is one, else the link the host gives.
	const href = $derived(file ? (urls[file] ?? fileHref?.(file)) : undefined);
	const name = $derived(file?.split("/").pop() ?? "");
</script>

<div class="fs" data-example-files>
	<div class="bar">
		{#if files.length > 1}
			<select class="p-select sm pick" aria-label="File" value={file ?? ""} onchange={(e) => onfile(e.currentTarget.value)} data-example-file-switch>
				{#each files as f (f.path)}<option value={f.path}>{f.path} · {FORMAT_LABEL[fileFormat(f.path)]}</option>{/each}
			</select>
		{:else if file}
			<span class="p-ell path">{file}</span>
		{/if}
		{#if file}<span class="p-badge outline">{FORMAT_LABEL[fileFormat(file)]}</span>{/if}
		<span class="grow"></span>
		{#if href}
			<a class="p-btn ghost sm" {href} target="_blank" rel="noreferrer" title="Open {name} in a new tab"><Icon name="external-link" size={14} />{#if !compact}Open{/if}</a>
			<a class="p-btn ghost sm" {href} download={name} title="Download {name}"><Icon name="download" size={14} />{#if !compact}Download{/if}</a>
		{/if}
		{#if filesHref}
			<a class="p-btn ghost sm" href={filesHref} title="The example's folder in Files"><Icon name="folder-open" size={14} />{#if !compact}Open in Files{/if}</a>
		{/if}
	</div>
	{#if !file}
		<div class="center"><EmptyState size="page" icon="files" title="No files yet">The example has no files to show.</EmptyState></div>
	{:else}
		{#key file}
			<FileView {example} path={file} {texts} url={urls[file]} error={failed[file]} {mods} {modView} {href} {onmessage} {compact} />
		{/key}
	{/if}
</div>

<style>
	.fs {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		min-height: 0;
		min-width: 0;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: var(--s2);
		flex-wrap: wrap;
		min-width: 0;
	}
	.bar :global(.p-btn) {
		gap: var(--s1);
	}
	.pick {
		max-width: 360px;
		min-width: 0;
	}
	.path {
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		min-width: 0;
	}
	.grow {
		flex: 1;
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
</style>
