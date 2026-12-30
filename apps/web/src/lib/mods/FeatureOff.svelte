<script lang="ts">
	/*
	 * In place of a mod's page when the mod is off here (plan 05): what is off, that nothing was removed, and the way to
	 * the mod to turn it on again. It names the mod, not a feature: any mod's page says the same.
	 */
	import { Button, Icon } from "@yard/shared/ui";

	interface Props {
		/** The mod's id. */
		mod: string;
		/** Its name. */
		name: string;
		base: string;
	}
	let { mod, name, base }: Props = $props();
</script>

<div class="flex flex-1 items-center justify-center p-6" data-feature-off={mod}>
	<div class="flex max-w-[44ch] flex-col items-center gap-3 text-center">
		<Icon name="puzzle" size={24} />
		<h1 class="m-0 text-h3 font-semibold">{name} is off</h1>
		<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">{name} is turned off here. Turn the {name} mod on in Mods to use it again; nothing it kept was removed.</p>
		<Button variant="primary" size="sm" href={`${base}/mods/${encodeURIComponent(mod)}`}>Open the {name} mod</Button>
	</div>
</div>
