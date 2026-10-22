<script lang="ts">
	/*
	 * A real screenshot of the product in the theme the page is shown in: `<picture>` follows the system, and a
	 * theme chosen in Appearance picks its own version. The images come from `bun run capture -- --marketing`
	 * (static/marketing/<name>-light.png and -dark.png).
	 */
	interface Props {
		name: string;
		alt: string;
		/** Above the fold: loaded at once. */
		eager?: boolean;
		/** Lifted off the page with the overlay shadow instead of a border (the hero, breaking out of the stone band). */
		raised?: boolean;
		/** The theme chosen in Appearance: "system" follows the system, "dark" is dark, any other is light. */
		theme?: string;
	}

	let { name, alt, eager = false, raised = false, theme = "system" }: Props = $props();
	const light = $derived(`/marketing/${name}-light.png`);
	const dark = $derived(`/marketing/${name}-dark.png`);
	const chosen = $derived(theme === "system" ? null : theme === "dark" ? dark : light);
</script>

<picture class={["block overflow-hidden rounded-panel bg-bg-subtle", raised ? "shadow-overlay" : "border border-line"]}>
	{#if !chosen}<source media="(prefers-color-scheme: dark)" srcset={dark} />{/if}
	<img src={chosen ?? light} {alt} width="1440" height="900" loading={eager ? "eager" : "lazy"} decoding="async" class="block h-auto w-full" />
</picture>
