<script lang="ts">
	/*
	 * The Runners panel: the one place runners are managed, opened from the Runners pill on every page. This
	 * workspace's runners first (inside a workspace), then the organization's, the person's own and the official ones;
	 * every row opens its settings. Connect a machine is the foot's one action.
	 */
	import { Banner, Button, Icon, IconButton, RunnerDeviceChange, RunnerRow, RunnerVaultApproval, SidePanel } from "@yard/shared/ui";
	import { platformSpec } from "#lib/format/runners.ts";
	import type { RunnersPanelState } from "./runners-panel.svelte.ts";

	interface Props {
		panel: RunnersPanelState;
		onclose: () => void;
	}

	let { panel, onclose }: Props = $props();

	const ws = $derived(panel.workspace.data);
	type Runner = (typeof panel.runners.runners)[number];
</script>

{#snippet row(runner: Runner, note?: string)}
	{@const again = panel.again(runner)}
	<div class="flex flex-col" data-runner-row={runner.id}>
		<RunnerRow
			variant="item"
			name={runner.name}
			kind={runner.kind}
			owner={runner.kind === "personal" && !runner.mine ? (runner.owner?.name ?? undefined) : undefined}
			spec={panel.spec(runner)}
			workspaces={runner.workspaceCount}
			online={runner.online}
			lastSeen={panel.lastSeen(runner)}
			notice={panel.notice(runner)}
			problem={runner.capabilities?.dataDirProblem ?? undefined}
			warning={panel.warning(runner)}
			vault={panel.vault.statusOf(runner.id) ?? undefined}
			vaultLabel={again?.vaultLabel}
			vaultProblem={panel.vault.problemOf(runner.id) ?? undefined}
			hideState={runner.kind === "official" || runner.kind === "official-pro"}
			{note}
			href={panel.settingsHref(runner)}
		>
			{#snippet trailing()}
				{#if runner.updatePending && panel.manages(runner)}
					<Button variant="ghost" size="sm" onclick={() => panel.cancelUpdate(runner)}>Cancel update</Button>
				{:else if panel.canUpdate(runner)}
					<Button variant="secondary" size="sm" loading={panel.runners.updateBusy === runner.id && !panel.runners.updateMode} onclick={() => panel.update(runner)}>Update</Button>
				{/if}
				{#if panel.manages(runner) && runner.online && !panel.runners.updating[runner.id]}
					<Button variant="ghost" size="sm" loading={panel.runners.restartBusy === runner.id} onclick={() => panel.restart(runner)}>Restart</Button>
				{/if}
			{/snippet}
		</RunnerRow>
		{#if panel.admin && panel.vault.candidate(runner.id)}
			{@const candidate = panel.vault.candidate(runner.id)!}
			<div class="px-2 pb-2"><RunnerVaultApproval runner={runner.name} hostname={candidate.hostname} fingerprint={candidate.fingerprint} online={candidate.online} busy={panel.vault.busy === runner.id} highlight={panel.highlighted === runner.id} onapprove={() => panel.approveVault(runner)} /></div>
		{/if}
		{#if panel.manages(runner) && runner.device?.change}
			{@const change = runner.device.change}
			<div class="px-2 pb-2">
				<RunnerDeviceChange
					runner={runner.name}
					pinned={runner.device.hostname ? { hostname: runner.device.hostname, os: runner.device.os ?? "" } : null}
					incoming={{ hostname: change.hostname, os: change.os, ip: change.ip, since: panel.since(change.firstSeenAt) }}
					waiting={change.waiting}
					busy={panel.deviceBusy?.startsWith(`${runner.id}:`) ? (panel.deviceBusy.endsWith(":approve") ? "approve" : "reject") : null}
					onapprove={() => panel.decideDevice(runner, "approve")}
					onreject={() => panel.decideDevice(runner, "reject")}
				/>
			</div>
		{/if}
	</div>
{/snippet}

{#snippet list(title: string, runners: Runner[], attr: string, notes: (r: Runner) => string | undefined = () => undefined)}
	{#if runners.length}
		<section class="flex flex-col gap-2" {...{ [attr]: "" }}>
			<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">{title}</h3>
			<div class="flex flex-col divide-y divide-line rounded-(--r-3) border border-line bg-(--panel) p-0.5">
				{#each runners as runner (runner.id)}{@render row(runner, notes(runner))}{/each}
			</div>
		</section>
	{/if}
{/snippet}

<SidePanel title="Computers" description={panel.description} {onclose} data={{ "data-runners-panel": "" }}>
	{#if panel.approveNotice}
		<div data-vault-approve-notice><Banner tone="info">
			{panel.approveNotice}
			{#snippet action()}<IconButton label="Dismiss" size={24} onclick={() => (panel.approveNotice = null)}><Icon name="x" size={16} /></IconButton>{/snippet}
		</Banner></div>
	{/if}
	{#if panel.admin && panel.vault.stuck}
		<div data-vault-stuck><Banner tone="amber">
			No online computer can share this organization's vault key, so computers approved for it cannot get it. Bring a computer that holds the vault back online, or reset the vault.
			{#snippet action()}<Button variant="secondary" size="sm" href={panel.vaultSettingsHref}>Vault settings</Button>{/snippet}
		</Banner></div>
	{/if}

	{#if panel.workspaceId && ws}
		<section class="flex flex-col gap-2" data-runners-workspace>
			<div class="flex items-center gap-2">
				<h3 class="m-0 flex-1 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">This workspace</h3>
				<a class="text-(length:--text-sm)/(--lh) font-medium text-accent-text no-underline hover:underline" href={panel.manageWorkspaceHref}>Manage</a>
			</div>
			<div class="flex flex-col divide-y divide-line rounded-(--r-3) border border-line bg-(--panel) p-0.5">
				{#if ws.home}
					<RunnerRow variant="item" name={ws.home.name} kind={ws.home.kind} spec={platformSpec(ws.home)} online={ws.home.online} workspaces={0} note="home" href={panel.settingsHref(ws.home)} />
				{/if}
				{#each ws.allowed as a (a.runner.id)}
					<RunnerRow variant="item" name={a.runner.name} kind={a.runner.kind} spec={platformSpec(a.runner)} online={a.runner.online} workspaces={0} note={a.containerTitle ? `allowed for ${a.containerTitle}` : "also allowed"} href={panel.settingsHref(a.runner)} />
				{/each}
			</div>
		</section>
	{/if}

	{#if panel.runners.loaded && panel.runners.runners.length === 0}
		<p class="m-0 rounded-(--r-3) border border-line bg-(--panel) px-3 py-2.5 text-(length:--text-md)/(--lh) text-(--text-2)" data-runners-empty>No computers yet. Connect a machine: a server, a cloud VM or your own PC.</p>
	{/if}
	{@render list("The organization's", panel.orgRunners, "data-runner-list")}
	{@render list("Yours", panel.personalRunners, "data-personal-list")}
	{@render list("Official", panel.officialRunners, "data-official-list", (r) => (r.id === panel.defaultId ? "default for new workspaces" : undefined))}

	{#snippet foot()}
		<Button variant="primary" size="md" href={panel.connectHref}><Icon name="plus" size={16} />Connect a machine</Button>
		<span class="ml-auto text-(length:--text-sm)/(--lh) text-(--text-2)">A row opens its settings</span>
	{/snippet}
</SidePanel>
