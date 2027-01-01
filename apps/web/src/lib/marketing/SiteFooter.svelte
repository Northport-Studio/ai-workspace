<script lang="ts">
	/*
	 * The public pages' footer (O40): Pane's `.p-site-footer`. The brand column with the status line, four columns of
	 * links, and a bottom row with the release, the legal links and the theme switch (three pressed buttons).
	 * The docs pass their own links (`links`, Website in place of Docs) and `wide` for their 1440px column.
	 */
	import { Icon, type NavLink } from "@yard/shared/ui";
	import { YARD_MARK as mark } from "#lib/site/mark.ts";
	import type { Theme } from "#lib/state/appearance.svelte.ts";
	import { YARD_VERSION } from "#lib/site/changelog-source.ts";
	import { statusLine, type StatusLine } from "#lib/site/status-strip.svelte.ts";
	import "#lib/site/site.css";
	import { FOOTER_COLUMNS, FOOTER_LINKS } from "./content.ts";

	interface Props {
		theme: Theme;
		ontheme: (theme: Theme) => void;
		/** The footer's own links in the bottom row; the docs pass theirs (Website in place of Docs). */
		links?: NavLink[];
		/** As wide as the docs (no page column) instead of the site's column. */
		wide?: boolean;
		status?: StatusLine;
	}

	let { theme: current, ontheme, links = FOOTER_LINKS, wide = false, status = statusLine(null) }: Props = $props();

	const THEMES: { value: Theme; label: string }[] = [
		{ value: "system", label: "System" },
		{ value: "light", label: "Light" },
		{ value: "dark", label: "Dark" },
	];
	const year = new Date().getFullYear();
</script>

<footer class="p-site-footer" data-site-footer>
	<div class="p-site-wrap" style:max-width={wide ? "none" : undefined}>
		<div class="p-site-foot-grid">
			<div class="p-site-foot-col">
				<a class="p-site-brand" href="/"><span class="p-appmark"><img src={mark} alt="" width="24" height="24" /></span>Yard</a>
				<p>One place for your projects, chats, prototypes and the agents that work on them, on computers you own.</p>
				<a class="p-hstack" href={status.href} style:gap="6px" data-site-status={status.tone}><span class={["p-status", status.tone]}></span>{status.label}</a>
			</div>
			{#each FOOTER_COLUMNS as column (column.heading)}
				<nav class="p-site-foot-col" aria-label={column.heading}>
					<h4>{column.heading}</h4>
					{#each column.links as link (link.href + link.label)}<a href={link.href}>{link.label}</a>{/each}
				</nav>
			{/each}
		</div>
		<div class="p-site-foot-bottom">
			<span>© {year} Yard</span>
			<nav aria-label="Footer" class="p-hstack" style:gap="16px" style:flex-wrap="wrap">
				{#each links as link (link.href)}<a href={link.href}>{link.label}</a>{/each}
			</nav>
			<span class="p-ml-auto p-hstack" style:gap="6px"><Icon name="laptop" class="p-i sm" />Yard {YARD_VERSION} for macOS, Windows, Linux and the web</span>
			<div class="p-seg sm" role="group" aria-label="Theme" data-theme-switch>
				{#each THEMES as theme (theme.value)}
					<button type="button" class="p-seg-item" aria-pressed={current === theme.value} onclick={() => ontheme(theme.value)}>{theme.label}</button>
				{/each}
			</div>
		</div>
	</div>
</footer>
