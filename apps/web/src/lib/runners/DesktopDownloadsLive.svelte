<script lang="ts">
	/*
	 * Yard for desktop's downloads on a public page (the docs), read in the browser once it runs. Until then (and without
	 * scripts) it says where they appear. Logic: `desktop-downloads-live.svelte.ts`. A docs demo is mounted with no
	 * props, so without `live` it makes its own.
	 */
	import { onMount } from "svelte";
	import DesktopDownloadButtons from "./DesktopDownloadButtons.svelte";
	import { DesktopDownloadsLiveState } from "./desktop-downloads-live.svelte.ts";

	interface Props {
		live?: DesktopDownloadsLiveState;
	}
	let { live = new DesktopDownloadsLiveState() }: Props = $props();

	onMount(() => live.load(navigator.userAgent));
</script>

<div class="flex flex-col gap-2" data-desktop-downloads-live={live.phase}>
	{#if live.phase === "ready" && live.downloads}
		<DesktopDownloadButtons downloads={live.downloads} />
	{:else if live.phase === "none"}
		<p class="m-0 text-small text-fg-muted">This Yard does not publish Yard for desktop.</p>
	{:else}
		<p class="m-0 text-small text-fg-muted">The downloads for your system appear here.</p>
	{/if}
</div>
