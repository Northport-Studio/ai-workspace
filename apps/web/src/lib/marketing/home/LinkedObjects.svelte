<script lang="ts">
	/* "01 · Linked objects" (O41): the section head and two feature rows (text beside a screenshot, the second flipped). */
	import { Icon } from "@yard/shared/ui";
	import { HOME } from "../content.ts";
	import Shot from "../Shot.svelte";

	interface Props {
		theme: string;
	}

	let { theme }: Props = $props();
	const s = HOME.linked;
</script>

<section class="p-site-section" id="product" aria-labelledby="linked-title">
	<div class="p-site-wrap">
		<div class="p-site-sechead">
			<div><span class="p-site-index">{s.index}</span><h2 class="p-site-h1" id="linked-title">{s.title} <span class="soft">{s.soft}</span></h2></div>
			<p class="p-site-body">{s.body}</p>
		</div>
		{#each s.features as feature, i (feature.title)}
			<div class={["p-site-feature", i % 2 === 1 && "flip"]}>
				<div class="p-site-feature-text">
					<span class="p-site-kicker"><Icon name={feature.kicker.icon} class="p-i" />{feature.kicker.text}</span>
					<h3 class="p-site-h2">{feature.title}</h3>
					<p class="p-site-body">{feature.body}</p>
					<ul class="p-site-points">
						{#each feature.points as point (point.b)}<li><Icon name="circle-check" class="p-i" /><span><b>{point.b}</b> {point.text}</span></li>{/each}
					</ul>
					<a class="p-site-more" href={feature.more.href}>{feature.more.label}<Icon name="arrow-right" class="p-i" /></a>
				</div>
				<div class="p-site-visual site-shot-visual">
					<Shot name={feature.shot.name} alt={feature.shot.alt} {theme} />
				</div>
			</div>
		{/each}
	</div>
</section>
