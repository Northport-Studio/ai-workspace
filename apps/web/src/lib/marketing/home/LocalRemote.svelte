<script lang="ts">
	/* "02 · Local and remote" (O41): two tiles with screenshots, then a four-up row of smaller points. */
	import { Icon } from "@yard/shared/ui";
	import { HOME } from "../content.ts";
	import Shot from "../Shot.svelte";

	interface Props {
		theme: string;
	}

	let { theme }: Props = $props();
	const s = HOME.local;
</script>

<section class="p-site-section lined" id="local-remote" aria-labelledby="local-title">
	<div class="p-site-wrap">
		<div class="p-site-sechead">
			<div><span class="p-site-index">{s.index}</span><h2 class="p-site-h1" id="local-title">{s.title} <span class="soft">{s.soft}</span></h2></div>
			<p class="p-site-body">{s.body}</p>
		</div>
		<div class="p-site-grid cols-2">
			{#each s.tiles as tile (tile.title)}
				<div class="p-site-tile">
					<span class="p-site-kicker"><Icon name={tile.kicker.icon} class="p-i" />{tile.kicker.text}</span>
					<h3 class="p-site-h3">{tile.title}</h3>
					<p class="p-site-body">{tile.body}</p>
					<div class="p-site-visual site-shot-visual"><Shot name={tile.shot.name} alt={tile.shot.alt} {theme} /></div>
				</div>
			{/each}
		</div>
		<div class="p-site-grid cols-4" style:margin-top="40px">
			{#each s.minis as mini (mini.title)}
				<div class="p-site-mini"><Icon name={mini.icon} class="p-i" /><b>{mini.title}</b><p>{mini.body}</p></div>
			{/each}
		</div>
	</div>
</section>
