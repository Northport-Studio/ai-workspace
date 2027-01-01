<script lang="ts">
	/*
	 * Org → Machines (O20; Pane round-3 settings-machines.html): low-space alerts with what to do, the machines table
	 * (owner, storage, what it keeps, live status, a row menu), the policy, the backup strip with its price, or one
	 * machine's detail. Stateless: the system is `./machines.svelte.ts`.
	 */
	import { onMount } from "svelte";
	import { Alert, Badge, Button, ConfirmDialog, Icon, IconButton, Menu, MenuDivider, MenuItem, Meter, Select, Skeleton, StatusDot, Switch } from "@yard/shared/ui";
	import { goto } from "$app/navigation";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { wakeable } from "#lib/machines/wake.ts";
	import AddMachineDialog from "./AddMachineDialog.svelte";
	import KeepProjectsDialog from "./KeepProjectsDialog.svelte";
	import MachineDetail from "./MachineDetail.svelte";
	import RemoteRunPrompts from "./RemoteRunPrompts.svelte";
	import { diskText, diskUsed, FILL_OPTIONS, KEEP_DAYS_OPTIONS, MODE_OPTIONS, type MachineRow, type MachinesSystem, STATUS, WARN_OPTIONS, whoseText } from "./machines.svelte.ts";

	interface Props {
		system: MachinesSystem;
	}

	let { system }: Props = $props();

	onMount(() => system.mount());
	onMount(() => system.remote.start());
	// The address's ask (`?connect`, `?tab=`), where the old addresses land: applied once it can be.
	$effect(() => system.land());

	const icon = (kind: string) => (kind === "phone" ? "smartphone" : kind === "box" ? "box" : "monitor");
	// ui-state: which row's menu is open, and the button it hangs off
	let menu = $state<{ machine: MachineRow; anchor: HTMLElement } | null>(null);
	/** The Status column: the state, and when an offline machine was last seen. */
	const statusText = (m: MachineRow) => (!m.online && m.lastSeenAt && m.status === "offline" ? `Seen ${relativeTime(m.lastSeenAt)}` : STATUS[m.status].label);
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
		<RemoteRunPrompts system={system.remote} />
		{#each system.lowSpace as m (m.id)}
			<Alert tone={m.status === "stopped" ? "danger" : "warning"} title={m.status === "stopped" ? `${m.name} stopped taking copies` : `${m.name} is low on space`} data-low-space={m.name}>
				{diskText(m)}, below the {system.policy?.warnGb} GB the organization warns at.{m.primary ? " It is a primary, so it keeps a full copy." : ""}{m.status === "stopped" ? " New copies wait until there is space." : ""}
				{#snippet action()}
					<Button size="sm" href={system.filesHref}>Show largest files</Button>
					{#if m.canManage && m.mode !== "on_demand"}<Button size="sm" disabled={system.busy === `mode:${m.id}`} onclick={() => system.setMode(m, "on_demand")} data-make-on-demand>Make on demand</Button>{/if}
				{/snippet}
			</Alert>
		{/each}

		<section class="p-setgroup" aria-labelledby="mc-machines">
			<div class="p-setgroup-head">
				<h2 id="mc-machines">Machines</h2>
				<span class="p-c3">{system.machines.length} {system.machines.length === 1 ? "machine" : "machines"} · {system.primaries.length ? "a primary always keeps a full copy, the rest download files when someone opens them" : "none keeps a full copy yet: set one to Full copy"}</span>
				<span class="p-ml-auto"><Button variant="primary" icon="plus" onclick={system.openAdd} data-add-machine>Add a machine</Button></span>
			</div>
			{#if system.machines.length === 0}
				<div class="p-setgroup-body" data-machines-table>
					<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">No machines yet</span><div class="p-setting-desc">Add a computer or a server with a one-time code; it keeps your projects and runs work.</div></div></div>
				</div>
			{:else}
				<div class="mc-scroll">
					<table class="p-table mc-table" data-machines-table>
						<thead>
							<tr><th>Machine</th><th class="mc-owner">Owner</th><th>Storage</th><th>Keeps</th><th class="mc-status">Status</th><th class="mc-menu" aria-label="Options"></th></tr>
						</thead>
						<tbody>
							{#each system.machines as m (m.id)}
								{@const st = STATUS[m.status]}
								<tr class={[!m.online && "is-off"]} data-machine={m.name}>
									<td>
										<div class="mc-row">
											<Icon name={icon(m.kind)} class="p-i" />
											<span class="p-machine-name">
												<span>
													<a class="mc-name" href={system.detailHref(m)}>{m.name}</a>
													{#if m.primary}<Badge tone="accent" data-primary>Primary</Badge>{/if}
													{#if system.isMine(m)}<Badge tone="outline" data-mine>Yours</Badge>{/if}
													<span class="mc-dot-inline"><StatusDot tone={st.tone} label={st.label} /></span>
												</span>
												<span>{whoseText(m)}{m.region ? ` · ${m.region}` : ""}{m.keepProjectIds.length ? ` · keeps ${m.keepProjectIds.length} in full` : ""}</span>
											</span>
										</div>
									</td>
									<td class="mc-owner" data-machine-owner>{system.ownerOf(m)}</td>
									<td><span class="mc-disk"><Meter label={`${m.name} disk used`} value={diskUsed(m)} text={diskText(m)} /></span></td>
									<td>
										{#if m.kind === "phone"}
											<Badge tone="neutral">Upload source</Badge>
										{:else}
											<Select size="sm" label={`What ${m.name} keeps`} hideLabel value={m.mode} options={MODE_OPTIONS} disabled={!m.canManage || system.busy === `mode:${m.id}`} onchange={(v) => system.setMode(m, v)} />
										{/if}
									</td>
									<td class="mc-status" data-machine-status={m.status}><span class="mc-st"><StatusDot tone={st.tone} label={st.label} /><span class="p-c3 p-sm">{statusText(m)}</span>{#if wakeable(m) && m.canManage}<Button size="sm" variant="ghost" icon="alarm-clock" loading={system.busy === `wake:${m.id}`} onclick={() => void system.wake(m)} data-machine-wake={m.name}>Wake</Button>{/if}</span></td>
									<td class="mc-menu">
										<span data-machine-menu={m.name}><IconButton label={`Options for ${m.name}`} variant="bare" haspopup="menu" expanded={menu?.machine.id === m.id} onclick={(e) => (menu = { machine: m, anchor: e.currentTarget as HTMLElement })}><Icon name="ellipsis" /></IconButton></span>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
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
							<span class="p-setting-label">Yard Cloud backup <Badge tone="outline">Add-on</Badge>{#if backup.status === "active"}<Badge tone="success">On</Badge>{/if}</span>
							<div class="p-setting-desc" data-backup-price>
								{#if !backup.available}Not available on this server{:else}A third full copy off your machines, kept {backup.retentionDays} days after delete.{#if system.backupLine}&nbsp;{system.backupLine}.{/if} Sync between your own machines stays free.{/if}
							</div>
						</div>
						{#if backup.available}
							<div class="p-setting-ctl mc-backup-ctl">
								{#if backup.status === "active"}
									<Button size="sm" href="./billing">Open Billing</Button>
								{:else if system.canManage}
									<Button size="sm" loading={system.busy === "backup"} onclick={system.addBackup} data-backup-add>Add to plan</Button>
								{:else}
									<span class="p-c3 p-sm">Admins add it</span>
								{/if}
							</div>
						{/if}
					</div>
				</div>
			</section>
		{/if}
	{/if}
</div>

{#if menu}
	{@const m = menu.machine}
	<Menu anchor={menu.anchor} placement="bottom-end" label={`Options for ${m.name}`} onclose={() => (menu = null)}>
		<MenuItem icon="settings-2" onselect={() => void goto(system.detailHref(m))}>Open settings</MenuItem>
		<MenuItem icon="folder-open" onselect={() => void goto(system.filesHref)}>Show in Files</MenuItem>
		{#if m.kind !== "phone"}<MenuItem icon="hard-drive" disabled={!m.canManage} onselect={() => system.openKeep(m)}>Choose projects to keep…</MenuItem>{/if}
		<MenuDivider />
		<MenuItem icon="unlink" tone="danger" disabled={!m.canManage} onselect={() => (system.removing = m)}>Remove from org…</MenuItem>
	</Menu>
{/if}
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
	.mc-scroll {
		overflow-x: auto;
		min-width: 0;
	}
	.mc-table td {
		height: 52px;
		vertical-align: middle;
	}
	.mc-menu {
		width: 44px;
	}
	.mc-st {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
	}
	.mc-dot-inline {
		display: none;
	}
	.mc-row {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.mc-backup-ctl {
		flex-direction: column;
		align-items: flex-end;
	}
	@media (max-width: 900px) {
		.mc-owner {
			display: none;
		}
	}
	@media (max-width: 640px) {
		.mc-status {
			display: none;
		}
		.mc-dot-inline {
			display: inline-flex;
		}
		.mc-disk {
			width: 120px;
		}
	}
	.mc-name {
		font-weight: 500;
		color: var(--text);
		text-decoration: none;
	}
	.mc-name:hover {
		text-decoration: underline;
	}

	.mc-disk {
		width: 180px;
	}
	.is-off .mc-name {
		color: var(--text-2);
	}
</style>
