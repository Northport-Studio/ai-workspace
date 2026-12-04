<script lang="ts">
	/*
	 * Yard for desktop's downloads on a public page (the docs). The page is prerendered, so the links are read in the
	 * browser once it runs. No account needed: `GET /v1/runner/releases` and the installers are public, and the request
	 * goes without cookies, so it is the same signed in or out. Until then (and without scripts) it says where they appear.
	 */
	import { onMount } from "svelte";
	import { API_URL } from "#lib/env.ts";
	import type { RunnerReleases } from "#lib/state/runners.svelte.ts";
	import DesktopDownloadButtons from "./DesktopDownloadButtons.svelte";
	import { desktopDownloads } from "./register-steps.ts";

	let phase = $state<"loading" | "ready" | "none">("loading");
	let downloads = $state.raw<ReturnType<typeof desktopDownloads>>(null);

	onMount(() => {
		let gone = false;
		void (async () => {
			try {
				const res = await fetch(`${API_URL}/v1/runner/releases`, { credentials: "omit" });
				if (!res.ok) throw new Error(String(res.status));
				const releases = (await res.json()) as RunnerReleases;
				if (gone) return;
				downloads = desktopDownloads(releases.desktop, navigator.userAgent);
				phase = downloads ? "ready" : "none";
			} catch {
				if (!gone) phase = "none";
			}
		})();
		return () => (gone = true);
	});
</script>

<div class="flex flex-col gap-2" data-desktop-downloads-live={phase}>
	{#if phase === "ready" && downloads}
		<DesktopDownloadButtons {downloads} />
	{:else if phase === "none"}
		<p class="m-0 text-small text-fg-muted">This Yard does not publish Yard for desktop.</p>
	{:else}
		<p class="m-0 text-small text-fg-muted">The downloads for your system appear here.</p>
	{/if}
</div>
