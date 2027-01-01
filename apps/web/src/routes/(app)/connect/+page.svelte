<script lang="ts">
	/*
	 * Connect a machine. With a code (`yard connect` or Yard Desktop opened this page): confirm the machine and choose
	 * what it may do. Without one: the "+ Add machine" dialog's body (install Yard, then connect it), so the page and
	 * the dialog say the same.
	 */
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { Alert, AuthShell, Button, Checkbox, Icon, Skeleton, Tag, Toggle } from "@yard/shared/ui";
	import ConnectMachineSteps from "#lib/runners/ConnectMachineSteps.svelte";
	import { ConnectMachineState } from "#lib/runners/connect-machine.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { machineLine, RunnerConnectState } from "#lib/state/runner-connect.svelte.ts";
	import { RunnersState } from "#lib/state/runners.svelte.ts";

	const code = page.url.searchParams.get("code") ?? "";
	const connect = new RunnerConnectState(code, page.url.searchParams.get("workspace"));
	const runners = new RunnersState(() => undefined);
	const machine = new ConnectMachineState(() => runners.releases);
	onMount(() => void (code ? connect.load() : runners.loadReleases()));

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
	<div class="cn-head" data-page="connect">
		<h1 class="p-h2">{connect.request ? `Connect ${connect.request.machine.hostname}?` : "Connect a machine"}</h1>
		{#if code}
			<p class="p-c2">Only confirm if you just started this on the machine and it shows the same code{#if connect.request}: <span class="p-mono cn-code" data-connect-code>{connect.request.code}</span>{/if}.</p>
		{:else}
			<p class="p-c2">Agents work on a computer: this one through Yard Desktop, or a server with one command. Your code and files stay on it.</p>
		{/if}
	</div>

	{#if !code}
		<!-- The same body as the "+ Add machine" dialog. -->
		<section class="p-card" data-connect-add>
			<div class="p-card-body cn-body">
				<ConnectMachineSteps state={machine} />
				<div class="cn-row">
					{#if machine.step === 1}
						<Button variant="secondary" size="sm" onclick={() => (machine.step = 2)}>Next: connect it</Button>
					{:else}
						<Button variant="ghost" size="sm" onclick={() => (machine.step = 1)}>Back</Button>
					{/if}
				</div>
			</div>
		</section>
	{:else if !connect.loaded}
		<div class="cn-body" aria-busy="true" aria-label="Loading"><Skeleton width={160} /><Skeleton width={240} /></div>
	{:else if !connect.request}
		<Alert tone="danger" title="No machine is waiting">{connect.error ?? "No machine is waiting for this code. Run yard connect again on the machine."}</Alert>
	{:else}
		{@const request = connect.request}
		<section class="p-card">
			<div class="cn-line">
				<span class="cn-ic" aria-hidden="true"><Icon name="monitor" size={16} /></span>
				<span class="cn-text">
					<span class="p-mono cn-strong" data-connect-machine>{request.machine.hostname}</span>
					<span class="p-c2">{machineLine(request.machine)}</span>
				</span>
			</div>
			<div class="cn-line cn-divided">
				<span class="cn-ic" aria-hidden="true"><Icon name="globe" size={16} /></span>
				<span class="cn-text">
					<span data-connect-server>{serverLine}</span>
					<span class="p-c2 cn-trunc">Signed in as {auth.user?.name ?? ""} · {auth.user?.email ?? ""}</span>
				</span>
			</div>
		</section>

		{#if request.status === "pending"}
			<div class="cn-body" data-connect-choices>
				<h2 class="p-h4 cn-sub">What this machine may do</h2>
				{#if connect.unified}
					<div class="p-choice" data-connect-terminal>
						<Checkbox checked={true} disabled label="Use Yard from its terminal" />
						<span class="cn-text"><span class="cn-strong">Use Yard from its terminal</span><span class="p-c2">yard commands act as you: list projects, open a shell, push files. Always on.</span></span>
					</div>
					<div class="p-choice" data-connect-runner={connect.runner ? "on" : "off"}>
						<Toggle checked={connect.runner} label="Keep projects and run agents on it" onchange={(v) => (connect.runner = v)} />
						<span class="cn-text"><span class="cn-strong">Keep projects and run agents on it</span><span class="p-c2">Makes it a machine for your projects: their files stay on it and agents work there. It only dials out to Yard; no port is opened.</span></span>
					</div>
				{/if}
				{#if connect.makesRunner}
					<fieldset class={["cn-set", { indent: connect.unified }]}>
						<legend class="p-h4 cn-sub">Who can use it</legend>
						{#if !connect.adding}
							<label class="p-choice">
								<Checkbox checked={connect.personal} label="Only me" onchange={() => connect.togglePersonal()} />
								<span class="cn-text"><span class="cn-strong">Only me</span><span class="p-c2">Your own computer, in every organization you are in.</span></span>
							</label>
						{/if}
						{#each request.orgs as o (o.id)}
							<label class={["p-choice", { "cn-off": !o.canShare }]} data-connect-org={o.slug}>
								<Checkbox checked={connect.orgIds.includes(o.id)} label="Share with {o.name}" disabled={!o.canShare} onchange={() => connect.toggleOrg(o.id)} />
								<span class="cn-text">
									<span class="cn-strong cn-row">{o.name} <Tag>{o.role}</Tag></span>
									<span class="p-c2">{o.canShare ? `Everyone in ${o.name} can use it.` : `Only owners and admins can share a machine with ${o.name}.`}</span>
								</span>
							</label>
						{/each}
						{#if connect.workspaces.length}
							<span class="p-h4 cn-sub">Allow it in</span>
							<span class="p-c2">Agents there may run commands on it: another OS, a real screen, a GPU. Change it later in each workspace's settings.</span>
							{#each connect.workspaces as w (w.id)}
								<label class="p-choice" data-connect-workspace={w.slug}>
									<Checkbox checked={connect.workspaceIds.includes(w.id)} label="Allow in {w.name}" onchange={() => connect.toggleWorkspace(w.id)} />
									<span>{w.name}</span>
								</label>
							{/each}
						{/if}
					</fieldset>
				{/if}
			</div>
			{#if connect.error}<Alert tone="danger" title="Not connected">{connect.error}</Alert>{/if}
			<div class="cn-actions">
				<Button variant="primary" size="lg" full loading={connect.busy === "approve"} disabled={connect.busy !== null || !connect.valid} onclick={() => void connect.answer("approve")}>Connect {request.machine.hostname}</Button>
				<Button variant="ghost" size="lg" full loading={connect.busy === "deny"} disabled={connect.busy !== null} onclick={() => void connect.answer("deny")}>This was not me</Button>
			</div>
		{:else if request.status === "approved"}
			<Alert tone="success" title="Connected">The machine finishes by itself{connect.makesRunner ? " and shows under Settings → Machines" : ""}. You can close this page or go on here.</Alert>
			<div class="cn-actions" data-connect-next>
				{#if auth.orgs.length === 0}
					<Button variant="primary" size="lg" full href="/setup">Set up your organization</Button>
				{:else}
					<Button variant="primary" size="lg" full href="/app">Open Yard</Button>
				{/if}
			</div>
		{:else if request.status === "denied"}
			<Alert tone="info" title="Refused">The machine is told so; nothing was connected.</Alert>
		{:else}
			<Alert tone="warning" title="This code has expired">Run yard connect again on the machine.</Alert>
		{/if}
	{/if}
</AuthShell>

<style>
	.cn-head,
	.cn-body,
	.cn-set,
	.cn-actions {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.cn-head h1,
	.cn-head p,
	.cn-sub {
		margin: 0;
	}
	.cn-code,
	.cn-strong {
		font-weight: 600;
		color: var(--text);
	}
	.cn-set {
		margin: 0;
		padding: 0;
		border: none;
		gap: var(--s2);
	}
	.cn-set.indent {
		padding-left: var(--s6);
	}
	.cn-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
	}
	.cn-line {
		display: flex;
		align-items: center;
		gap: var(--s3);
		padding: var(--s2) var(--s3);
	}
	.cn-divided {
		border-top: 1px solid var(--line);
	}
	.cn-ic {
		display: grid;
		place-items: center;
		flex: none;
		width: 32px;
		height: 32px;
		border: 1px solid var(--line);
		border-radius: var(--r-2);
		color: var(--text-2);
	}
	.cn-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
		font-size: var(--text-sm);
	}
	.cn-trunc {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.cn-off {
		opacity: 0.6;
	}
	/* Phone: 48px controls. */
	@media (max-width: 767px) {
		.cn-actions :global(.p-btn),
		.cn-body :global(.p-btn) {
			min-height: 48px;
		}
		.cn-set.indent {
			padding-left: 0;
		}
	}
</style>
