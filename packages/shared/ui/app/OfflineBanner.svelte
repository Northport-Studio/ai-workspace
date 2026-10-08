<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		runnerName: string;
		/** Relative time of the last sync, e.g. `4 min ago`. */
		lastSynced?: string;
		/**
		 * Whether the organization has a storage bucket. With one, the last synced copy (canvas, images, files) is
		 * shown; without one the runner holds the only copy and nothing can be loaded until it is back.
		 * Unset says nothing about it.
		 */
		storage?: boolean;
	}

	let { runnerName, lastSynced, storage }: Props = $props();
</script>

<div role="status" class="flex flex-none items-center gap-[8px] border-b border-warn bg-warn-bg px-[14px] py-[7px] text-small text-warn-text">
	<Icon name="alert" size={16} class="flex-none" />
	<span class="min-w-0">
		Runner <span class="font-mono text-small">{runnerName}</span> is offline, so this workspace is read-only.{#if lastSynced}&nbsp;Last synced {lastSynced}.{/if}
		{#if storage === true}
			Images and files come from that copy.
		{:else if storage === false}
			No storage is connected, so images and files cannot be shown, and the workspace cannot be moved, until the runner is back.
		{/if}
	</span>
</div>
