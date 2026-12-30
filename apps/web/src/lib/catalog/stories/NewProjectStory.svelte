<script lang="ts">
	import NewProjectDialog from "#lib/project-new/NewProjectDialog.svelte";
	import { NewProjectState } from "#lib/project-new/new-project.svelte.ts";
	import type { Step } from "#lib/project-new/new-project.ts";
	import { OFFLINE_SOURCES, SOURCES } from "./OrgHomeData.ts";

	/* New project (O5) drawn from fixtures: nothing is fetched and Create project makes nothing. */
	let { state = "template", phone = false, step = "basics" }: { state?: string; phone?: boolean; step?: string } = $props();

	function system() {
		const flow = new NewProjectState(() => "northport", state === "offline" ? OFFLINE_SOURCES : SOURCES);
		flow.loaded = true;
		if (state === "taken") {
			flow.setName("Website");
			flow.setKey("WEB");
		} else flow.setName(state === "blank" ? "Field kit" : "Harbour");
		if (state === "template") {
			flow.setTemplate("pt_1");
			flow.attach("rp_3", true);
			flow.setBranch("rp_3", "harbour");
		}
		flow.go(step as Step);
		return flow;
	}

	const flow = $derived(system());
	const noop = () => {};
</script>

<div class="frame" data-new-project-story={state}>
	<NewProjectDialog {flow} org="northport" orgName="Northport" {phone} hue={5} oncreate={noop} onclose={noop} />
</div>

<style>
	.frame {
		min-height: 100%;
	}
</style>
