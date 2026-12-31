<script lang="ts">
	/* Org → Machines (O20): the machines table, the policy, the backup strip, or one machine's detail. Stateless: the system is `./machines.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Badge, Button, ConfirmDialog, Icon, Meter, Select, Skeleton, StatusDot, Switch } from "@yard/shared/ui";
	import AddMachineDialog from "./AddMachineDialog.svelte";
	import KeepProjectsDialog from "./KeepProjectsDialog.svelte";
	import MachineDetail from "./MachineDetail.svelte";
	import { diskText, diskUsed, FILL_OPTIONS, KEEP_DAYS_OPTIONS, MODE_OPTIONS, type MachinesSystem, STATUS, WARN_OPTIONS, whoseText } from "./machines.svelte.ts";

	interface Props {
		system: MachinesSystem;
	}

	let { system }: Props = $props();

	onMount(() => system.mount());
	// The address's ask (`?connect`, `?tab=`), where the old addresses land: applied once it can be.
	$effect(() => system.land());

	const icon = (kind: string) => (kind === "phone" ? "smartphone" : kind === "box" ? "box" : "monitor");
</script>

<div class="p-settings" data-org-section="machines">
	{#if system.error}
		<Alert tone="danger" title="Machines did not load">{system.error}</Alert>
	{:else if !system.list}
		<section class="p-setgroup" aria-busy="true"><div class="p-setgroup-body"><div class="p-setting wide"><Skeleton width={260} /></div></div></section>
	{:else if system.detailId}
		{#if system.detail}
			<MachineDetail {system} machine={system.detail} />
		{:else}
			<Alert tone="warning" title="This machine is not in the organization">It may have been removed. <a href={system.listHref}>Back to Machines</a></Alert>
		{/if}
	{:else}
		{#if system.askingHost}
			<Alert tone="info" title="Which machine hosts the apps?" data-hosting-pick>
				Hosting moved into each machine's settings. Open one:
				{#each system.hostable as m, i (m.id)}{i ? ", " : " "}<a href={system.hostingHref(m)} data-hosting-link={m.name}>{m.name}</a>{/each}.
			</Alert>
		{/if}
		{#each system.lowSpace as m (m.id)}
			<Alert tone={m.status === "stopped" ? "danger" : "warning"} title={m.status === "stopped" ? `${m.name} stopped taking copies` : `${m.name} is low on space`} data-low-space={m.name}>
				{diskText(m)}, below the {system.policy?.warnGb} GB the organization warns at.{m.status === "stopped" ? " New copies wait until there is space." : ""}
			</Alert>
		{/each}

		<section class="p-setgroup" aria-labelledby="mc-machines">
			<div class="p-setgroup-head">
				<h2 id="mc-machines">Machines</h2>
				<span class="p-c3">{system.primaries.length ? `${system.primaries.length} keep${system.primaries.length === 1 ? "s" : ""} a copy of every project` : "None keeps a copy yet: set one to Full copy"}</span>
				<span class="p-ml-auto"><Button size="sm" variant="primary" icon="plus" onclick={system.openAdd} data-add-machine>Add a machine</Button></span>
			</div>
			<div class="p-setgroup-body" data-machines-table>
				{#if system.machines.length === 0}
					<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">No machines yet</span><div class="p-setting-desc">Add a computer or a server with a one-time code; it keeps your projects and runs work.</div></div></div>
				{/if}
				{#each system.machines as m (m.id)}
					{@const st = STATUS[m.status]}
					<div class={["p-setting", !m.online && "is-off"]} data-machine={m.name}>
						<div class="p-setting-text mc-row">
							<Icon name={icon(m.kind)} class="p-i" />
							<span class="p-machine-name">
								<span>
									<a class="mc-name" href={system.detailHref(m)}>{m.name}</a>
									{#if m.primary}<Badge tone="accent" data-primary>Primary</Badge>{/if}
									<StatusDot tone={st.tone} label={st.label} /><span class="p-c3">{st.label}</span>
								</span>
								<span>{whoseText(m)}{m.region ? ` · ${m.region}` : ""}{m.keepProjectIds.length ? ` · keeps ${m.keepProjectIds.length} in full` : ""}</span>
							</span>
						</div>
						<div class="p-setting-ctl mc-ctl">
							<span class="mc-disk"><Meter label={`${m.name} disk used`} value={diskUsed(m)} text={diskText(m)} /></span>
							{#if m.kind === "phone"}
								<Badge tone="neutral">Upload source</Badge>
							{:else}
								<Select size="sm" label={`What ${m.name} keeps`} hideLabel value={m.mode} options={MODE_OPTIONS} disabled={!m.canManage || system.busy === `mode:${m.id}`} onchange={(v) => system.setMode(m, v)} />
							{/if}
						</div>
					</div>
				{/each}
			</div>
		</section>

		{#if system.policy}
			{@const policy = system.policy}
			<section class="p-setgroup" aria-labelledby="mc-policy" data-machine-policy>
				<div class="p-setgroup-head"><h2 id="mc-policy">When a disk fills</h2><span class="p-c3">{system.canManage ? "For every machine of the organization" : "Only admins change these"}</span></div>
				<div class="p-setgroup-body">
					<div class={["p-setting", !system.canManage && "is-disabled"]}>
						<div class="p-setting-text"><span class="p-setting-label">On a primary machine</span><div class="p-setting-desc">Keep the newest files and warn, or stop taking copies until there is space</div></div>
						<div class="p-setting-ctl"><Select size="sm" label="When a primary fills" hideLabel value={policy.fillPolicy} options={FILL_OPTIONS} disabled={!system.canManage || system.busy === "policy"} onchange={(v) => system.setPolicy({ fillPolicy: v as typeof policy.fillPolicy })} /></div>
					</div>
					<div class={["p-setting", !system.canManage && "is-disabled"]}>
						<div class="p-setting-text"><span class="p-setting-label">Warn below</span><div class="p-setting-desc">Whoever manages the machine is told once, until space is back</div></div>
						<div class="p-setting-ctl"><Select size="sm" label="Warn below" hideLabel value={String(policy.warnGb)} options={WARN_OPTIONS} disabled={!system.canManage || system.busy === "policy"} onchange={(v) => system.setPolicy({ warnGb: Number(v) as typeof policy.warnGb })} /></div>
					</div>
					<div class={["p-setting", !system.canManage && "is-disabled"]}>
						<div class="p-setting-text"><span class="p-setting-label">On-demand copies stay</span><div class="p-setting-desc">After a project was last opened on the machine</div></div>
						<div class="p-setting-ctl"><Select size="sm" label="On-demand copies stay" hideLabel value={String(policy.onDemandKeepDays)} options={KEEP_DAYS_OPTIONS} disabled={!system.canManage || system.busy === "policy"} onchange={(v) => system.setPolicy({ onDemandKeepDays: Number(v) as typeof policy.onDemandKeepDays })} /></div>
					</div>
					<div class={["p-setting", !system.canManage && "is-disabled"]}>
						<div class="p-setting-text"><span class="p-setting-label">Phones upload on cellular</span><div class="p-setting-desc">Off: phones wait for Wi-Fi</div></div>
						<div class="p-setting-ctl"><Switch label="Phones upload on cellular" checked={policy.cellular} disabled={!system.canManage || system.busy === "policy"} onchange={(on) => system.setPolicy({ cellular: on })} /></div>
					</div>
				</div>
			</section>
		{/if}

		{#if system.list.backup}
			{@const backup = system.list.backup}
			<section class="p-setgroup" aria-labelledby="mc-backup" data-backup-strip>
				<div class="p-setgroup-head"><h2 id="mc-backup">Yard Cloud backup</h2><span class="p-c3">A copy off your machines, kept {backup.retentionDays} days</span></div>
				<div class="p-setgroup-body">
					<div class={["p-setting", !backup.available && "is-disabled"]}>
						<div class="p-setting-text">
							<span class="p-setting-label">{backup.status === "active" ? `On · ${backup.sizeGb} GB` : "Off"}</span>
							<div class="p-setting-desc">{backup.available ? "Turn it on under Billing" : "Not available on this server"}</div>
						</div>
						{#if backup.available}<div class="p-setting-ctl"><Button size="sm" href="./billing">Open Billing</Button></div>{/if}
					</div>
				</div>
			</section>
		{/if}
	{/if}
</div>

{#if system.adding}
	<AddMachineDialog {system} />
{/if}
{#if system.keeping}
	<KeepProjectsDialog {system} machine={system.keeping} />
{/if}
{#if system.removing}
	{@const target = system.removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove ${target.name}?`}
		body="It stops running work and keeping copies for the organization. The files already on it stay on it."
		confirmLabel="Remove"
		busy={system.busy === `remove:${target.id}`}
		onconfirm={() => void system.confirmRemove()}
		oncancel={() => (system.removing = null)}
	/>
{/if}

<style>
	.mc-row {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.mc-name {
		font-weight: 500;
		color: var(--text);
		text-decoration: none;
	}
	.mc-name:hover {
		text-decoration: underline;
	}
	.mc-ctl {
		gap: 12px;
	}
	.mc-disk {
		width: 180px;
	}
	.is-off .mc-name {
		color: var(--text-2);
	}
</style>
