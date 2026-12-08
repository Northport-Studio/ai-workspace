<script lang="ts">
	/* Deleting a rule from a project: only here (the workspace keeps it, Reset brings it back) or in the whole workspace. */
	import { ConfirmDialog, RadioCard } from "@yard/shared/ui";
	import type { RuleScope } from "./crew.svelte.ts";

	interface Props {
		name: string;
		/** The workspace cannot be chosen (the person may not change the workspace's rules): why. */
		workspaceRefusal?: string | null;
		busy?: boolean;
		onconfirm: (scope: RuleScope) => void;
		oncancel: () => void;
	}

	let { name, workspaceRefusal = null, busy = false, onconfirm, oncancel }: Props = $props();
	let scope = $state<RuleScope>("project"); // ui-state: the dialog's choice
</script>

<ConfirmDialog title={`Delete the rule “${name}”?`} body="Work that the rule sends goes to the Default rule instead. Agents already running keep going." confirmLabel="Delete rule" tone="danger" {busy} onconfirm={() => onconfirm(scope)} {oncancel}>
	<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-rule-delete-scope={scope}>
		<legend class="sr-only">Where to delete it</legend>
		<RadioCard name="rule-delete-scope" value="project" label="Only in this project" description="The workspace keeps it; Reset brings it back here." checked={scope === "project"} onselect={() => (scope = "project")} />
		<RadioCard name="rule-delete-scope" value="workspace" label="In the whole workspace" description={workspaceRefusal ?? "Removed from every project that has not changed it."} disabled={!!workspaceRefusal} checked={scope === "workspace"} onselect={() => (scope = "workspace")} />
	</fieldset>
</ConfirmDialog>
