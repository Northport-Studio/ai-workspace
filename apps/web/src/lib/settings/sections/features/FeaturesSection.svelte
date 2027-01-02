<script lang="ts">
	/* Org › Features and Project › Features (D5). Stateless: the system is `./features.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Select, Skeleton, Switch } from "@yard/shared/ui";
	import type { SectionContext } from "../../registry.ts";
	import { PROJECT_CHOICES, type FeaturesSystem } from "./features.svelte.ts";

	interface Props {
		system: FeaturesSystem;
		ctx: SectionContext;
	}

	let { system, ctx }: Props = $props();

	onMount(system.mount);
	$effect(() => {
		if (system.level === "project") system.useProject(ctx.project);
	});
</script>

<div class="p-settings" data-features-section={system.level}>
	<section class="p-setgroup" aria-labelledby="features-head">
		<div class="p-setgroup-head">
			<h2 id="features-head">Features</h2>
			<span class="p-c3">{system.level === "org" ? "Photos is on by itself in a project that already has photos" : "Follow the org, or switch one on or off for this project"}</span>
		</div>
		<div class="p-setgroup-body">
			{#if system.error}
				<div class="p-setting wide"><Alert tone="danger" title="Features did not save or load">{system.error}</Alert></div>
			{/if}
			{#if !system.loaded}
				<div class="p-setting wide" aria-busy="true"><Skeleton width={240} /></div>
			{:else}
				{#each system.features as feature (feature.key)}
					<div class="p-setting" data-feature={feature.key} data-feature-on={feature.enabled}>
						<div class="p-setting-text">
							<span class="p-setting-label">{feature.name}</span>
							<div class="p-setting-desc">{feature.description}</div>
						</div>
						<div class="p-setting-ctl">
							{#if system.level === "org"}
								<Switch label={feature.name} checked={feature.org} disabled={!system.canEdit || system.busy === feature.key} onchange={(on) => void system.setOrg(feature.key, on)} />
							{:else}
								<Select size="sm" label={feature.name} hideLabel value={system.choiceOf(feature)} options={PROJECT_CHOICES.map((c) => (c.value === "org" ? { ...c, label: `Same as the org (${feature.org ? "on" : "off"})` } : c))} disabled={system.busy === feature.key} onchange={(v) => void system.setProject(feature.key, v)} />
							{/if}
						</div>
					</div>
				{/each}
				<div class="p-setting wide">
					<div class="p-setting-desc">Off hides the feature's pages, commands, agent tools and inbox items. Nothing it kept is removed; turning it on brings it back. The composer, sidebar, messages and checklist are always on.</div>
				</div>
			{/if}
		</div>
	</section>
</div>
