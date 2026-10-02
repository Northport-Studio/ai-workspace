<script lang="ts">
	interface Props {
		runnerName: string;
		/** Relative time of the last sync, e.g. `4 min ago`. */
		lastSynced?: string;
	}

	let { runnerName, lastSynced }: Props = $props();
</script>

<div role="status" class="flex flex-none items-center gap-[8px] border-b border-amber-tint/20 bg-amber-tint/12 px-[14px] py-[7px] text-[12px] leading-[1.45] text-amber">
	<span class="h-[7px] w-[7px] flex-none rounded-full bg-amber"></span>
	<span class="min-w-0">
		Runner <span class="font-mono text-[11.5px]">{runnerName}</span> offline — this workspace is read-only.{#if lastSynced}&nbsp;Last synced {lastSynced}.{/if}
	</span>
</div>
