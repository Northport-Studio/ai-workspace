<script lang="ts">
	import { Icon } from "@yard/shared/ui";
	import { appearance, type Theme } from "#lib/state/appearance.svelte.ts";
	import FunThemeMenu from "#lib/themes/FunThemeMenu.svelte";
	import { FOOTER_LINKS } from "./content.ts";

	const THEMES: { value: Theme; label: string }[] = [
		{ value: "system", label: "System" },
		{ value: "light", label: "Light" },
		{ value: "dark", label: "Dark" },
	];

	/** The "Just for fun" themes: anyone can try them here, signed in or not. */
	let funAnchor = $state<HTMLElement | null>(null);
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
					<input type="radio" name="site-theme" value={theme.value} checked={appearance.theme === theme.value} onchange={() => appearance.setTheme(theme.value)} class="sr-only" />
					{theme.label}
				</label>
			{/each}
		</span>
	</fieldset>
	<button
		type="button"
		class="flex h-9 items-center gap-1.5 rounded-control border border-line-strong bg-transparent px-2.5 text-small font-medium text-fg hover:bg-surface-hover"
		aria-haspopup="menu"
		aria-expanded={funAnchor !== null}
		data-fun-theme-switch
		onclick={(event) => (funAnchor = funAnchor ? null : (event.currentTarget as HTMLElement))}
	>
		<Icon name="palette" size={14} class="flex-none text-fg-muted" />
		<span>{appearance.skin ? appearance.skin.label : "Just for fun"}</span>
		<Icon name="chevron-down" size={14} class="flex-none text-fg-muted" />
	</button>
	</div>
</footer>

{#if funAnchor}
	<FunThemeMenu anchor={funAnchor} current={appearance.skin?.id ?? null} onchoose={(id) => appearance.setTheme(id ?? "system")} onclose={() => (funAnchor = null)} />
{/if}
