<script lang="ts">
	/*
	 * An archived workspace, opened from the workspaces list with "View": its canvas as it was last stored, read-only.
	 * No runner holds it any more, so there is no terminal, chat or project here; "Recover" sets it up again.
	 */
	import { untrack } from "svelte";
	import { Banner, Button, Icon, Spinner, Status, Tag, EmptyState } from "@yard/shared/ui";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import WorkspaceCanvas from "#lib/canvas/WorkspaceCanvas.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { archivedHost } from "./host.ts";

	interface Props {
		session: WorkspaceSession;
		/** The organization's workspaces list. */
		backHref: string;
		/** The person may recover it (owners). */
		canRecover: boolean;
		/** Recovering is under way. */
		recovering: boolean;
		onrecover: () => void;
		phone: boolean;
		narrow: boolean;
	}

	let { session, backHref, canRecover, recovering, onrecover, phone, narrow }: Props = $props();

	const workspace = $derived(session.workspace!);
	const hasSnapshot = $derived(session.snapshot !== null);
	/** Nothing was ever stored for it, or the store cannot hand it out: there is nothing to look at. */
	const nothing = $derived(session.snapshotMissing && !hasSnapshot);
	const archivedAt = $derived(relativeTime(workspace.archivedAt ?? workspace.updatedAt));
	const syncedAt = $derived(relativeTime(workspace.lastSyncedAt));

	let canvas = $state.raw<CanvasState | null>(null);
	// The canvas opens once the stored copy is here (opened earlier it would ask a runner for the live document).
	$effect(() => {
		if (!hasSnapshot) return;
		const state = untrack(() => new CanvasState(archivedHost(session.canvasHost)));
		canvas = state;
		return () => {
			state.destroy();
			canvas = null;
		};
	});
</script>

<div class="flex h-full min-h-0 flex-col" data-workspace-state="archived" data-archived-view={nothing ? "empty" : hasSnapshot ? "canvas" : "loading"}>
	<header class="flex flex-none flex-wrap items-center gap-x-[12px] gap-y-[8px] border-b border-line bg-bg px-[14px] py-[10px]">
		<a href={backHref} class="flex flex-none items-center gap-[6px] text-small text-fg-muted hover:text-fg"><Icon name="arrow-left" size={16} />Workspaces</a>
		<span class="h-[16px] w-px flex-none bg-line" aria-hidden="true"></span>
		<h1 class="m-0 min-w-0 flex-[1_1_120px] truncate text-small font-semibold">{workspace.name}</h1>
		<Status label="Archived" tone="neutral" />
		<Tag>Read-only</Tag>
	</header>

	<div class="flex-none px-[14px] pt-[10px]" data-archived-banner>
		<Banner tone="amber">
			<strong class="font-semibold">Archived, read-only.</strong>
			{#if nothing}
				Archived {archivedAt}.
			{:else}
				The canvas as it was stored{syncedAt ? ` (last synced ${syncedAt})` : ""}. No computer holds this workspace any more, so there is no terminal, chat or project until it is recovered.
			{/if}
			{#snippet action()}
				{#if canRecover}<Button variant={nothing ? "secondary" : "primary"} size="sm" loading={recovering} onclick={onrecover}>Recover</Button>{/if}
			{/snippet}
		</Banner>
	</div>

	<div class="relative min-h-0 min-w-0 flex-1" data-view="canvas">
		{#if nothing}
			<div class="grid h-full place-items-center p-[24px]">
				<EmptyState size="page" title="Nothing to view" class="max-w-[440px]" data={{ "data-archived-empty": "" }}>
					{workspace.storageConnected
						? "No copy of this workspace's canvas reached the organization's storage before it was archived, so there is nothing to show without a computer."
						: "This organization has no storage connected, so no copy of the canvas was kept outside its computer. There is nothing to show until it is recovered."}
					{canRecover ? "Recovering sets it up again on a computer." : "An owner can recover it."}
					{#snippet action()}
						<div class="flex flex-wrap gap-[8px]">
							{#if canRecover}<Button variant="primary" size="sm" loading={recovering} onclick={onrecover}>Recover workspace</Button>{/if}
							<Button variant="secondary" size="sm" href={backHref}>Back to workspaces</Button>
						</div>
					{/snippet}
				</EmptyState>
			</div>
		{:else if canvas}
			{#key canvas}<WorkspaceCanvas {canvas} {phone} {narrow} />{/key}
		{:else}
			<div class="grid h-full place-items-center"><Spinner size={18} /></div>
		{/if}
	</div>
</div>
