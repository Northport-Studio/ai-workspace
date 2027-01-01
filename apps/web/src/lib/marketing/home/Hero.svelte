<script lang="ts">
	/* The home page's hero (O41): the release pill, the headline, Download and Open in browser, the trust row, and the
	   product shot on Pane's dotted stage. `#hero` and `data-bid="scene-container"` are what the capture and the smoke
	   test wait for. */
	import { Icon } from "@yard/shared/ui";
	import { HOME, DOWNLOAD } from "../content.ts";
	import Shot from "../Shot.svelte";

	interface Props {
		version: string;
		/** The pill's words: the latest release's headline. */
		pill: string;
		signedIn: boolean;
		theme: string;
	}

	let { version, pill, signedIn, theme }: Props = $props();
	const hero = HOME.hero;
</script>

<section class="p-site-hero" id="hero" aria-labelledby="hero-title">
	<div class="p-site-wrap">
		<a class="p-site-pill" href="#whats-new"><span class="p-badge accent">{version}</span>{pill}<Icon name="arrow-right" class="p-i" /></a>
		<h1 class="p-site-display" id="hero-title">{hero.before} <span class="soft">{hero.soft}</span></h1>
		<p class="p-site-lede">{hero.lead}</p>
		<div class="p-site-actions">
			<a class="p-btn xl primary" href={DOWNLOAD.href}><Icon name="download" class="p-i" />Download Yard</a>
			<a class="p-btn xl" href={signedIn ? "/app" : "/signup"}><Icon name="globe" class="p-i" />{signedIn ? "Open the app" : "Open in browser"}</a>
		</div>
		<div class="p-site-note">
			{#each hero.note as item (item.text)}<span><Icon name={item.icon} class="p-i" />{item.text}</span>{/each}
		</div>
	</div>
</section>
<div class="p-site-wrap">
	<figure class="p-site-stage" style:margin="0" data-bid="scene-container">
		<Shot name={hero.shot.name} alt={hero.shot.alt} eager raised {theme} />
	</figure>
</div>
