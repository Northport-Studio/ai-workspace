<script lang="ts">
	/* You → Features: the features you hide for yourself. Stateless: the system is `./my-features.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Skeleton, Switch } from "@yard/shared/ui";
	import type { MyFeaturesSystem } from "./my-features.svelte.ts";

	interface Props {
		system: MyFeaturesSystem;
	}

	let { system }: Props = $props();

	onMount(system.mount);
</script>

<div class="p-settings" data-you-section="my-features">
	{#if system.org}
		<section class="p-setgroup" aria-labelledby="you-hide-features" data-hide-features>
			<div class="p-setgroup-head"><h2 id="you-hide-features">Hide for me</h2><span class="p-c3">Only you stop seeing these in this org; nothing they hold is removed</span></div>
			<div class="p-setgroup-body">
				{#if system.error}
					<div class="p-setting wide"><Alert tone="danger" title="Features did not save or load">{system.error}</Alert></div>
				{/if}
				{#if !system.loaded}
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
		<section class="p-setgroup" aria-labelledby="you-feature-mods">
			<div class="p-setgroup-head"><h2 id="you-feature-mods">Mods</h2></div>
			<div class="p-setgroup-body">
				<div class="p-setting">
					<div class="p-setting-text"><span class="p-setting-label">Mods just for you</span><div class="p-setting-desc">Switch a project's mods on or off for yourself</div></div>
					<div class="p-setting-ctl"><a class="p-btn" href="/{system.org}/settings/personal-mods">Open Mods</a></div>
				</div>
			</div>
		</section>
	{:else}
		<div class="p-setting wide"><span class="p-c3">Open settings from an org to choose its features.</span></div>
	{/if}
</div>
