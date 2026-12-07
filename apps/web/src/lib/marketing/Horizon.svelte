<script lang="ts">
	interface Props {
		/** More classes: where the horizon sits in its band. */
		class?: string;
	}

	let { class: klass = "" }: Props = $props();
</script>

<!-- The brand's horizon (docs/design/README.md, "Brand"): the logo's sun, large, setting in flat stripes behind mown
     lawn stripes at the foot of the hero band: the lawn (drawn after it) hides its lower part, so only the top of the
     sun clears the horizon, under whatever the band puts above it. Decoration only, so it is hidden from assistive
     technology. -->
<div class={["pointer-events-none select-none", klass]} aria-hidden="true" data-horizon>
	<svg class="absolute -bottom-9 right-[max(16px,calc(50%-540px))] hidden h-[220px] w-[440px] md:block" viewBox="0 0 440 220">
		<defs><clipPath id="horizon-sun"><circle cx="220" cy="220" r="220" /></clipPath></defs>
		<g clip-path="url(#horizon-sun)">
			<rect x="0" y="0" width="440" height="92" fill="var(--brand-sun)" />
			<rect x="0" y="102" width="440" height="50" fill="var(--brand-orange)" />
			<rect x="0" y="168" width="440" height="28" fill="var(--brand-tomato)" />
		</g>
	</svg>
	<div class="absolute inset-x-0 bottom-0 flex h-[72px] flex-col gap-2 bg-brand-pine">
		<span class="h-4 bg-brand-lichen"></span>
		<span class="h-4 bg-brand-turf"></span>
	</div>
</div>
