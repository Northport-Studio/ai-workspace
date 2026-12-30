<script lang="ts">
	/*
	 * Conflicts of the workspace: files two writers changed in ways that could
	 * not be merged by themselves. The list is on the left, the one picked
	 * (`?id=`) on the right; on a phone the list comes first and a picked
	 * conflict takes the page.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, Button, ConflictList, EmptyState, Icon, Spinner, type ConflictListItem } from "@yard/shared/ui";
	import ConflictView from "#lib/conflicts/ConflictView.svelte";
	import { ConflictReview, sideName } from "#lib/conflicts/review.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { useShell } from "#lib/workspace/shell.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const shell = useShell();
	const session = useSession();
	const workspaceId = $derived(shell.workspace.id);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => shell.setView("conflicts")));

	const conflicts = $derived(session.conflicts);
	const items = $derived<ConflictListItem[]>(
		(conflicts?.list ?? []).map((conflict) => ({
			id: conflict.id,
			name: conflict.title ?? conflict.path.split("/").pop() ?? conflict.path,
			path: conflict.container ? `${conflict.container}/${conflict.path}` : conflict.path,
			kind: conflict.kind,
			sides: `${sideName(conflict.theirs)} and ${sideName(conflict.ours)}`,
			when: relativeTime(conflict.createdAt),
		})),
	);

	const wanted = $derived(page.url.searchParams.get("id"));
	/** The one shown: the one asked for, or on a wide screen the newest. */
	const selectedId = $derived(wanted ?? null);

	const review = $derived.by(() => {
		const id = selectedId;
		if (!id) return null;
		return untrack(
			() =>
				new ConflictReview(workspaceId, id, {
					onresolved: ({ keptAs }) => {
						conflicts?.settled(id);
						shell.toast(keptAs ? `Kept both. The incoming version is ${keptAs}, saved to history.` : "Conflict resolved and saved to history");
						const next = conflicts?.list.find((item) => item.id !== id);
						void goto(next ? `${base}/conflicts?id=${next.id}` : `${base}/conflicts`, { replaceState: true });
					},
				}),
		);
	});
	$effect(() => {
		const current = review;
		if (!current) return;
		untrack(() => void current.load());
		return () => current.dispose();
	});

	// A wide window opens the newest one by itself; a phone shows the list first.
	$effect(() => {
		const first = items[0];
		if (wanted || !first || !conflicts?.loaded) return;
		if (!viewport.narrow) untrack(() => void goto(`${base}/conflicts?id=${first.id}`, { replaceState: true }));
	});

	const open = (id: string) => void goto(`${base}/conflicts?id=${id}`);
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="conflicts">
	<div class="flex flex-none items-center gap-[10px] border-b border-line py-[10px] pl-[calc(16px+var(--edge-left,0px))] pr-[calc(16px+var(--edge-right,0px))]">
		{#if selectedId}
			<a href="{base}/conflicts" class="hidden min-h-6 items-center gap-[4px] text-(length:--text-sm)/(--lh) text-(--text-2) no-underline hover:text-fg max-[899px]:flex" aria-label="All conflicts"><Icon name="arrow-left" size={16} />All</a>
		{/if}
		<h1 class="m-0 text-(length:--text-md)/(--lh) font-semibold text-fg">Conflicts</h1>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{items.length} open</span>
		<span class="flex-1"></span>
		<Button size="sm" variant="ghost" href="{base}/canvases/main">Back to canvas</Button>
	</div>

	{#if !shell.runnerOnline}
		<div class="px-[16px] pt-[12px]"><Banner tone="amber">The computer is offline. Conflicts can be reviewed again when it is back.</Banner></div>
	{/if}

	<div class="flex min-h-0 flex-1">
		<aside class={["min-h-0 flex-none overflow-auto border-line p-[8px] max-[899px]:w-full max-[899px]:border-r-0", items.length || selectedId ? "w-[300px] border-r" : "w-full max-w-[560px]", selectedId && "max-[899px]:hidden"]} data-conflict-list>
			{#if !conflicts?.loaded}
				<div class="flex items-center gap-[8px] p-[10px] text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Loading conflicts…</div>
			{:else}
				<ConflictList {items} activeId={selectedId} onselect={open} />
			{/if}
		</aside>
		<section class={["min-h-0 min-w-0 flex-1 overflow-auto px-[18px] pt-[16px]", !selectedId && "max-[899px]:hidden"]} data-conflict-detail>
			{#if review}
				{#key review}
					<ConflictView {review} canEdit={shell.canEdit} phone={viewport.phone} onasked={() => session.layout.setRightOpen(true)} />
				{/key}
			{:else if conflicts?.loaded && items.length}
				<EmptyState class="mt-[24px]" title="Pick a conflict">Pick one on the left to see both versions.</EmptyState>
			{/if}
		</section>
	</div>
</div>
