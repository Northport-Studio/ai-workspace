<script lang="ts">
	import type { FileVersion, FileVersionContent } from "@yard/shared/contract";
	import { Badge, Button, EmptyState, Icon, Skeleton } from "@yard/shared/ui";
	import { versionWhen, versionWho } from "./doc-history.svelte.ts";

	/**
	 * A doc's or a file's version history (A34, DM·history): every commit that changed it and every snapshot its
	 * bundle keeps in `.meta/history/`, newest first; the text of the one picked; Restore with a yes. Stateless over
	 * `DocHistoryState`, which the page makes.
	 */
	let {
		title,
		versions,
		truncated = false,
		loading = false,
		error = null,
		outdated = false,
		open = null,
		content = null,
		contentLoading = false,
		contentError = null,
		confirm = null,
		busy = false,
		runHref,
		onpick,
		onrestore,
		onconfirm,
		oncancel,
		onclose,
	}: {
		/** What the history is of ("Pricing.ydoc"). */
		title: string;
		versions: FileVersion[];
		truncated?: boolean;
		loading?: boolean;
		error?: string | null;
		outdated?: boolean;
		/** The version picked. */
		open?: string | null;
		content?: FileVersionContent | null;
		contentLoading?: boolean;
		contentError?: string | null;
		confirm?: string | null;
		busy?: boolean;
		/** Where a version an agent run made links to. */
		runHref?: (run: string) => string;
		onpick: (id: string) => void;
		onrestore: (id: string) => void;
		onconfirm: () => void;
		oncancel: () => void;
		onclose?: () => void;
	} = $props();

	const picked = $derived(versions.find((v) => v.id === open) ?? null);
	const current = $derived(versions[0]?.id ?? null);
</script>

<section class="hist" aria-label="Version history" data-doc-history>
	<header class="top">
		<Icon name="history" />
		<span class="p-h4">Versions of {title}</span>
		{#if onclose}<span class="close"><Button size="sm" variant="ghost" icon="x" onclick={onclose}>Close</Button></span>{/if}
	</header>
	<div class="body">
		<ol class="list" aria-label="Versions">
			{#if error}
				<li class="note p-c3 p-sm" data-outdated={outdated || undefined}>{error}</li>
			{:else if loading && !versions.length}
				{#each [80, 60, 70, 55] as w (w)}<li class="note"><Skeleton width="{w}%" /></li>{/each}
			{:else if !versions.length}
				<li class="note"><EmptyState title="No versions yet">A version is kept with each commit and each snapshot.</EmptyState></li>
			{:else}
				{#each versions as v (v.id)}
					<li>
						<button type="button" class="p-row ver" class:is-selected={v.id === open} aria-current={v.id === open || undefined} data-version={v.id} onclick={() => onpick(v.id)}>
							<Icon name={v.source === "snapshot" ? "save" : "git-commit-horizontal"} size="sm" />
							<span class="vtext">
								<span class="p-ell">{v.message || "Saved"}</span>
								<span class="p-c3 p-sm">{versionWhen(v.date)} · {versionWho(v)}</span>
							</span>
							{#if v.id === current}<Badge tone="accent">Current</Badge>{:else if v.source === "snapshot"}<Badge>Snapshot</Badge>{:else if v.short}<span class="p-mono p-c3 p-sm">{v.short}</span>{/if}
						</button>
					</li>
				{/each}
				{#if truncated}<li class="note p-c3 p-sm">Older versions are in the project's git history.</li>{/if}
			{/if}
		</ol>
		<div class="view">
			{#if !picked}
				<div class="pick p-c3"><Icon name="mouse-pointer-2" /><span>Pick a version to read it</span></div>
			{:else}
				<div class="vbar">
					<div class="vtext">
						<span class="p-ell">{picked.message || "Saved"}</span>
						<span class="p-c3 p-sm">
							{versionWhen(picked.date)} · {versionWho(picked)}{#if picked.run && runHref} · <a href={runHref(picked.run)}>See the run</a>{/if}
						</span>
					</div>
					{#if picked.id !== current}
						{#if confirm === picked.id}
							<span class="p-c3 p-sm">Put this version back? The current text stays in the history.</span>
							<Button size="sm" variant="primary" loading={busy} onclick={onconfirm}>Restore</Button>
							<Button size="sm" variant="ghost" onclick={oncancel}>Keep</Button>
						{:else}
							<Button size="sm" icon="rotate-ccw" disabled={busy || !content?.exists || content?.text === null} onclick={() => onrestore(picked.id)}>Restore this version</Button>
						{/if}
					{/if}
				</div>
				{#if contentError}
					<div class="pad p-c3 p-sm">{contentError}</div>
				{:else if contentLoading || !content}
					<div class="pad">{#each [90, 75, 85, 60] as w (w)}<Skeleton width="{w}%" />{/each}</div>
				{:else if !content.exists}
					<div class="pad p-c3 p-sm">The file did not exist in this version.</div>
				{:else if content.text === null}
					<div class="pad p-c3 p-sm">Not text: this version can be restored from git.</div>
				{:else}
					<pre class="text">{content.text}</pre>
					{#if content.truncated}<div class="pad p-c3 p-sm">Shown up to 2 MB.</div>{/if}
				{/if}
			{/if}
		</div>
	</div>
</section>

<style>
	.hist {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		border: 1px solid var(--line);
		border-radius: var(--r-3);
		background: var(--raised);
		overflow: hidden;
	}
	.top {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 14px;
		border-bottom: 1px solid var(--line);
	}
	.close {
		margin-left: auto;
	}
	.body {
		display: grid;
		grid-template-columns: 300px 1fr;
		min-height: 0;
		flex: 1;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 6px;
		overflow: auto;
		border-right: 1px solid var(--line);
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.note {
		padding: 8px;
	}
	.ver {
		width: 100%;
		height: auto;
		min-height: 44px;
		gap: 8px;
		text-align: left;
		border: 0;
		font: inherit;
		color: inherit;
		cursor: pointer;
	}
	.vtext {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
	}
	.view {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	.pick {
		margin: auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
	}
	.vbar {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 14px;
		border-bottom: 1px solid var(--line);
	}
	.pad {
		padding: 14px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.text {
		margin: 0;
		padding: 14px;
		flex: 1;
		overflow: auto;
		font: var(--text-sm) / 1.55 var(--font-mono);
		white-space: pre-wrap;
		background: var(--sunken);
	}
</style>
