<script lang="ts">
	/*
	 * Share "<doc>": a view-only link anyone can open without signing in (docs/public/features/sharing-and-roles.md →
	 * Share a doc outside the organization). A switch turns it on and off; while it is on, the link with Copy link and
	 * Reset link (which asks first), and how often it was opened. People who may not manage it only read whether it is on.
	 */
	import { Banner, Button, Icon, Spinner, Toggle } from "@yard/shared/ui";
	import ShareFrame from "#lib/workspace/ShareFrame.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { DocShareInfo } from "./doc-share.svelte.ts";

	interface Props {
		title: string;
		info: DocShareInfo | null;
		loading: boolean;
		/** What is being done: the switch, or a reset. */
		busy: "switch" | "reset" | null;
		error: string | null;
		onshare: (on: boolean) => void;
		onreset: () => void;
		oncopy: (url: string) => void;
		onclose: () => void;
	}

	let { title, info, loading, busy, error, onshare, onreset, oncopy, onclose }: Props = $props();

	const share = $derived(info?.share ?? null);
	const canManage = $derived(!!info?.canManage);
	const allowed = $derived(info?.allowed ?? true);
	let confirmReset = $state(false); // ui-state: the reset confirmation is showing

	const views = $derived.by(() => {
		if (!share) return "";
		const times = share.viewCount === 1 ? "Viewed once" : `Viewed ${share.viewCount} times`;
		return share.lastViewedAt ? `${times} · last ${relativeTime(share.lastViewedAt)}` : share.viewCount ? times : "Not opened yet";
	});
</script>

<ShareFrame {title} dialog="doc-share" bodyClass="gap-3 py-2" footerJustify={share?.url && canManage ? "between" : "end"} {onclose}>
			{#if loading}
				<div class="flex justify-center py-[18px]"><Spinner size={16} /></div>
			{:else}
				<div class="flex items-start gap-3 rounded-(--r-3) border border-line p-3" data-doc-share-switch>
					<Icon name="globe" size={18} class="mt-0.5 flex-none text-(--text-2)" />
					<div class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class="text-(length:--text-md)/(--lh) font-medium text-fg">Anyone with the link can view</span>
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">People with the link see the current text and pictures of this doc, without signing in. They can't edit, comment or see anything else in the workspace.</span>
					</div>
					<span class="flex-none"><Toggle checked={!!share} label="Anyone with the link can view" disabled={!canManage || busy !== null || (!share && !allowed)} onchange={(on) => onshare(on)} /></span>
				</div>
				{#if !allowed && !share}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-doc-share-off>Public links to docs are turned off for this organization. An admin can turn them on in Settings, Members.</p>
				{:else if !canManage}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Only people who can edit this doc, and decide who opens it, can share it.</p>
				{/if}
				{#if share}
					{#if share.url}
						<div class="flex flex-col gap-1.5">
							<div class="flex items-center gap-2 rounded-(--r-3) border border-line bg-(--panel) p-2">
								<code class="min-w-0 flex-1 select-all truncate rounded-(--r-2) bg-bg px-2.5 py-2 font-mono text-(length:--text-sm)/(--lh) text-fg" title={share.url} data-doc-share-url>{share.url}</code>
								<Button variant="secondary" size="sm" onclick={() => oncopy(share.url!)}>Copy link</Button>
							</div>
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-doc-share-views>{views}</span>
						</div>
					{:else}
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-doc-share-views>This doc has a public link. {views}.</p>
					{/if}
					{#if canManage && confirmReset}
						<div class="flex flex-wrap items-center gap-2 rounded-(--r-3) border border-line-strong p-3" data-doc-share-confirm-reset>
							<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) text-fg">The current link stops working for everyone who has it.</span>
							<Button variant="ghost" size="sm" disabled={busy !== null} onclick={() => (confirmReset = false)}>Cancel</Button>
							<Button variant="danger" size="sm" loading={busy === "reset"} onclick={() => ((confirmReset = false), onreset())}>Reset link</Button>
						</div>
					{/if}
				{/if}
				{#if error}<Banner tone="red">{error}</Banner>{/if}
			{/if}
	{#snippet footer()}
		{#if share?.url && canManage}
			<Button variant="secondary" size="sm" disabled={busy !== null || confirmReset} onclick={() => (confirmReset = true)}>Reset link</Button>
		{/if}
		<Button variant="primary" size="lg" onclick={() => onclose()}>Done</Button>
	{/snippet}
</ShareFrame>
