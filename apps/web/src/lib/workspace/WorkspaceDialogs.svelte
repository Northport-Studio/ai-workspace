<script lang="ts">
	/** The workspace's own dialogs (`+layout.svelte`): Share, the settings, a project's dialogs, Reset files, and Delete. */
	import type { ComponentProps } from "svelte";
	import { ConfirmDialog } from "@yard/shared/ui";
	import ContainerDialogs from "#lib/container/ContainerDialogs.svelte";
	import type { DeleteConfirms } from "#lib/library/delete-confirm.svelte.ts";
	import { closeSettings, openSettings, type SettingsTab } from "#lib/settings/tabs.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import SettingsDialog from "./SettingsDialog.svelte";
	import ShareDialog from "./ShareDialog.svelte";

	type Settings = ComponentProps<typeof SettingsDialog>;

	let {
		session,
		orgName,
		share,
		onshare,
		settingsTab,
		project,
		crew,
		fieldAccess,
		onsaved,
		onarchived,
		onsettingsfailed,
		takeFiles,
		confirmReset,
		onresetclose,
		confirmDelete,
	}: {
		session: WorkspaceSession;
		orgName: string;
		/** The Share dialog is open; `onshare(false)` closes it. */
		share: boolean;
		onshare: (open: boolean) => void;
		/** The settings tab the address names, or null with the settings closed. */
		settingsTab: SettingsTab | null;
		project: string | null;
		crew: Settings["crew"];
		fieldAccess: Settings["fieldAccess"];
		onsaved: Settings["onsaved"];
		onarchived: () => void;
		/** The settings dialog itself failed: say so, the workspace stays on screen. */
		onsettingsfailed: (error: unknown) => void;
		takeFiles: ComponentProps<typeof ContainerDialogs>["takeFiles"];
		confirmReset: boolean;
		onresetclose: () => void;
		confirmDelete: DeleteConfirms | null;
	} = $props();
</script>

{#if share}
	<ShareDialog {session} {orgName} onclose={() => onshare(false)} />
{/if}
{#if settingsTab}
	<!-- If the dialog itself fails, say so and close it: the workspace stays on screen, not the error page. -->
	<svelte:boundary
		onerror={(error) => {
			onsettingsfailed(error);
			void closeSettings();
		}}
	>
		<SettingsDialog
			{session}
			tab={settingsTab}
			{project}
			ontab={(tab) => openSettings(tab)}
			{onsaved}
			{onarchived}
			onshare={async () => {
				await closeSettings();
				onshare(true);
			}}
			onclose={() => closeSettings()}
			{crew}
			{fieldAccess}
		/>
		{#snippet failed()}{/snippet}
	</svelte:boundary>
{/if}
<ContainerDialogs {session} {takeFiles} />
{#if confirmReset}
	<ConfirmDialog
		title="Reset workspace files?"
		body={`${session.workspace?.runner?.name ?? "The computer"} moves what is left of this workspace's files to its trash (kept for a day) and starts them again empty. Its repositories, projects, canvas and settings are kept: repositories are cloned again and projects set up again.`}
		confirmLabel="Reset files"
		tone="danger"
		busy={session.resetting ?? false}
		onconfirm={async () => {
			if (await session.resetFiles()) onresetclose();
		}}
		oncancel={onresetclose}
	/>
{/if}
{#if confirmDelete?.current}
	{@const ask = confirmDelete.current}
	<ConfirmDialog title={ask.title} body={ask.body} confirmLabel={ask.confirmLabel} tone="danger" busy={ask.busy} onconfirm={ask.confirm} oncancel={ask.cancel} />
{/if}
