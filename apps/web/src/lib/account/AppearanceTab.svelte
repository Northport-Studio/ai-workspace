<script lang="ts">
	import type { Appearance } from "#lib/state/appearance.svelte.ts";
	import AppearanceFields from "./AppearanceFields.svelte";

	interface Props {
		appearance: Appearance;
	}

	let { appearance }: Props = $props();
</script>

<div class="contents" data-account-section="appearance">
	<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">How Yard looks in this browser. These choices are kept on this device only, not on your account.</p>

	<AppearanceFields settings theme={appearance.theme} scale={appearance.scale} ontheme={(theme) => appearance.setTheme(theme)} font={appearance.font} onscale={(scale) => appearance.setScale(scale)} onfont={(font) => appearance.setFont(font)} />
</div>
