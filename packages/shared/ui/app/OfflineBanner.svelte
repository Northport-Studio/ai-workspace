<script lang="ts">
	import Banner from "../controls/Banner.svelte";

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

<Banner tone="amber" strip data-offline-banner="">
	Runner <span class="font-mono">{runnerName}</span> is offline, so this workspace is read-only.{#if lastSynced}&nbsp;Last synced {lastSynced}.{/if}
	{#if storage === true}
		Images and files come from that copy.
	{:else if storage === false}
		No storage is connected, so images and files cannot be shown, and the workspace cannot be moved, until the runner is back.
	{/if}
</Banner>
