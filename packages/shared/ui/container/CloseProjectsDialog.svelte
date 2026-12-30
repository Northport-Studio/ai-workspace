<script lang="ts">
	/*
	 * "Close" on several selected projects: the confirm, with the projects it closes. A project whose work is not all on
	 * GitHub is not forced: it stays open and the toast names it.
	 */
	import ConfirmDialog from "../controls/ConfirmDialog.svelte";

	interface Props {
		titles: string[];
		busy?: boolean;
		onconfirm: () => void;
		oncancel: () => void;
	}

	let { titles, busy = false, onconfirm, oncancel }: Props = $props();
	const one = $derived(titles.length === 1);
</script>

<ConfirmDialog
	title={one ? `Close project “${titles[0]}”?` : `Close ${titles.length} projects?`}
	body={`${one ? "It is" : "They are"} archived: running agents are stopped, and ${one ? "it stays" : "they stay"} readable under Done on the Projects page, to reopen. Open pull requests are not affected.\nA project with changes that are not on GitHub yet is left open.`}
	confirmLabel={one ? "Close project" : `Close ${titles.length} projects`}
	{busy}
	{onconfirm}
	{oncancel}
>
	<ul class="m-0 mt-[6px] flex max-h-[160px] list-none flex-col gap-[4px] overflow-y-auto rounded-(--r-3) bg-bg p-[8px]" data-close-list>
		{#each titles as title, i (i)}
			<li class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-fg">{title}</li>
		{/each}
	</ul>
</ConfirmDialog>
