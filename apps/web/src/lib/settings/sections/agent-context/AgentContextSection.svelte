<script lang="ts">
	/* You → Agent context (O10). Stateless: the system is `./agent-context.svelte.ts`. */
	import { onMount } from "svelte";
	import { RadioGroup } from "@yard/shared/ui";
	import { PROJECT_OPTIONS, WORKSPACE_OPTIONS, type AgentContextSystem } from "./agent-context.svelte.ts";

	interface Props {
		system: AgentContextSystem;
	}

	let { system }: Props = $props();

	onMount(system.mount);
</script>

<div class="p-settings" data-you-section="agent-context">
	<section class="p-setgroup" aria-labelledby="you-context">
		<div class="p-setgroup-head"><h2 id="you-context">Agent context</h2><span class="p-c3">What an agent reads when nothing is selected; a selection always wins</span></div>
		<div class="p-setgroup-body">
			<div class="p-setting wide" data-default-context="workspace">
				<div class="p-setting-text">
					<span class="p-setting-label">On a workspace board</span>
					<div class="p-setting-desc">For every workspace you are in</div>
					<RadioGroup class="context-choices" label="On a workspace board" name="default-context-workspace" options={WORKSPACE_OPTIONS} value={system.chosen.workspace} onchange={system.setWorkspace} />
				</div>
			</div>
			<div class="p-setting wide" data-default-context="project">
				<div class="p-setting-text">
					<span class="p-setting-label">In a project</span>
					<div class="p-setting-desc">A project has its spec, its linked blocks and its worktrees</div>
					<RadioGroup class="context-choices" label="In a project" name="default-context-project" options={PROJECT_OPTIONS} value={system.chosen.project} onchange={system.setProject} />
				</div>
			</div>
		</div>
	</section>
</div>

<style>
	:global(.context-choices) {
		margin-top: 8px;
	}
</style>
