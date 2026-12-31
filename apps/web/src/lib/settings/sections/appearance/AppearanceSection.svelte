<script lang="ts">
	/* You → Appearance (O10). Stateless: the system is `./appearance.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, RadioGroup, Segmented, Skeleton, Switch } from "@yard/shared/ui";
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
		<section class="p-setgroup" aria-labelledby="you-hide-features" data-hide-features>
			<div class="p-setgroup-head"><h2 id="you-hide-features">Hide for me</h2><span class="p-c3">Only you stop seeing these in this org; nothing they hold is removed</span></div>
			<div class="p-setgroup-body">
				{#if system.featuresError}
					<div class="p-setting wide"><Alert tone="danger" title="Features did not save or load">{system.featuresError}</Alert></div>
				{/if}
				{#if !system.featuresLoaded}
					<div class="p-setting wide" aria-busy="true"><Skeleton width={240} /></div>
				{:else}
					{#each system.features as feature (feature.key)}
						<div class="p-setting" data-hide-feature={feature.key} data-hidden={system.hiddenForMe(feature)}>
							<div class="p-setting-text">
								<span class="p-setting-label">Hide {feature.name}</span>
								<div class="p-setting-desc">{feature.enabled ? feature.description : "Off for everyone here already (Settings › Features)"}</div>
							</div>
							<div class="p-setting-ctl"><Switch label="Hide {feature.name} for me" checked={system.hiddenForMe(feature) || !feature.enabled} disabled={!feature.enabled || system.busy === feature.key} onchange={(on) => void system.setHidden(feature.key, on)} /></div>
						</div>
					{/each}
				{/if}
			</div>
		</section>
	{/if}
</div>

<style>
	:global(.appearance-choices) {
		margin-top: 8px;
	}
</style>
