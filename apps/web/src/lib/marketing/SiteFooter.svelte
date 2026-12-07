<script lang="ts">
	import { Logo, type NavLink } from "@yard/shared/ui";
	import type { Theme } from "#lib/state/appearance.svelte.ts";
	import { FOOTER_LINKS } from "./content.ts";

	interface Props {
		theme: Theme;
		ontheme: (theme: Theme) => void;
		/** The footer's links; the docs pass theirs (Website in place of Docs). */
		links?: NavLink[];
		/** As wide as the docs (1440px) instead of the page column (1080px). */
		wide?: boolean;
	}

	let { theme: current, ontheme, links = FOOTER_LINKS, wide = false }: Props = $props();

	const THEMES: { value: Theme; label: string }[] = [
		{ value: "system", label: "System" },
		{ value: "light", label: "Light" },
		{ value: "dark", label: "Dark" },
	];
</script>

<!-- The public pages' footer, on stone across the window: mount it outside the page column. The theme switch is three
     pressed buttons (Tab moves between them); the chosen one is a lichen fill. It opens on the brand's stripe trim. -->
<footer class="frame-stone bg-bg text-body text-fg-muted" data-site-footer>
	<!-- The brand trim: the sunset and the lawn as six flat bands, like the stripes on an 80s sports bag. -->
	<div class="brand-stripes h-3" aria-hidden="true"></div>
	<div class={["mx-auto box-content flex flex-wrap items-center gap-x-6 gap-y-3 px-4 pb-8 pt-4 sm:min-h-[72px] sm:py-3", wide ? "max-w-[1440px] md:px-6" : "max-w-[1080px] md:px-8"]}>
		<Logo href="/" label="Yard home" />
		<nav aria-label="Footer" class="flex flex-wrap gap-x-1 gap-y-1">
			{#each links as link (link.href)}
				<a href={link.href} class="flex h-11 items-center rounded-control px-2 text-body font-medium text-fg no-underline hover:bg-surface-hover sm:h-10">{link.label}</a>
			{/each}
		</nav>
		<div class="flex-1 max-sm:basis-full"></div>
		<div role="group" aria-label="Theme" class="flex gap-0.5 rounded-control border border-line p-0.5" data-theme-switch>
			{#each THEMES as theme (theme.value)}
				{@const on = current === theme.value}
				<button
					type="button"
					aria-pressed={on}
					class={["flex h-10 items-center rounded-control px-3 text-small font-medium sm:h-8", on ? "bg-accent font-bold text-accent-contrast" : "text-fg hover:bg-surface-hover"]}
					onclick={() => ontheme(theme.value)}
				>
					{theme.label}
				</button>
			{/each}
		</div>
	</div>
</footer>
