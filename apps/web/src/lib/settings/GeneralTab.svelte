<script lang="ts">
	/* General: what the workspace is called, the model its agents start with, what happens to worktrees, and archiving it. */
	import { ConfirmDialog, DangerRow, Select, SettingsSection, TextField, ToggleRow } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { SettingsForm } from "./form.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		form: SettingsForm;
		/** Enter in the name field: save. */
		onsave: () => void;
		onarchived: () => void;
	}

	let { session, form, onsave, onarchived }: Props = $props();

	const workspace = $derived(session.workspace!);
	const canManage = $derived(session.isOwner);
</script>

<SettingsSection title="Workspace" description={canManage ? undefined : "Organization owners and admins can change these."}>
	<TextField
		label="Name"
		name="workspace-name"
		value={form.name}
		disabled={!canManage}
		class="!gap-[6px] [&_input]:!px-[11px] [&_input]:!py-[9px] [&_input]:!text-[13px] [&>span]:!rounded-[8px]"
		oninput={(value) => (form.name = value)}
		onenter={onsave}
	/>
</SettingsSection>

<SettingsSection title="Agents" description="What project agents and chats start with when a person has not picked a model.">
	<div class="flex flex-wrap gap-[8px]" role="group" aria-label="Default model for agents" data-default-agent>
		<Select label="Default model" hideLabel class="min-w-[180px] flex-1" value={form.modelValue} options={form.modelChoices} placeholder="No default · each person picks" disabled={!canManage} onchange={(value) => form.pickModel(value)} />
		{#if form.effortChoices.length > 0}
			<Select label="Default effort" hideLabel class="w-[150px] max-w-full" value={form.agentDefaults.defaultEffort ?? ""} options={form.effortChoices} disabled={!canManage} onchange={(value) => form.pickEffort(value)} />
		{/if}
	</div>
	<ToggleRow
		title="Delete project worktrees when done"
		description="When its pull request is merged, or when you mark the project done. Checkouts with unpushed work are kept; branches stay on the remote."
		checked={form.deleteWorktrees}
		disabled={!canManage}
		onchange={(checked) => (form.deleteWorktrees = checked)}
	/>
</SettingsSection>

<SettingsSection
	title="History remote"
	description={canManage
		? "Push every commit of this workspace's history to a git remote of your own, as a backup or to read it elsewhere. Optional."
		: "Where this workspace's history is pushed. Only the workspace's owner can change it."}
>
	<div data-history-remote>
		<TextField
			label="Push history to"
			name="history-remote"
			type="url"
			mono
			autocomplete="off"
			placeholder="https://github.com/northport/yard-history.git"
			value={form.historyRemote}
			disabled={!canManage}
			error={form.historyRemoteTouched ? form.historyRemoteError : null}
			hint={form.historyRemote.trim() ? `Commits go to the branch yard/${workspace.slug}. Leave the field empty to stop pushing.` : "Empty: history stays in Yard only."}
			class="!gap-[6px] [&_input]:!px-[11px] [&_input]:!py-[9px] [&>span]:!rounded-[8px]"
			oninput={(value) => (form.historyRemote = value)}
			onblur={() => (form.historyRemoteTouched = true)}
			onenter={onsave}
		/>
	</div>
</SettingsSection>

{#if canManage}
	<SettingsSection title="Danger zone">
		<DangerRow title="Archive workspace" description="Stops the runtime; files are kept for the retention period" actionLabel="Archive" onaction={() => (form.confirmingArchive = true)} />
	</SettingsSection>
{/if}

{#if form.confirmingArchive}
	<ConfirmDialog
		title={`Archive "${workspace.name}"?`}
		body="The runtime stops and the workspace leaves the list. Its files are kept in storage for the organization's retention period."
		confirmLabel="Archive workspace"
		tone="danger"
		busy={form.archiving}
		onconfirm={async () => (await form.archive()) && onarchived()}
		oncancel={() => (form.confirmingArchive = false)}
	/>
{/if}
