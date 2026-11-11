<script lang="ts">
	import { Button, DeviceLinkDialog, type DeviceLinkCode } from "@yard/shared/ui";
	import { encode } from "uqr";

	let { open = false, pending = false, links = 1 }: { open?: boolean; pending?: boolean; links?: number } = $props();
	let shown = $state(false);
	let selected = $state(0);
	let copied = $state<string | null>(null);
	$effect(() => {
		shown = open;
	});

	const METRO = "https://metro-k3j9xq2mwp.apps.example.com";
	const all: { label: string; url: string }[] = [
		{ label: "Development build", url: `exp+atlas://expo-development-client/?url=${encodeURIComponent(METRO)}` },
		{ label: "Expo Go", url: `exps://metro-k3j9xq2mwp.apps.example.com` },
	];
	const codes: DeviceLinkCode[] = $derived(all.slice(0, Math.max(1, Math.min(links, all.length))).map((link) => ({ ...link, modules: encode(link.url, { ecc: "M", border: 0 }).data })));
</script>

<Button variant="secondary" onclick={() => (shown = true)}>Open on a device</Button>
{#if shown}
	<DeviceLinkDialog name="metro" links={codes} {pending} {selected} onselect={(i) => (selected = i)} {copied} oncopy={(url) => (copied = url)} onclose={() => (shown = false)} />
{/if}
