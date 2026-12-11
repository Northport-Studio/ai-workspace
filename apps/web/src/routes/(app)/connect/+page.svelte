<script lang="ts">
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { AuthShell, Banner, Button, Checkbox, Icon, Skeleton, Tag, Toggle } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { machineLine, RunnerConnectState } from "#lib/state/runner-connect.svelte.ts";

	const connect = new RunnerConnectState(page.url.searchParams.get("code") ?? "", page.url.searchParams.get("workspace"));
	onMount(() => void connect.load());
	/** Opened from Get started in Yard for desktop's window: the machine is this one, and the way back is Get started. */
	const fromDesktop = page.url.searchParams.get("from") === "desktop";

	/** "useyard.app · official", or the address of a self-hosted Yard. */
	const serverLine = $derived.by(() => {
		const server = connect.request?.server ?? "";
		let host = server;
		try {
			host = new URL(server).host;
		} catch {
			// Shown as it is.
		}
		return /(^|\.)useyard\.app$/.test(host) ? `${host.replace(/^api\./, "")} · official Yard` : `${host} · your own Yard server`;
	});
</script>

<svelte:head><title>Connect a machine · Yard</title></svelte:head>

<AuthShell>
	<div class="flex flex-col gap-2" data-page="connect">
		<h1 class="m-0 text-h2 font-semibold">{connect.request ? `Connect ${connect.request.machine.hostname}?` : "Connect a machine"}</h1>
		<p class="m-0 text-body text-fg-muted">
			Only confirm if you just started this on the machine and it shows the same code{#if connect.request}: <span class="font-mono font-semibold text-fg" data-connect-code>{connect.request.code}</span>{/if}.
		</p>
	</div>

	{#if !connect.loaded}
		<div class="flex flex-col gap-2" aria-busy="true" aria-label="Loading"><Skeleton width={160} /><Skeleton width={240} /></div>
	{:else if !connect.request}
		<Banner tone="red">{connect.error ?? "No machine is waiting for this code. Run yard connect again on the machine."}</Banner>
	{:else}
		{@const request = connect.request}
		<div class="flex flex-col rounded-panel border border-line bg-surface">
			<div class="flex items-center gap-3 px-3 py-2.5">
				<span class="grid size-8 flex-none place-items-center rounded-control border border-line bg-bg-subtle text-fg-muted" aria-hidden="true"><Icon name="monitor" size={16} /></span>
				<span class="flex min-w-0 flex-col">
					<span class="truncate font-mono text-small font-semibold text-fg" data-connect-machine>{request.machine.hostname}</span>
					<span class="text-small text-fg-muted">{machineLine(request.machine)}</span>
				</span>
			</div>
			<div class="flex items-center gap-3 border-t border-line px-3 py-2.5">
				<span class="grid size-8 flex-none place-items-center rounded-control border border-line bg-bg-subtle text-fg-muted" aria-hidden="true"><Icon name="globe" size={16} /></span>
				<span class="flex min-w-0 flex-col">
					<span class="text-small text-fg" data-connect-server>{serverLine}</span>
					<span class="truncate text-small text-fg-muted">Signed in as {auth.user?.name ?? ""} · {auth.user?.email ?? ""}</span>
				</span>
			</div>
		</div>

		{#if request.status === "pending"}
			<div class="flex flex-col gap-3" data-connect-choices>
				<h2 class="m-0 text-small font-semibold text-fg-muted">What this machine may do</h2>
				{#if connect.unified}
					<div class="flex items-start gap-3" data-connect-terminal>
						<Checkbox checked={true} disabled label="Use Yard from its terminal" />
						<span class="flex flex-col">
							<span class="text-small font-semibold">Use Yard from its terminal</span>
							<span class="text-small text-fg-muted">yard commands act as you: list workspaces, open a shell, push files. Always on.</span>
						</span>
					</div>
					<div class="flex items-start gap-3" data-connect-runner={connect.runner ? "on" : "off"}>
						<Toggle checked={connect.runner} label="Run workspaces and agents' commands on it" onchange={(v) => (connect.runner = v)} />
						<span class="flex flex-col">
							<span class="text-small font-semibold">Run workspaces and agents' commands on it</span>
							<span class="text-small text-fg-muted">Makes it a computer for your workspaces. It only dials out to Yard; no port is opened.</span>
						</span>
					</div>
				{/if}
				{#if connect.makesRunner}
					<fieldset class="m-0 flex flex-col gap-2 border-0 p-0 {connect.unified ? 'pl-12' : ''}">
						<legend class="mb-1 p-0 text-small font-semibold text-fg-muted">Who can use it</legend>
						{#if !connect.adding}
							<label class="flex items-start gap-3">
								<Checkbox checked={connect.personal} label="Only me" onchange={() => connect.togglePersonal()} />
								<span class="flex flex-col"><span class="text-small font-semibold">Only me</span><span class="text-small text-fg-muted">Your own computer, in every organization you are in.</span></span>
							</label>
						{/if}
						{#each request.orgs as o (o.id)}
							<label class="flex items-start gap-3 {o.canShare ? '' : 'opacity-60'}" data-connect-org={o.slug}>
								<Checkbox checked={connect.orgIds.includes(o.id)} label="Share with {o.name}" disabled={!o.canShare} onchange={() => connect.toggleOrg(o.id)} />
								<span class="flex min-w-0 flex-col">
									<span class="flex items-center gap-1.5 text-small font-semibold">{o.name} <Tag>{o.role}</Tag></span>
									<span class="text-small text-fg-muted">{o.canShare ? `Everyone in ${o.name} can use it.` : `Only owners and admins can share a machine with ${o.name}.`}</span>
								</span>
							</label>
						{/each}
						{#if connect.workspaces.length}
							<span class="mt-2 text-small font-semibold text-fg-muted">Allow it in</span>
							<span class="-mt-1 text-small text-fg-muted">Agents there may run commands on it: another OS, a real screen, a GPU. Change it later in each workspace's settings.</span>
							{#each connect.workspaces as w (w.id)}
								<label class="flex items-center gap-3" data-connect-workspace={w.slug}>
									<Checkbox checked={connect.workspaceIds.includes(w.id)} label="Allow in {w.name}" onchange={() => connect.toggleWorkspace(w.id)} />
									<span class="text-small">{w.name}</span>
								</label>
							{/each}
						{/if}
					</fieldset>
				{/if}
			</div>
			{#if connect.error}<Banner tone="red">{connect.error}</Banner>{/if}
			<div class="flex flex-col gap-2">
				<Button variant="primary" size="lg" full loading={connect.busy === "approve"} disabled={connect.busy !== null || !connect.valid} onclick={() => void connect.answer("approve")}>Connect {request.machine.hostname}</Button>
				<Button variant="ghost" size="lg" full loading={connect.busy === "deny"} disabled={connect.busy !== null} onclick={() => void connect.answer("deny")}>This was not me</Button>
			</div>
		{:else if request.status === "approved" && fromDesktop}
			<Banner tone="info">Approved. Say yes in this window to connect it: Yard asks you on This computer.</Banner>
			<Button variant="primary" size="lg" full href="/setup">Back to Get started</Button>
		{:else if request.status === "approved"}
			<Banner tone="info">Connected. Go back to the machine: it finishes by itself{connect.makesRunner ? " and shows under Computers" : ""}.</Banner>
		{:else if request.status === "denied"}
			<Banner tone="info">Refused. The machine is told so; nothing was connected.</Banner>
		{:else}
			<Banner tone="info">This code has expired. Run yard connect again on the machine.</Banner>
		{/if}
	{/if}
</AuthShell>
