<script lang="ts">
	/*
	 * A real screenshot of the product in the theme the page is shown in: `<picture>` follows the system, and a
	 * theme chosen in Appearance picks its own version. The images come from `bun run capture -- --marketing`
	 * (static/marketing/<name>-light.png and -dark.png).
	 */
	import { appearance } from "#lib/state/appearance.svelte.ts";

	interface Props {
		name: string;
		alt: string;
		/** Above the fold: loaded at once. */
		eager?: boolean;
		/** Lifted off the page with the overlay shadow instead of a border (the hero, breaking out of the stone band). */
		raised?: boolean;
	}

	let { name, alt, eager = false, raised = false }: Props = $props();
	const light = $derived(`/marketing/${name}-light.png`);
	const dark = $derived(`/marketing/${name}-dark.png`);
	const chosen = $derived(appearance.theme === "system" ? null : appearance.theme === "dark" ? dark : light);
</script>

<picture class={["block overflow-hidden rounded-panel bg-bg-subtle", raised ? "shadow-overlay" : "border border-line"]}>
	{#if !chosen}<source media="(prefers-color-scheme: dark)" srcset={dark} />{/if}
	<img src={chosen ?? light} {alt} width="1440" height="900" loading={eager ? "eager" : "lazy"} decoding="async" class="block h-auto w-full" />
</picture>
