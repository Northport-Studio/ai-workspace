<script lang="ts">
	/* One machine (O20): its state, disk, what it keeps and the keep list, its run settings (hosting, agents at once, direct address, token), and Remove. Stateless. */
	import { Alert, Badge, Button, ConfirmDialog, Meter, Select, StatusDot } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { wakeable } from "#lib/machines/wake.ts";
	import HostingDialog from "./HostingDialog.svelte";
	import MachineRunSettings from "./MachineRunSettings.svelte";
	import RotatedTokenDialog from "./RotatedTokenDialog.svelte";
	import { diskText, diskUsed, MODE_HINT, MODE_LABEL, MODE_OPTIONS, type MachineRow, type MachinesSystem, STATUS, whoseText } from "./machines.svelte.ts";

	interface Props {
		system: MachinesSystem;
		machine: MachineRow;
	}

	let { system, machine }: Props = $props();

	const st = $derived(STATUS[machine.status]);
	const run = $derived(system.run);
	const runner = $derived(run.runnerOf(machine));
</script>

<div class="p-hstack md-back"><Button size="sm" variant="ghost" icon="arrow-left" href={system.listHref}>Machines</Button></div>

<section class="p-setgroup" aria-labelledby="md-title" data-machine-detail={machine.name}>
	<div class="p-setgroup-head">
		<h2 id="md-title">{machine.name}</h2>
		{#if machine.primary}<Badge tone="accent">Primary</Badge>{/if}
		<StatusDot tone={st.tone} label={st.label} /><span class="p-c3">{st.label}</span>
		{#if wakeable(machine) && machine.canManage}<Button size="sm" icon="alarm-clock" loading={system.busy === `wake:${machine.id}`} onclick={() => void system.wake(machine)} data-machine-wake={machine.name}>Wake</Button>{/if}
	</div>
	<div class="p-setgroup-body">
		<div class="p-setting">
			<div class="p-setting-text"><span class="p-setting-label">Whose</span><div class="p-setting-desc">{whoseText(machine)}{machine.region ? ` · ${machine.region}` : ""}</div></div>
			<div class="p-setting-ctl"><span class="p-c3">{machine.version ? `Yard ${machine.version}` : ""}{machine.lastSeenAt && !machine.online ? ` · last seen ${relativeTime(machine.lastSeenAt)}` : ""}</span></div>
		</div>
		<div class="p-setting">
			<div class="p-setting-text"><span class="p-setting-label">Disk</span><div class="p-setting-desc">{machine.disk ? `Reported ${relativeTime(machine.disk.reportedAt)}` : "Reported every 10 minutes while it is online"}</div></div>
			<div class="p-setting-ctl md-disk"><Meter label="Disk used" value={diskUsed(machine)} text={diskText(machine)} /></div>
		</div>
		<div class={["p-setting", !machine.canManage && "is-disabled"]} data-sync-mode>
			<div class="p-setting-text"><span class="p-setting-label">What it keeps</span><div class="p-setting-desc">{machine.kind === "phone" ? "A phone uploads what it makes and keeps no copies" : MODE_HINT[machine.mode]}</div></div>
			<div class="p-setting-ctl">
				{#if machine.kind === "phone"}
					<Badge tone="neutral">{MODE_LABEL.runner_only}</Badge>
				{:else}
					<Select size="sm" label="What it keeps" hideLabel value={machine.mode} options={MODE_OPTIONS} disabled={!machine.canManage || system.busy === `mode:${machine.id}`} onchange={(v) => system.setMode(machine, v)} />
				{/if}
			</div>
		</div>
		{#if machine.kind !== "phone"}
			<div class={["p-setting", !machine.canManage && "is-disabled"]}>
				<div class="p-setting-text">
					<span class="p-setting-label">Always keeps</span>
					<div class="p-setting-desc">{machine.keepProjectIds.length ? machine.keepProjectIds.map((id) => system.projectName(id)).join(", ") : "No projects beyond what its mode keeps"}</div>
				</div>
				<div class="p-setting-ctl"><Button size="sm" icon="pin" disabled={!machine.canManage} onclick={() => system.openKeep(machine)} data-keep>Keep these projects…</Button></div>
			</div>
		{/if}
	</div>
</section>

{#if runner}
	<MachineRunSettings
		{runner}
		busy={run.busy}
		directValue={run.directValue(runner)}
		directDirty={run.directDirty(runner)}
		onhosting={() => run.openHosting(runner)}
		onagents={(v) => void run.setAgents(runner, v)}
		ondirect={(v) => run.typeDirect(runner, v)}
		onsavedirect={() => void run.saveDirect(runner)}
		oncheckdirect={() => void run.checkDirect(runner)}
		oncleardirect={() => void run.clearDirect(runner)}
		onrotate={() => run.askRotate(runner)}
	/>
	{#if run.hostingFor === runner.id && run.hosting}
		{@const hosting = run.hosting}
		<HostingDialog name={machine.name} hosting={hosting.hosting} form={hosting.form} busy={hosting.busy} error={hosting.error} oncopy={(t) => void run.copy(t)} onsave={() => void run.saveHosting().then((ok) => ok && run.closeHosting())} onverify={() => void run.verifyHosting()} onclose={run.closeHosting} />
	{/if}
	{#if run.confirming === runner.id}
		<ConfirmDialog
			tone="danger"
			title={`Rotate the token of ${machine.name}?`}
			body={runner.online ? "It gets a new token now and stays connected. The old token stops working at once." : "It is offline: the old token stops working at once, and it connects again only with the new one, run on the machine."}
			confirmLabel="Rotate token"
			busy={run.busy === "rotate"}
			onconfirm={() => void run.rotate()}
			oncancel={run.cancelRotate}
			data-rotate-confirm=""
		/>
	{/if}
	{#if run.rotated && run.rotated.runner.id === runner.id}
		<RotatedTokenDialog rotated={run.rotated} oncopy={(t) => void run.copy(t)} ondone={run.closeRotated} />
	{/if}
{/if}

{#if machine.status === "low_space" || machine.status === "stopped"}
	<Alert tone={machine.status === "stopped" ? "danger" : "warning"} title={machine.status === "stopped" ? "It stopped taking copies" : "It is low on space"}>Free space on it, or set it to keep less.</Alert>
{/if}

{#if machine.canManage && machine.scope !== "official"}
	<section class="p-setgroup" aria-labelledby="md-remove">
		<div class="p-setgroup-head"><h2 id="md-remove">Remove</h2></div>
		<div class="p-setgroup-body">
			<div class="p-setting">
				<div class="p-setting-text"><span class="p-setting-label">Remove this machine</span><div class="p-setting-desc">It stops running work and keeping copies; its files stay on it</div></div>
				<div class="p-setting-ctl"><Button size="sm" variant="danger" icon="trash-2" onclick={() => (system.removing = machine)}>Remove…</Button></div>
			</div>
		</div>
	</section>
{/if}

<style>
	.md-back {
		margin-bottom: -8px;
	}
	.md-disk {
		width: 220px;
	}
</style>
