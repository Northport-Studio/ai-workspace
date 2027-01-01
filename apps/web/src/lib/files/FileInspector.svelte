<script lang="ts">
	import type { Snippet } from "svelte";
	import type { FileCopy, FileVersion } from "@yard/shared/contract";
	import { Badge, Button, Icon, IconButton, KeyValue, Menu, MenuDivider, MenuItem, Skeleton, type KeyValueRow } from "@yard/shared/ui";
	import { versionWhen, versionWho } from "#lib/library/doc-history.svelte.ts";
	import InsertIntoDoc from "#lib/library/InsertIntoDoc.svelte";
	import type { DocInsert } from "#lib/prototypes/doc-insert.svelte.ts";
	import Chip from "#lib/shell/chip/Chip.svelte";
	import type { FolderRow } from "./listing.ts";
	import type { MetaFile } from "./meta-file.ts";
	import type { PreviewKind } from "./preview-kind.ts";
	import type { TextPreview } from "./preview.svelte.ts";
	import type { ProvenanceRef } from "./provenance.svelte.ts";
	import { bundleType, iconOf, nameSplit } from "./row-look.ts";
	import { modelFormat } from "#lib/model/model-file.ts";
	import ModelPreview from "#lib/model/ModelPreview.svelte";
	import { type KeepChoice, MACHINE_ICON } from "./sync.ts";

	/** The preview's first lines, numbered (`.p-codeblock`). */
	const PREVIEW_LINES = 40;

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
		org = null,
		madeBy = [],
		attachedTo = [],
		meta = null,
		rawHref = null,
		storage = null,
		onattach,
		keep = null,
		onkeep,
		keepOn = null,
		onkeepon,
		keptOn = [],
		reveal = null,
		onreveal,
		insert = null,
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
		/** The org's slug, for the provenance chips. */
		org?: string | null;
		/** "Made by": the run, automation or item that wrote it. */
		madeBy?: ProvenanceRef[];
		/** "Attached to": the items it hangs on. */
		attachedTo?: ProvenanceRef[];
		/** A file Yard writes inside a bundle: Open raw and what checks it. */
		meta?: MetaFile | null;
		/** Where its text opens to edit by hand (Files' editor). */
		rawHref?: string | null;
		/** "How a project is stored", for anything in `.yard`. */
		storage?: { key: string; value: string }[] | null;
		/** "Attach to an item…": the item finder over this file. */
		onattach?: () => void;
		/** "Keep on this Mac" in the ⋯ menu: the desktop app's, null on the web. */
		keep?: { label: string; on: boolean; busy: boolean } | null;
		onkeep?: () => void;
		/** "Keep downloaded on" in the ⋯ menu on the web, with no machine of its own: the caller's computers (`keepChoices`). */
		keepOn?: { machines: KeepChoice[]; busy: boolean } | null;
		onkeepon?: (machineId: string) => void;
		/** The machines a Keep holds this entry on: "Kept" beside them under Copies. */
		keptOn?: string[];
		/** "Show in Finder": the desktop app's, null on the web. */
		reveal?: string | null;
		onreveal?: () => void;
		/** Insert into a doc: the file goes into one of the project's docs as a card; null for a folder or a bundle. */
		insert?: DocInsert | null;
	} = $props();

	// ui-state: the ⋯ menu's button while it is open.
	let menuAt = $state<HTMLElement | null>(null);
	const model = $derived(row && !row.dir ? modelFormat(row.name) : null);
	const kindWords = $derived(row ? [row.kind, ...(row.dir ? [] : [props.find((p) => p.key === "Size")?.value ?? ""])].filter(Boolean).join(" · ") : "");
	const lines = $derived(text?.status === "ready" ? text.text.split("\n").slice(0, PREVIEW_LINES) : []);
	const pick = (run: () => void) => () => {
		menuAt = null;
		run();
	};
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
			{#if url && model && row}
				<!-- A 3D model: the research viewport, imported as it opens. -->
				<ModelPreview src={url} format={model} name={row.name} open height={240} />
			{:else if url && kind}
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
							<pre class="p-codeblock code" data-files-preview-lines={lines.length}>{#each lines as line, i (i)}<span class="ln dim">{i + 1}</span>{line}{"\n"}{/each}</pre>
						{:else}
							<div class="pad p-c3 p-sm">{text.status === "binary" ? "Not text: download it to open." : "The preview could not be read."}</div>
						{/if}
					{:else}
						<div class="pad glyph"><Icon name={iconOf(row)} /><span class="p-c3 p-sm">{kind === "pdf" ? "PDF" : "No preview"}</span></div>
					{/if}
				</div>
			{/if}
			<div class="acts">
				{#if openHref}<Button size="sm" icon="arrow-up-right" href={openHref}>Open</Button>{/if}
				{#if url}<Button size="sm" icon="download" href={url}>Download</Button>{/if}
				{#if meta && rawHref}<Button size="sm" icon="file-code" href={rawHref} data-files-open-raw>Open raw</Button>{/if}
				<Button size="sm" icon="link" onclick={oncopypath}>Copy path</Button>
				{#if insert}<InsertIntoDoc {insert} variant="secondary" />{/if}
				{#if reveal && onreveal}<Button size="sm" icon="folder-open" onclick={onreveal} data-files-reveal>{reveal}</Button>{/if}
				<IconButton size={24} label="More" haspopup="menu" expanded={!!menuAt} class="more" onclick={(e) => (menuAt = menuAt ? null : (e.currentTarget as HTMLElement))} data-files-inspector-menu><Icon name="ellipsis" size="sm" /></IconButton>
			</div>
			{#if menuAt}
				<Menu anchor={menuAt} label="File" width={240} onclose={() => (menuAt = null)} data={{ "data-files-inspector-actions": "" }}>
					<MenuItem icon="pencil" shortcut="F2" onselect={pick(onrename)}>Rename</MenuItem>
					{#if onattach && !row.dir}<MenuItem icon="paperclip" onselect={pick(onattach)}>Attach to an item…</MenuItem>{/if}
					<MenuItem icon="history" onselect={pick(onhistory)}>Version history</MenuItem>
					<MenuItem icon="link" onselect={pick(oncopypath)}>Copy path</MenuItem>
					{#if keep && onkeep}
						<MenuDivider />
						<MenuItem icon="pin" checked={keep.on} toggle disabled={keep.busy} onselect={pick(onkeep)}>{keep.label}</MenuItem>
					{:else if keepOn?.machines.length && onkeepon}
						<MenuDivider />
						<MenuItem icon="pin" submenuLabel="Machines">
							Keep downloaded on
							{#snippet submenu()}
								{#each keepOn.machines as m (m.id)}
									<MenuItem checked={m.on} toggle disabled={keepOn.busy} onselect={pick(() => onkeepon(m.id))}>{m.name}</MenuItem>
								{/each}
							{/snippet}
						</MenuItem>
					{/if}
					{#if reveal && onreveal}<MenuItem icon="folder-open" onselect={pick(onreveal)}>{reveal}</MenuItem>{/if}
					<MenuDivider />
					<MenuItem icon="trash-2" tone="danger" onselect={pick(ontrash)}>Move to Trash</MenuItem>
				</Menu>
			{/if}
			{#if meta}
				<div class="p-alert info" data-files-meta-alert={meta.schema ?? ""}>
					<Icon name="info" />
					<div>
						<div class="p-alert-title">Written by Yard</div>
						<div>{meta.schema ? `Edits are checked against ${meta.schema}.` : `Part of ${meta.bundle.split("/").pop()}; its app reads it.`}</div>
					</div>
				</div>
			{/if}
		</div>

		<div class="sec">
			<KeyValue rows={props} layout="grid" />
			{#if org && (madeBy.length || attachedTo.length)}
				<dl class="p-kv" data-files-provenance>
					{#if madeBy.length}
						<dt>Made by</dt>
						<dd class="chips">{#each madeBy as ref (ref.id)}<Chip {org} object={ref.id} fallback={{ kind: ref.kind, title: ref.label }} />{/each}</dd>
					{/if}
					{#if attachedTo.length}
						<dt>Attached to</dt>
						<dd class="chips">{#each attachedTo as ref (ref.id)}<Chip {org} object={ref.id} fallback={{ kind: ref.kind, title: ref.label, key: ref.label }} />{/each}</dd>
					{/if}
				</dl>
			{/if}
		</div>

		{#if storage}
			<div class="sec" data-files-storage>
				<div class="p-h4">How a project is stored</div>
				<dl class="p-kv">
					{#each storage as s (s.key)}<dt class="p-mono">{s.key}</dt><dd>{s.value}</dd>{/each}
				</dl>
			</div>
		{/if}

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
						{#if keptOn.includes(copy.machineId)}<span class="p-where local" title="Kept downloaded on {copy.name}" data-files-kept-on={copy.machineId}><Icon name="pin" size="sm" />Kept</span>{/if}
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
	.acts :global(.more) {
		margin-left: auto;
	}
	.p-kv dd {
		margin: 0;
		min-width: 0;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.code .ln {
		display: inline-block;
		width: 3ch;
		margin-right: 1ch;
		text-align: end;
		user-select: none;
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
