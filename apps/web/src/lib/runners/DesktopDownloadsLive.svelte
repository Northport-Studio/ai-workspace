<script lang="ts">
	/*
	 * Yard for desktop's downloads on a public page (the docs), read in the browser once it runs. Until then (and without
	 * scripts) it says where they appear. Logic: `desktop-downloads-live.svelte.ts`. As a docs demo, `live` comes from
	 * the demo's props (`#lib/docs/demos`).
	 */
	import { onMount } from "svelte";
	import DesktopDownloadButtons from "./DesktopDownloadButtons.svelte";
	import type { DesktopDownloadsLiveState } from "./desktop-downloads-live.svelte.ts";
	import { desktopReleaseLine } from "./register-steps.ts";

	interface Props {
		live: DesktopDownloadsLiveState;
	}
	let { live }: Props = $props();

	onMount(() => live.load(navigator.userAgent));
</script>

<div class="flex flex-col gap-2" data-desktop-downloads-live={live.phase}>
	{#if live.phase === "ready" && live.downloads}
		<DesktopDownloadButtons downloads={live.downloads} />
		{#if live.release}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-desktop-release={live.release.version}>{desktopReleaseLine(live.release)}</p>{/if}
	{:else if live.phase === "none"}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This Yard does not publish Yard for desktop.</p>
	{:else}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">The downloads for your system appear here.</p>
	{/if}
</div>
