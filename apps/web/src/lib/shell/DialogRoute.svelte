<script lang="ts">
	import type { ComponentProps } from "svelte";
	import AccountSettingsDialog from "#lib/account/AccountSettingsDialog.svelte";
	import OrgSettingsDialog from "#lib/org-settings/OrgSettingsDialog.svelte";
	import ConnectMachineDialog from "#lib/runners/ConnectMachineDialog.svelte";
	import RunnerSettingsDialog from "#lib/runners/RunnerSettingsDialog.svelte";
	import RunnersPanel from "#lib/runners/RunnersPanel.svelte";
	import RunnerUpdateConfirm from "#lib/runners/RunnerUpdateConfirm.svelte";
	import type { WorkspaceNav } from "#lib/workspace/nav.svelte.ts";
	import type { DialogRouteState } from "./dialog-route.svelte.ts";

	type Account = ComponentProps<typeof AccountSettingsDialog>;

	/** The query-parameter dialogs of an org (`dialog-route.svelte.ts`), over the old chrome or the shell. */
	interface Props {
		dialogs: DialogRouteState;
		nav: WorkspaceNav;
		orgState: ComponentProps<typeof OrgSettingsDialog>["orgState"];
		user: Account["user"];
		appearance: Account["appearance"];
		feedbackOpen: boolean;
		onfeedback: () => void;
	}

	let { dialogs, nav, orgState, user, appearance, feedbackOpen, onfeedback }: Props = $props();
</script>

{#if dialogs.settingsRunner}
	{#key dialogs.settingsRunner.id}
		<RunnerSettingsDialog
			runners={nav.runners}
			runner={dialogs.settingsRunner}
			canManage={dialogs.managesRunner(dialogs.settingsRunner)}
			tab={dialogs.runnerTab}
			ontab={(tab) => dialogs.runnerTabTo(tab)}
			onclose={() => dialogs.closeRunner()}
		/>
	{/key}
{/if}
{#if dialogs.runnersOpen && orgState.org}
	<RunnersPanel panel={dialogs.runnersPanel} onclose={() => dialogs.closeRunners()} />
	<RunnerUpdateConfirm runners={nav.runners} />
{/if}
{#if dialogs.connectOpen && orgState.org && dialogs.connectMachine}
	<ConnectMachineDialog state={dialogs.connectMachine} onclose={() => dialogs.closeConnect()} />
{/if}
{#if dialogs.orgSection && orgState.org}
	<OrgSettingsDialog {orgState} section={dialogs.orgSection} onsection={dialogs.orgSectionTo} onclose={dialogs.closeOrgSettings} integrations={dialogs.orgIntegrations} usage={dialogs.orgUsage} />
{/if}
{#if dialogs.accountTab}
	<AccountSettingsDialog {user} {appearance} tab={dialogs.accountTab} ontab={dialogs.accountTabTo} onclose={dialogs.closeAccount} {feedbackOpen} {onfeedback} />
{/if}
