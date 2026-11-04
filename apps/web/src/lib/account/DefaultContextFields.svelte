<script lang="ts">
	import { RadioCard } from "@yard/shared/ui";
	import { PROJECT_CHOICES, WORKSPACE_CHOICES, type ProjectDefault, type WorkspaceDefault } from "#lib/format/default-context.ts";
	import ChoiceLegend from "./ChoiceLegend.svelte";

	interface Props {
		workspace: WorkspaceDefault;
		project: ProjectDefault;
		/** In the account settings dialog (see `ChoiceLegend`). */
		settings?: boolean;
		onworkspace: (value: WorkspaceDefault) => void;
		onproject: (value: ProjectDefault) => void;
	}

	let { workspace, project, settings = false, onworkspace, onproject }: Props = $props();
</script>

<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-default-context="workspace">
	<ChoiceLegend {settings} first title="On a workspace board" description="Kept on your account, for every workspace you are in." />
	{#each WORKSPACE_CHOICES as option (option.value)}
		<RadioCard name="default-context-workspace" value={option.value} checked={workspace === option.value} label={option.label} description={option.description} icon={option.icon} onselect={() => onworkspace(option.value)} />
	{/each}
</fieldset>

<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-default-context="project">
	<ChoiceLegend {settings} title="In a project" description="A project has its spec, its linked blocks and its worktrees." />
	{#each PROJECT_CHOICES as option (option.value)}
		<RadioCard name="default-context-project" value={option.value} checked={project === option.value} label={option.label} description={option.description} icon={option.icon} onselect={() => onproject(option.value)} />
	{/each}
</fieldset>
