<script lang="ts">
	/*
	 * A real screenshot of the product in the theme the page is shown in: `<picture>` follows the system, and a
	 * theme chosen in Appearance picks its own version. The images come from `bun run capture -- --marketing`
	 * (static/marketing/<name>-light.png and -dark.png). `raised` draws Pane's `.p-site-shot` (the hero's lifted
	 * window); otherwise the picture fills the visual it sits in.
	 */
	interface Props {
		name: string;
		alt: string;
		/** Above the fold: loaded at once. */
		eager?: boolean;
		raised?: boolean;
		/** The theme chosen in Appearance: "system" follows the system, "dark" is dark, any other is light. */
		theme?: string;
	}

	let { name, alt, eager = false, raised = false, theme = "system" }: Props = $props();
	const light = $derived(`/marketing/${name}-light.png`);
	const dark = $derived(`/marketing/${name}-dark.png`);
	const chosen = $derived(theme === "system" ? null : theme === "dark" ? dark : light);
</script>

<picture class={[raised ? "p-site-shot site-shot" : "site-shot"]} style:display="block">
	{#if !chosen}<source media="(prefers-color-scheme: dark)" srcset={dark} />{/if}
	<img src={chosen ?? light} {alt} width="1440" height="900" loading={eager ? "eager" : "lazy"} decoding="async" />
</picture>
