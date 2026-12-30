<script lang="ts">
	import type { Snippet } from "svelte";
	import type { FileCopy, FileVersion } from "@yard/shared/contract";
	import { Badge, Button, Icon, IconButton, KeyValue, Skeleton, type KeyValueRow } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui/icons.ts";
	import { versionWhen, versionWho } from "#lib/library/doc-history.svelte.ts";
	import type { FolderRow } from "./listing.ts";
	import type { PreviewKind } from "./preview-kind.ts";
	import type { TextPreview } from "./preview.svelte.ts";
	import { bundleType, iconOf, nameSplit } from "./row-look.ts";

	/**
	 * The Files inspector (A9): the selected entry's head and preview, its actions, its properties, which machines
	 * have a copy (DM·sync) and its last versions (DM·history) with Restore. Pane's `.p-inspector` beside the table,
	 * or the body of the shell's right panel Inspector tab. Stateless: `FileInspectorState` hands its fields down.
	 */
	let {
		row,
		count = 1,
		kind = null,
		url = null,
		text = null,
		props = [],
		copies = [],
		copiesLoading = false,
		copiesError = null,
		versions = [],
		versionsLoading = false,
		versionsError = null,
		confirm = null,
		busy = false,
		openHref = null,
		onrename,
		ontrash,
		oncopypath,
		onhistory,
		onrestore,
		onconfirm,
		oncancel,
		onclose,
		comments,
		views,
	}: {
		row: FolderRow | null;
		/** How many entries are selected: more than one shows the count, not one file. */
		count?: number;
		kind?: PreviewKind | null;
		/** The file's bytes (preview, Download). */
		url?: string | null;
		text?: TextPreview | null;
		props?: KeyValueRow[];
		copies?: FileCopy[];
		copiesLoading?: boolean;
		copiesError?: string | null;
		versions?: FileVersion[];
		versionsLoading?: boolean;
		versionsError?: string | null;
		/** A version waiting for Restore's yes. */
		confirm?: string | null;
		busy?: boolean;
		/** Where Open goes: a bundle's object page, a folder. */
		openHref?: string | null;
		onrename: () => void;
		ontrash: () => void;
		oncopypath: () => void;
		/** All versions, with their text (`DocHistory`). */
		onhistory: () => void;
		onrestore: (id: string) => void;
		onconfirm: () => void;
		oncancel: () => void;
		onclose?: () => void;
		/** The file's comments (F50, A10): `ObjectCommentsView`, under Versions. */
		comments?: Snippet;
		/** The mods' views for a file (the `files.view` slot's `SlotHost`), under Comments; it draws nothing without one. */
		views?: Snippet;
	} = $props();

	const MACHINE_ICON: Record<FileCopy["role"], IconName> = { primary: "monitor", on_demand: "laptop", runner_only: "server" };
	const kindWords = $derived(row ? [row.kind, ...(row.dir ? [] : [props.find((p) => p.key === "Size")?.value ?? ""])].filter(Boolean).join(" · ") : "");
</script>

