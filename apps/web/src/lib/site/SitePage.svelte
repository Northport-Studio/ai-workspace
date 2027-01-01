<script lang="ts">
	/* A public page's frame (O40): Pane's `.p-site` with the bar, the page and the footer. The page hands in what its
	   session read (signed in, the status line) and the theme. */
	import type { Snippet } from "svelte";
	import type { Theme } from "#lib/state/appearance.svelte.ts";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";
	import SiteHeader from "#lib/marketing/SiteHeader.svelte";
	import type { StatusLine } from "./status-strip.svelte.ts";

	interface Props {
		current: string;
		signedIn: boolean;
		status: StatusLine;
		theme: Theme;
		ontheme: (theme: Theme) => void;
		/** `data-page` of the main element. */
		page?: string;
		/** The page's hero has a Download of its own (the home page): the bar's is a plain button, one primary a view. */
		heroDownload?: boolean;
		children: Snippet;
	}

	let { current, signedIn, status, theme, ontheme, page, heroDownload = false, children }: Props = $props();
</script>

<div class="p-site" style:min-height="100dvh" style:display="flex" style:flex-direction="column">
	<SiteHeader {signedIn} {current} {theme} {ontheme} {status} {heroDownload} />
	<main data-page={page} style:flex="1">
		{@render children()}
	</main>
	<SiteFooter {theme} {ontheme} {status} />
</div>
