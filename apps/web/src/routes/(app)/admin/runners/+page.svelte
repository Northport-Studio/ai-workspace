<script lang="ts">
	import { onMount } from "svelte";
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, EmptyState, Modal, RunnerDeviceChange, RunnerRow, Segmented, SettingsHeading, Skeleton, TextField } from "@yard/shared/ui";
	import { admin, type AdminRunner } from "#lib/admin/admin.svelte.ts";
	import { copyText } from "#lib/state/nav.ts";
	import { runnerSpec, runnerUpdateNotice } from "#lib/state/runners.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => {
		void admin.loadRunners();
		void admin.loadRunnerRelease();
	});

	let registering = $state(false);
	let name = $state("");
	let tier = $state<"standard" | "pro">("standard");
	let created = $state<{ name: string; command: string } | null>(null);

	async function register() {
		const result = await admin.registerOfficial(name.trim(), tier);
		if (result) created = { name: result.runner.name, command: result.installCommand };
	}

	async function decide(runner: AdminRunner, action: "approve" | "reject") {
		if (await admin.decideDevice(runner, action)) toasts.show(action === "approve" ? `${runner.name} is pinned to its new machine` : `Refused the other machine for ${runner.name}`);
		else toasts.show(admin.error ?? "Could not decide", "error");
	}

	async function update(runner: AdminRunner) {
		const started = await admin.updateRunner(runner);
		if (started) toasts.show(`${runner.name} is updating to ${started.to}. It goes offline for a moment.`);
		else toasts.show(admin.error ?? "Could not update the runner", "error");
	}
</script>

<SettingsHeading first title="Runners" description="Every runner: the official ones this instance offers to all organizations, and each organization's own.">
	{#snippet aside()}<Button variant="outline" size="sm" onclick={() => ((registering = true), (created = null), (name = ""))}>Register official runner</Button>{/snippet}
</SettingsHeading>
{#if !admin.runners}
	<Skeleton width={240} />
{:else if admin.runners.length === 0}
	<EmptyState title="No runners yet">Register an official runner, or let organizations register their own.</EmptyState>
{:else}
	<div class="flex flex-col gap-[10px]" data-admin-runners>
		{#each admin.runners as runner (runner.id)}
			<RunnerRow
				name={runner.name}
				kind={runner.kind}
				spec="{runner.org ? `${runner.org.name} · ` : ''}{runnerSpec(runner)}{runner.device ? ` · ${runner.device.state}` : ''}"
				workspaces={runner.workspaceCount}
				online={runner.online}
				lastSeen={runner.online ? undefined : relativeTime(runner.lastSeenAt) || undefined}
				notice={runnerUpdateNotice(runner, admin.latestRunner) ?? undefined}
			>
				{#snippet trailing()}
					{#if runner.online && runnerUpdateNotice(runner, admin.latestRunner)}
						<Button size="xs" loading={admin.busy === `update:${runner.id}`} onclick={() => update(runner)}>Update</Button>
					{/if}
				{/snippet}
			</RunnerRow>
			{#if runner.device?.change}
				{@const change = runner.device.change}
				<RunnerDeviceChange
					runner={runner.name}
					pinned={runner.device.hostname ? { hostname: runner.device.hostname, os: runner.device.os ?? "" } : null}
					incoming={{ hostname: change.hostname, os: change.os, ip: change.ip, since: relativeTime(change.firstSeenAt) }}
					waiting={change.waiting}
					busy={admin.busy === `device:${runner.id}` ? "approve" : null}
					onapprove={() => decide(runner, "approve")}
					onreject={() => decide(runner, "reject")}
				/>
			{/if}
		{/each}
	</div>
{/if}

{#if registering}
	<Modal label="Register official runner" width={560} onclose={() => (registering = false)}>
		{#if !created}
			<DialogHeader title="Register official runner" description="Offered to every organization on this instance. Pro runners only to paid plans." />
			<DialogBody>
				<div class="flex flex-col gap-[12px]">
					<TextField label="Name" mono placeholder="yard-standard-01" value={name} oninput={(v) => (name = v)} />
					<Segmented items={[{ value: "standard", label: "Standard" }, { value: "pro", label: "Pro" }]} value={tier} onchange={(v) => (tier = v as "standard" | "pro")} label="Tier" />
					{#if admin.error}<Banner tone="red">{admin.error}</Banner>{/if}
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={() => (registering = false)}>Cancel</Button>
				<Button size="sm" loading={admin.busy === "register"} disabled={name.trim().length < 3} onclick={register}>Register</Button>
			</DialogFooter>
		{:else}
			<DialogHeader title="Start {created.name}" description="Run this on the machine. The token is shown only now." />
			<DialogBody>
				<code class="block select-all whitespace-pre-wrap break-all rounded-[9px] border border-line bg-input p-[12px] font-mono text-[12px] leading-[1.6] text-fg">{created.command}</code>
			</DialogBody>
			<DialogFooter>
				<Button variant="soft" size="sm" onclick={async () => created && (await copyText(created.command)) && toasts.show("Command copied")}>Copy command</Button>
				<Button variant="light" size="sm" onclick={() => (registering = false)}>Done</Button>
			</DialogFooter>
		{/if}
	</Modal>
{/if}