<aside class="p-inspector insp" aria-label="Inspector" data-files-inspector>
	{#if !row}
		<div class="sec empty">
			<Icon name={count > 1 ? "copy" : "mouse-pointer-2"} />
			<span class="p-c3">{count > 1 ? `${count} items selected` : "Select a file to see it here"}</span>
		</div>
	{:else}
		{@const [stem, ext] = nameSplit(row)}
		<div class="sec">
			<div class="head">
				{#if row.bundle}
					<span class="p-bicon lg" data-type={bundleType(row)}><Icon name={iconOf(row)} /></span>
				{:else}
					<span class="p-bicon lg" data-type={row.dir ? "repo" : "media"}><Icon name={iconOf(row)} /></span>
				{/if}
				<div class="who">
					<span class="title p-ell">{stem}{#if ext}<span class="p-ext">{ext}</span>{/if}</span>
					<span class="p-c3 p-sm">{kindWords}</span>
				</div>
				{#if onclose}<IconButton size={24} label="Close the inspector" onclick={onclose}><Icon name="x" size="sm" /></IconButton>{/if}
			</div>
			{#if url && kind}
				<div class="prev" data-preview={kind}>
					{#if kind === "image"}
						<img src={url} alt={row.name} />
					{:else if kind === "video"}
						<!-- svelte-ignore a11y_media_has_caption -->
						<video src={url} controls preload="metadata"></video>
					{:else if kind === "audio"}
						<audio src={url} controls preload="metadata"></audio>
					{:else if kind === "markdown" || kind === "text" || kind === "code"}
						{#if !text || text.status === "loading"}
							<div class="pad">{#each [90, 70, 80] as w (w)}<Skeleton width="{w}%" />{/each}</div>
						{:else if text.status === "ready" && kind === "markdown" && text.html}
							<div class="md p-prose">{@html text.html}</div>
						{:else if text.status === "ready"}
							<pre class="code">{text.text.split("\n").slice(0, 40).join("\n")}</pre>
						{:else}
							<div class="pad p-c3 p-sm">{text.status === "binary" ? "Not text: download it to open." : "The preview could not be read."}</div>
						{/if}
					{:else}
						<div class="pad glyph"><Icon name={iconOf(row)} /><span class="p-c3 p-sm">{kind === "pdf" ? "PDF" : "No preview"}</span></div>
					{/if}
				</div>
			{/if}
			<div class="acts">
				{#if openHref}<Button size="sm" variant="primary" icon="arrow-up-right" href={openHref}>Open</Button>{/if}
				{#if url}<Button size="sm" icon="download" href={url}>Download</Button>{/if}
				<Button size="sm" icon="pencil" onclick={onrename}>Rename</Button>
				<Button size="sm" icon="link" onclick={oncopypath}>Copy path</Button>
				<IconButton size={24} variant="danger" label="Move to Trash" class="trash" onclick={ontrash}><Icon name="trash-2" size="sm" /></IconButton>
			</div>
		</div>

		<div class="sec">
			<KeyValue rows={props} layout="grid" />
		</div>

		<div class="sec" data-files-copies>
			<div class="p-h4">Copies</div>
			{#if copiesError}
				<span class="p-c3 p-sm">{copiesError}</span>
			{:else if copiesLoading && !copies.length}
				<Skeleton width="70%" />
			{:else if !copies.length}
				<span class="p-c3 p-sm">No machine has this project yet.</span>
			{:else}
				{#each copies as copy (copy.machineId)}
					<div class="p-syncrow" class:is-off={!copy.online}>
						<Icon name={MACHINE_ICON[copy.role]} />
						<span class="p-syncrow-name">{copy.name}</span>
						{#if copy.home}<Badge tone="accent">Home</Badge>{:else if copy.role === "primary"}<Badge tone="accent">Primary</Badge>{/if}
						<span class="p-syncrow-meta">
							{#if copy.state === "full"}<Icon name="circle-check" size="sm" class="p-t-success" />{/if}{copy.label}
						</span>
					</div>
				{/each}
			{/if}
		</div>

		<div class="sec" data-files-versions>
			<div class="vhead">
				<div class="p-h4">Versions</div>
				{#if versions.length}<Button size="sm" variant="ghost" icon="history" onclick={onhistory}>All versions</Button>{/if}
			</div>
			{#if versionsError}
				<span class="p-c3 p-sm">{versionsError}</span>
			{:else if versionsLoading && !versions.length}
				<Skeleton width="80%" /><Skeleton width="60%" />
			{:else if !versions.length}
				<span class="p-c3 p-sm">{row.dir && !row.bundle ? "A folder's versions are its files'." : "No saved versions yet: they come with each commit."}</span>
			{:else}
				<ol class="vlist">
					{#each versions as v, i (v.id)}
						<li class="v" data-version={v.id}>
							<Icon name={v.source === "snapshot" ? "save" : "git-commit-horizontal"} size="sm" />
							<div class="vtext">
								<span class="p-ell">{v.message || "Saved"}</span>
								<span class="p-c3 p-sm">{versionWhen(v.date)} · {versionWho(v)}{#if v.short} · <span class="p-mono">{v.short}</span>{/if}</span>
							</div>
							{#if i === 0}
								<span class="p-c3 p-sm now">Current</span>
							{:else if confirm === v.id}
								<span class="yes">
									<Button size="sm" variant="primary" loading={busy} onclick={onconfirm}>Restore</Button>
									<Button size="sm" variant="ghost" onclick={oncancel}>Keep</Button>
								</span>
							{:else}
								<Button size="sm" variant="ghost" icon="rotate-ccw" disabled={busy} onclick={() => onrestore(v.id)}>Restore</Button>
							{/if}
						</li>
					{/each}
				</ol>
			{/if}
		</div>

		{#if comments}
			<div class="sec" data-files-comments>
				<div class="p-h4">Comments</div>
				{@render comments()}
			</div>
		{/if}
		{#if views}
			<div class="sec" data-files-views>{@render views()}</div>
		{/if}
	{/if}
</aside>

<style>
	.insp {
		overflow: auto;
		min-width: 0;
	}
	.sec {
		padding: 12px 14px;
		border-bottom: 1px solid var(--line);
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.sec:last-child {
		border-bottom: 0;
	}
	.sec.empty {
		align-items: center;
		justify-content: center;
		padding: 40px 14px;
		color: var(--text-3);
		border-bottom: 0;
	}
	.head {
		display: flex;
		gap: 10px;
		align-items: center;
		min-width: 0;
	}
	.who {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
	}
	.title {
		font-size: var(--text-lg);
		font-weight: 600;
	}
	.title .p-ext {
		font-weight: 400;
	}
	.prev {
		position: relative;
		border-radius: var(--r-2);
		overflow: hidden;
		box-shadow: 0 0 0 1px var(--line);
		max-height: 260px;
		background: var(--sunken);
	}
	.prev img,
	.prev video {
		display: block;
		width: 100%;
		max-height: 260px;
		object-fit: contain;
	}
	.prev audio {
		width: 100%;
	}
	.md {
		padding: 8px 12px;
		max-height: 260px;
		overflow: hidden;
		font-size: var(--text-sm);
		background: var(--bg);
	}
	.code {
		margin: 0;
		padding: 8px 10px;
		font: var(--text-sm) / 1.45 var(--font-mono);
		max-height: 260px;
		overflow: hidden;
		white-space: pre;
		background: var(--bg);
	}
	.pad {
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.glyph {
		align-items: center;
		color: var(--text-3);
	}
	.acts {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		align-items: center;
	}
	.acts :global(.trash) {
		margin-left: auto;
	}
	.vhead {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.vlist {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.v {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
		min-width: 0;
	}
	.v > :global(.p-i) {
		color: var(--text-3);
		flex: none;
	}
	.vtext {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
	}
	.now {
		flex: none;
	}
	.yes {
		display: inline-flex;
		gap: 4px;
		flex: none;
	}
</style>
