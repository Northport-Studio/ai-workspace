<script lang="ts">
	/* The strip under the hero (O41): the agents and tools Yard works with, set as words in Pane's `.p-site-logos`. */
	import { HOME } from "../content.ts";
</script>

<div class="p-site-wrap">
	<div class="p-site-logos" data-logo-strip>
		<span class="lbl">{HOME.logos.label}</span>
		<div class="p-site-logo-row">
			{#each HOME.logos.names as name, i (name)}
				<span class={["p-site-logo", i % 3 === 1 && "mono"]}>{name}</span>
			{/each}
		</div>
	</div>
</div>
