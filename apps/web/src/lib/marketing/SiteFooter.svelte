<script lang="ts">
	import type { Theme } from "#lib/state/appearance.svelte.ts";
	import { FOOTER_LINKS } from "./content.ts";

	interface Props {
		theme: Theme;
		ontheme: (theme: Theme) => void;
	}

	let { theme: current, ontheme }: Props = $props();

	const THEMES: { value: Theme; label: string }[] = [
		{ value: "system", label: "System" },
		{ value: "light", label: "Light" },
		{ value: "dark", label: "Dark" },
	];
</script>

<!-- The public pages' footer, on stone across the window: mount it outside the page column. -->
<footer class="frame-stone bg-bg text-body text-fg-muted">
	<div class="mx-auto box-content flex max-w-[1080px] flex-wrap items-center gap-x-6 gap-y-3 px-4 pb-10 pt-7 md:px-8">
	<span>© 2026 Yard</span>
	<nav aria-label="Footer" class="flex flex-wrap gap-x-1 gap-y-2">
		{#each FOOTER_LINKS as link (link.href)}
			<a href={link.href} class="flex h-10 items-center rounded-control px-2 text-fg no-underline hover:bg-surface-hover">{link.label}</a>
		{/each}
	</nav>
	<div class="flex-1"></div>
	<fieldset class="m-0 flex items-center gap-2 border-none p-0" data-theme-switch>
		<legend class="sr-only">Theme</legend>
		<span aria-hidden="true">Theme</span>
		<span class="flex rounded-control border border-line-strong p-0.5">
			{#each THEMES as theme (theme.value)}
				<label class="flex h-8 cursor-pointer items-center rounded-control px-2.5 text-small font-medium has-[:checked]:bg-accent has-[:checked]:text-accent-contrast has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus">
					<input type="radio" name="site-theme" value={theme.value} checked={current === theme.value} onchange={() => ontheme(theme.value)} class="sr-only" />
					{theme.label}
				</label>
			{/each}
		</span>
	</fieldset>
	</div>
</footer>
