<script lang="ts">
	/* You → Appearance (O10). Stateless: the system is `./appearance.svelte.ts`. */
	import { onMount } from "svelte";
	import { RadioGroup, Segmented, Switch } from "@yard/shared/ui";
	import { FONTS, SCALES, THEMES, type AppearanceSystem } from "./appearance.svelte.ts";

	interface Props {
		system: AppearanceSystem;
	}

	let { system }: Props = $props();

	onMount(system.mount);
</script>

<div class="p-settings" data-you-section="appearance">
	<section class="p-setgroup" aria-labelledby="you-appearance">
		<div class="p-setgroup-head"><h2 id="you-appearance">Appearance</h2><span class="p-c3">Kept on your account, the same on every device</span></div>
		<div class="p-setgroup-body">
			<div class="p-setting" data-appearance="theme">
				<div class="p-setting-text"><span class="p-setting-label">Theme</span><div class="p-setting-desc">Light and dark are equal; System follows this device</div></div>
				<div class="p-setting-ctl"><Segmented label="Theme" items={THEMES} value={system.theme} onchange={system.setTheme} /></div>
			</div>
			<div class="p-setting wide" data-appearance="text-size">
				<div class="p-setting-text">
					<span class="p-setting-label">Text size</span>
					<div class="p-setting-desc">Your browser's zoom works as well</div>
					<RadioGroup class="appearance-choices" label="Text size" name="text-size" options={SCALES} value={system.scale} onchange={system.setScale} />
				</div>
			</div>
			<div class="p-setting wide" data-appearance="font">
				<div class="p-setting-text">
					<span class="p-setting-label">Font</span>
					<div class="p-setting-desc">For the interface and what you read in it; code stays in the mono font</div>
					<RadioGroup class="appearance-choices" label="Font" name="font" options={FONTS} value={system.font} onchange={system.setFont} />
				</div>
			</div>
			<div class="p-setting" data-appearance="motion">
				<div class="p-setting-text"><span class="p-setting-label">Reduce motion</span><div class="p-setting-desc">No transitions or animations, whatever the system says</div></div>
				<div class="p-setting-ctl"><Switch label="Reduce motion" checked={system.reduceMotion} onchange={system.setReduceMotion} /></div>
			</div>
		</div>
	</section>
	{#if system.org}
		<div class="p-setting wide" data-appearance="features-moved">
			<span class="p-c3">The features you hide for yourself are under <a href="/{system.org}/settings/my-features">Features</a>.</span>
		</div>
	{/if}
</div>

<style>
	:global(.appearance-choices) {
		margin-top: 8px;
	}
</style>
