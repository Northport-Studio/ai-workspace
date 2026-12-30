<script lang="ts">
	/*
	 * The editor in Files (A24): a file opened with `?edit`, in the code editor (Monaco), at `?line=` if given. Read at a
	 * ref that is not the branch checked out here, it is only read, under "Viewing <ref> at <sha> · read only · Switch
	 * to a branch"; a phone reads it in the highlighted file view instead of Monaco. Stateless: `FilesEditState` reads
	 * and saves.
	 */
	import { Button, FilePreview, Icon, Spinner } from "@yard/shared/ui";
	import CodeEditor from "./CodeEditor.svelte";
	import { refBanner } from "./files-edit.ts";

	interface Props {
		/** The file's name and path under Files. */
		name: string;
		path: string;
		status: "idle" | "loading" | "ready" | "missing" | "binary" | "error";
		error?: string | null;
		text: string;
		/** Why it is only read; null when it can be written. */
		readOnly: "phone" | "ref" | "reference" | "viewer" | "too-large" | null;
		ref?: string | null;
		sha?: string | null;
		/** Where "Switch to a branch" goes: the file as it is on the branch checked out here. */
		switchHref?: string | null;
		/** Back to the folder, and the file without the editor. */
		folderHref: string;
		line?: number | null;
		phone?: boolean;
		/** The phone's file view: highlighted lines. */
		lines?: string[] | null;
		dirty?: boolean;
		saving?: boolean;
		onchange: (text: string) => void;
		onsave: () => void;
		onretry?: () => void;
	}

	let { name, path, status, error = null, text, readOnly, ref = null, sha = null, switchHref = null, folderHref, line = null, phone = false, lines = null, dirty = false, saving = false, onchange, onsave, onretry }: Props = $props();

	const NOTES = {
		reference: "A repository's reference clone · read only · make changes in a project's worktree",
		viewer: "Read only · you can look at this project's files, not change them",
		"too-large": "Only the start of this file was read · read only",
		phone: "Read only on a phone",
		ref: "Read at a past version · read only",
	} as const;
	const reveal = $derived(line ? { line } : null);
</script>

<div class="files-editor" data-files-editor={path} data-read-only={readOnly ?? "no"}>
	<div class="head">
		<a class="p-btn ghost sm" href={folderHref} aria-label="Back to the folder"><Icon name="arrow-left" size={14} /></a>
		<Icon name="file-code" size={14} />
		<span class="p-ell name">{name}</span>
		<span class="p-ell p-c3 mono">{path}</span>
		<span class="grow"></span>
		{#if !readOnly && status === "ready"}
			<span class="p-c3 state" aria-live="polite">{saving ? "Saving…" : dirty ? "Not saved" : "Saved"}</span>
			<Button size="sm" variant="primary" disabled={!dirty} loading={saving} onclick={() => onsave()}>Save</Button>
		{/if}
	</div>

	{#if readOnly === "ref" && ref}
		<div class="p-banner neutral" role="status" data-files-editor-ref={ref}>
			<Icon name="git-branch" size={14} />
			<span class="p-banner-text">{refBanner(ref, sha)}</span>
			{#if switchHref}<span class="p-banner-actions"><a class="p-btn sm" href={switchHref}>Switch to a branch</a></span>{/if}
		</div>
	{:else if readOnly}
		<div class="p-banner neutral" role="status"><Icon name="lock" size={14} /><span class="p-banner-text">{NOTES[readOnly]}</span></div>
	{/if}

	<div class="body">
		{#if status === "loading" || status === "idle"}
			<div class="p-c2 note"><Spinner />Reading {name}…</div>
		{:else if status === "missing"}
			<div class="p-empty"><div class="p-empty-title">{name} is not there{ref ? ` at ${ref}` : ""}</div><div class="p-empty-text"><a href={folderHref}>Back to the folder</a></div></div>
		{:else if status === "binary"}
			<div class="p-empty"><div class="p-empty-title">{name} is not a text file</div><div class="p-empty-text">It opens in the folder's inspector. <a href={folderHref}>Back to the folder</a></div></div>
		{:else if status === "error"}
			<div class="p-empty">
				<div class="p-empty-title">{name} could not be read</div>
				<div class="p-empty-text">{error}</div>
				{#if onretry}<Button size="sm" variant="secondary" onclick={() => onretry()}>Try again</Button>{/if}
			</div>
		{:else if phone}
			<FilePreview kind="code" {name} mode="full" scroll line={line ?? 0} text={{ status: "ready", text, truncated: readOnly === "too-large", lines: lines ?? undefined }} />
		{:else}
			<CodeEditor value={text} {path} {reveal} readOnly={!!readOnly} {onchange} {onsave} />
		{/if}
	</div>
</div>

<style>
	.files-editor {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		height: 100%;
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
		padding: var(--s2) var(--s3);
		box-shadow: inset 0 -1px 0 var(--line);
	}
	.name {
		font-weight: 500;
		flex: none;
		max-width: 40%;
	}
	.mono {
		font-family: var(--font-mono);
		font-size: var(--text-sm);
	}
	.grow {
		flex: 1;
	}
	.state {
		font-size: var(--text-sm);
	}
	.body {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		overflow: auto;
	}
	.note {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s4);
		font-size: var(--text-sm);
	}
</style>
