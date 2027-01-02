<script lang="ts">
	// You → Features on fake switches: the org's features with your own "Hide for me" on each. Nothing is saved.
	import type { FeatureState } from "@yard/shared/contract";
	import MyFeaturesSection from "#lib/settings/sections/my-features/MyFeaturesSection.svelte";
	import { MyFeaturesSystem } from "#lib/settings/sections/my-features/my-features.svelte.ts";

	let { noOrg = false }: { noOrg?: boolean } = $props();

	const feature = (key: FeatureState["key"], name: string, description: string, user: boolean | null, enabled = true): FeatureState => ({ key, name, description, enabled, org: enabled, project: null, user });
	let FEATURES = [
		feature("photos", "Photos", "The project's photos and videos, in albums", false),
		feature("insights", "Insights", "Figures of the org's work", null),
		feature("feedback", "Feedback", "What people outside say", null),
		feature("preview", "Preview", "Running apps of a project", true),
		feature("research", "Research", "Research projects and their sources", null, false),
	];
	const deps = {
		load: async () => FEATURES,
		setMine: async (_org: string, key: FeatureState["key"], hidden: boolean) => (FEATURES = FEATURES.map((f) => (f.key === key ? { ...f, user: hidden ? false : null } : f))),
	};
	const inOrg = new MyFeaturesSystem("acme", deps);
	const outside = new MyFeaturesSystem(null, deps);
</script>

<div class="p-page" style="width: 880px; padding: 16px;">
	{#if noOrg}<MyFeaturesSection system={outside} />{:else}<MyFeaturesSection system={inOrg} />{/if}
</div>
