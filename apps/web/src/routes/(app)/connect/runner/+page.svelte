<script lang="ts">
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { AuthShell, Banner, Button, Checkbox, Skeleton, Tag } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { machineLine, RunnerConnectState } from "#lib/state/runner-connect.svelte.ts";

	const connect = new RunnerConnectState(page.url.searchParams.get("code") ?? "");
	onMount(() => void connect.load());
</script>

<svelte:head><title>Connect a runner · Yard</title></svelte:head>

<AuthShell>
	<div class="flex flex-col gap-[8px]" data-page="runner-connect">
		<h1 class="m-0 text-h2 font-semibold">{connect.adding ? "Add organizations to a runner" : "Connect a runner"}</h1>
		<p class="m-0 text-body text-fg-muted">
			A machine asked to run Yard's agents for <span class="break-all text-fg">{auth.user?.email}</span>. Only confirm if you just started this on it and it shows the same code.
		</p>
	</div>

	{#if !connect.loaded}
		<div class="flex flex-col gap-[9px]" aria-busy="true" aria-label="Loading"><Skeleton width={160} /><Skeleton width={240} /></div>
	{:else if !connect.request}
		<Banner tone="red">{connect.error ?? "No runner is waiting for this code. Start connecting again on the machine."}</Banner>
	{:else}
		{@const request = connect.request}
		<div class="flex flex-col gap-[12px] rounded-panel border border-line bg-surface p-[16px]">
			<div class="flex items-center justify-between gap-[12px]">
				<span class="text-small text-fg-muted">Code</span>
				<span class="font-mono text-h3 text-fg" data-connect-code>{request.code}</span>
			</div>
			<div class="flex items-center justify-between gap-[12px]">
				<span class="text-small text-fg-muted">Machine</span>
				<span class="flex min-w-0 flex-col items-end">
					<span class="truncate font-mono text-small text-fg" data-connect-machine>{request.machine.hostname}</span>
					<span class="text-small text-fg-muted">{machineLine(request.machine)}</span>
				</span>
			</div>
		</div>

		{#if request.status === "pending"}
			<fieldset class="m-0 flex flex-col gap-[8px] border-0 p-0" data-connect-choices>
				<legend class="mb-[6px] p-0 text-body font-semibold">Who may use it</legend>
				{#if !connect.adding}
					<label class="flex items-start gap-[11px] rounded-panel border border-line bg-surface px-[12px] py-[10px]">
						<Checkbox checked={connect.personal} label="Just me" onchange={() => (connect.personal = !connect.personal)} />
						<span class="flex flex-col">
							<span class="text-body font-semibold">Just me</span>
							<span class="text-small text-fg-muted">Your own runner: your workspaces in every organization you are in can run here.</span>
						</span>
					</label>
				{/if}
				{#each request.orgs as o (o.id)}
					<label class="flex items-start gap-[11px] rounded-panel border border-line bg-surface px-[12px] py-[10px] {o.canShare ? '' : 'opacity-60'}" data-connect-org={o.slug}>
						<Checkbox checked={connect.orgIds.includes(o.id)} label="Share with {o.name}" disabled={!o.canShare} onchange={() => connect.toggleOrg(o.id)} />
						<span class="flex min-w-0 flex-col">
							<span class="flex items-center gap-[6px] text-body font-semibold">{o.name} <Tag>{o.role}</Tag></span>
							<span class="text-small text-fg-muted">{o.canShare ? `Everyone in ${o.name} can put workspaces here.` : `Only owners and admins can share a machine with ${o.name}.${connect.adding ? "" : " Your own workspaces there can use it through “Just me”."}`}</span>
						</span>
					</label>
				{/each}
			</fieldset>
			{#if connect.error}<Banner tone="red">{connect.error}</Banner>{/if}
			<div class="flex flex-col gap-[8px]">
				<Button variant="primary" size="lg" full loading={connect.busy === "approve"} disabled={connect.busy !== null || !connect.valid} onclick={() => void connect.answer("approve")}>Connect {request.machine.hostname}</Button>
				<Button variant="ghost" size="lg" full loading={connect.busy === "deny"} disabled={connect.busy !== null} onclick={() => void connect.answer("deny")}>This was not me</Button>
			</div>
		{:else if request.status === "approved"}
			<Banner tone="info">Connected. Go back to the machine: it finishes setting up by itself and shows under Runners.</Banner>
		{:else if request.status === "denied"}
			<Banner tone="info">Refused. The machine is told so; nothing was connected.</Banner>
		{:else}
			<Banner tone="info">This code has expired. Start connecting again on the machine.</Banner>
		{/if}
	{/if}
</AuthShell>
