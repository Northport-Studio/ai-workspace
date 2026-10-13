<script lang="ts">
	import { belowMinimum, RUNNER_NAME_PATTERN, runnerName } from "@yard/shared";
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Icon, Modal, PageHeader, RunnerDeviceChange, RunnerUpdateDialog, RunnerRow, RunnerVaultApproval, Segmented, TextField } from "@yard/shared/ui";
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { copyText } from "#lib/state/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { busyRows, type CreatedRunner, type Runner, runnerSpec, RunnersState, runnerUpdateNotice, type UpdateMode } from "#lib/state/runners.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { VaultState } from "#lib/state/vault.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import { type Platform, type RegisterStep, registerSteps, STUCK_COMMANDS, stillNotOnline, waitPhase, waitText } from "#lib/runners/register-steps.ts";

	const org = getOrgState();
	const runners = new RunnersState(() => org.org?.id);
	/** The org vault: which runners hold it, and (for admins) which wait for approval. */
	const vault = new VaultState(() => org.org?.id);

	$effect(() => {
		if (!org.org?.id) return;
		void runners.loadReleases();
		return runners.watch();
	});

	// Read again whenever a runner comes or goes online: a runner that connects may make the vault or receive its key.
	const onlineKey = $derived(runners.runners.map((r) => `${r.id}:${r.online}`).join(","));
	$effect(() => {
		void onlineKey;
		if (org.org?.id) void vault.load();
	});

	async function approveVault(runner: Runner) {
		if (await vault.approve(runner.id)) toasts.show(`${runner.name} can open this organization's secrets`);
		else toasts.show(vault.error ?? "Could not approve vault access", "error");
	}

	// "seen 2m ago" moves on by itself.
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});

	let registerOpen = $state(false);
	/** What the dialog registers: a runner for the whole organization (admins), or a personal one only the person can use. */
	let registerKind = $state<"org" | "personal">("personal");
	const KIND_ITEMS = [
		{ value: "personal", label: "Personal (only you)" },
		{ value: "org", label: "Organization" },
	];
	const orgRunners = $derived(runners.runners.filter((r) => r.kind !== "personal"));
	const personalRunners = $derived(runners.runners.filter((r) => r.kind === "personal"));
	/** An organization's admins manage its runners; a person manages their own personal ones. */
	const manages = (runner: Runner) => (runner.kind === "org" && org.isAdmin) || (runner.kind === "personal" && runner.mine);
	let name = $state("");
	let registering = $state(false);
	let nameError = $state<string | null>(null);
	/** Set once a runner is registered: the token is shown this one time. */
	let created = $state<CreatedRunner | null>(null);
	let removing = $state<Runner | null>(null);
	let removeBusy = $state(false);
	/** What the name field will register: spaces and other characters become dashes. */
	const slug = $derived(runnerName(name));
	const nameHint = $derived(name.trim() ? (slug ? `It will be registered as ${slug}` : "Use letters or numbers") : "Lowercase letters, numbers and dashes. Spaces become dashes.");

	/** The runner whose update request is on its way. */
	let updateBusy = $state<string | null>(null);
	/** Which update choice of the dialog is in flight ("Update when idle" or "Stop and update"). */
	let updateMode = $state<"idle" | "force" | null>(null);

	const PLATFORMS = [
		{ value: "unix", label: "Terminal" },
		{ value: "windows", label: "PowerShell" },
		{ value: "installed", label: "CLI" },
		{ value: "compose", label: "Docker Compose" },
	];
	/** Guess the person's own machine; they can switch. */
	let platform = $state<Platform>(typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent) ? "windows" : "unix");

	const createdRunner = $derived(created ? runners.runners.find((r) => r.id === created!.runner.id) : undefined);
	const createdPhase = $derived(waitPhase(createdRunner));
	const createdStuck = $derived(stillNotOnline(createdRunner, now));
	const latest = $derived(runners.releases?.latest ?? null);

	function openRegister() {
		registerKind = org.isAdmin ? "org" : "personal";
		name = "";
		nameError = null;
		created = null;
		registerOpen = true;
	}

	async function register() {
		const value = runnerName(name);
		if (!RUNNER_NAME_PATTERN.test(value)) {
			nameError = "Use 3–40 letters, numbers and dashes.";
			return;
		}
		registering = true;
		created = await runners.register(value, registerKind === "personal");
		registering = false;
		if (!created) nameError = runners.error;
	}

	async function copyStep(code: NonNullable<RegisterStep["code"]>) {
		if (await copyText(code.text)) toasts.show(code.copied);
		else toasts.show("Copy failed. Select it and copy it by hand.", "error");
	}

	async function copyLine(text: string) {
		if (await copyText(text)) toasts.show("Command copied");
		else toasts.show("Copy failed. Select the command and copy it by hand.", "error");
	}

	/** Where a runner's apps get addresses, for the badge on its row. */
	const hostingBadge = (runner: Runner): string | undefined =>
		runner.hosting.enabled ? (runner.hosting.domainStatus === "verified" && runner.hosting.domain ? runner.hosting.domain : runner.hosting.publicSubdomains ? "yrd.sh" : "") : undefined;

	async function update(runner: Runner, mode: UpdateMode = "now") {
		updateBusy = runner.id;
		updateMode = mode === "now" ? null : mode;
		const started = mode === "now" ? await runners.requestUpdate(runner.id) : await runners.update(runner.id, mode);
		updateBusy = null;
		updateMode = null;
		// Something runs on it: the confirmation lists it and asks whether to wait or stop it.
		if (started === "confirm") return;
		if (!started) toasts.show(runners.error ?? "Could not update the runner", "error");
		else if ("pending" in started) toasts.show(`${runner.name} updates once nothing runs on it.`);
		else toasts.show(mode === "force" ? `${runner.name} is updating to ${started.to}. The stopped agent turns carry on once it is back.` : `${runner.name} is updating to ${started.to}. It goes offline for a moment.`);
	}

	async function cancelUpdate(runner: Runner) {
		if (await runners.cancelUpdate(runner.id)) toasts.show(`${runner.name} no longer waits to update.`);
		else toasts.show(runners.error ?? "Could not cancel the update", "error");
	}

	$effect(() => {
		if (!runners.stuck) return;
		toasts.show(runners.stuck, "error");
		runners.stuck = null;
	});

	/** Which device decision is in flight, as `<runner id>:<action>`. */
	let deviceBusy = $state<string | null>(null);

	async function decideDevice(runner: Runner, action: "approve" | "reject" | "reset") {
		deviceBusy = `${runner.id}:${action}`;
		const ok = await runners.decideDevice(runner.id, action);
		deviceBusy = null;
		if (!ok) return toasts.show(runners.error ?? "Could not change the runner's machine", "error");
		toasts.show(action === "approve" ? `${runner.name} is pinned to its new machine` : action === "reject" ? `Refused the other machine. Rotate ${runner.name}'s token if it may have leaked.` : `${runner.name} will be pinned to the next machine it connects from`);
	}

	// `?settings=<runner>` (older links to this page) is the runner settings dialog now: `?runner=<runner>`.
	$effect(() => {
		const wanted = page.url.searchParams.get("settings");
		if (!wanted) return;
		const url = new URL(page.url.href);
		url.searchParams.delete("settings");
		void goto(runnerSettingsUrl(url, wanted), { replace: true });
	});

	// `?register=1` ("Connect a runner" in the Runners menu and a workspace's footer) opens the register dialog; the address is then clean again.
	$effect(() => {
		if (!page.url.searchParams.has("register") || !org.org?.id) return;
		const url = new URL(page.url.href);
		url.searchParams.delete("register");
		untrack(openRegister);
		void goto(`${url.pathname}${url.search}${url.hash}`, { replace: true, reset: false });
	});

	async function confirmRemove() {
		if (!removing) return;
		removeBusy = true;
		const ok = await runners.remove(removing.id);
		removeBusy = false;
		if (ok) {
			toasts.show(`Removed ${removing.name}`);
			removing = null;
		} else {
			toasts.show(runners.error ?? "Could not remove the runner", "error");
		}
	}
</script>

<svelte:head><title>Runners · {org.org?.name ?? "Yard"}</title></svelte:head>

<div class="flex flex-col gap-6" data-page="runners">
	<PageHeader
		title="Runners"
		description="Machines that host workspace files, containers, worktrees and terminals, and, with Hosting on, your workspaces' apps. While a runner is offline, its workspaces are read-only."
	>
		{#snippet action()}
			<Button variant="primary" onclick={openRegister}><Icon name="plus" size={16} />Register runner</Button>
		{/snippet}
	</PageHeader>

	{#if runners.loaded && runners.runners.length === 0}
		<EmptyState size="page">
			No runners yet. {org.isAdmin ? "Register one on a server or on your own PC to host this organization's workspaces." : "Register a personal runner on your own PC: only you can use it, in every organization you are in. For one the whole organization can use, ask an admin."}
		</EmptyState>
	{:else}
		{#if orgRunners.length}{@render runnerList(orgRunners, "data-runner-list")}{/if}
		{#if personalRunners.length}
			<div class="mt-[8px] flex flex-col gap-[10px]" data-personal-runners>
				<div class="flex flex-col gap-[2px]">
					<h2 class="m-0 text-h3 font-semibold text-fg">Your personal runners</h2>
					<p class="m-0 text-body text-fg-muted">Only you can put workspaces on these, in any organization you are in. Others can view what they host, and edit it only if you allow it in the runner's settings.</p>
				</div>
				{@render runnerList(personalRunners, "data-personal-list")}
			</div>
		{/if}
	{/if}

	{#if runners.runners.length}
		<p class="m-0 mt-[4px] text-small text-fg-muted" data-runner-update-hint>
			Update an online runner with its <strong class="font-medium text-fg-muted">Update</strong> button, or run <span class="font-mono text-small text-fg-muted">yard update</span> on its machine.
		</p>
	{/if}
</div>

{#snippet runnerList(list: Runner[], attr: string)}
	<div class="flex flex-col gap-[10px]" {...{ [attr]: "" }}>
			{#each list as runner (runner.id)}
				<RunnerRow
					name={runner.name}
					kind={runner.kind}
					owner={runner.kind === "personal" ? (runner.owner?.name ?? undefined) : undefined}
					spec={runnerSpec(runner)}
					workspaces={runner.workspaceCount}
					online={runner.online}
					lastSeen={runner.online ? undefined : relativeTime(runner.lastSeenAt, now) || undefined}
					notice={manages(runner) ? (runnerUpdateNotice(runner, latest?.version, runners.updating[runner.id]?.to) ?? undefined) : undefined}
					problem={runner.capabilities?.dataDirProblem ?? undefined}
					warning={runner.online && runner.capabilities ? (belowMinimum(runner.capabilities) ?? undefined) : undefined}
					hosting={hostingBadge(runner)}
					hostingOnly={!runner.hosting.acceptsWorkspaces}
					edge={runner.hosting.edge}
					vault={vault.statusOf(runner.id) ?? undefined}
				>
					{#snippet trailing()}
						{#if manages(runner)}
							{#if runner.updatePending}
								<Button variant="ghost" size="sm" onclick={() => cancelUpdate(runner)}>Cancel update</Button>
							{:else if runner.online && !runners.updating[runner.id] && runnerUpdateNotice(runner, latest?.version)}
								<Button variant="primary" size="sm" loading={updateBusy === runner.id && !updateMode} onclick={() => update(runner)}>Update</Button>
							{/if}
							<Button variant="ghost" size="sm" href={runnerSettingsUrl(page.url.href, runner.id)}>Settings</Button>
						{/if}
					{/snippet}
				</RunnerRow>
				{#if org.isAdmin && vault.candidate(runner.id)}
					{@const candidate = vault.candidate(runner.id)!}
					<RunnerVaultApproval runner={runner.name} hostname={candidate.hostname} fingerprint={candidate.fingerprint} online={candidate.online} busy={vault.busy === runner.id} onapprove={() => approveVault(runner)} />
				{/if}
				{#if manages(runner) && runner.device?.change}
					{@const change = runner.device.change}
					<RunnerDeviceChange
						runner={runner.name}
						pinned={runner.device.hostname ? { hostname: runner.device.hostname, os: runner.device.os ?? "" } : null}
						incoming={{ hostname: change.hostname, os: change.os, ip: change.ip, since: relativeTime(change.firstSeenAt, now) }}
						waiting={change.waiting}
						busy={deviceBusy?.startsWith(`${runner.id}:`) ? (deviceBusy.endsWith(":approve") ? "approve" : "reject") : null}
						onapprove={() => decideDevice(runner, "approve")}
						onreject={() => decideDevice(runner, "reject")}
					/>
				{/if}
			{/each}
		</div>
{/snippet}

{#snippet registerBlock(result: CreatedRunner)}
	<div class="flex min-w-0 flex-col gap-[12px]" data-runner-command>
		<div class="max-w-full overflow-x-auto"><Segmented items={PLATFORMS} value={platform} onchange={(v) => (platform = v as Platform)} label="How to run it" /></div>
		<ol class="m-0 flex list-none flex-col gap-[14px] p-0">
			{#each registerSteps(platform, result) as step, i (step.id)}
				<li class="flex min-w-0 gap-[10px]" data-runner-step={step.id}>
					<span class="flex h-[20px] w-[20px] flex-none items-center justify-center rounded-full border border-line text-small font-medium text-fg-muted">{i + 1}</span>
					<div class="flex min-w-0 flex-1 flex-col gap-[7px]">
						<span class="text-body font-medium text-fg">{step.title}</span>
						{#if step.id === "wait"}
							<div class="flex items-start gap-[9px] rounded-panel bg-bg px-[12px] py-[10px] text-small" data-runner-wait={createdPhase}>
								<span class="mt-[2px] flex-none {createdPhase === 'problem' ? 'text-danger-text' : createdPhase === 'online' ? 'text-ok-text' : createdPhase === 'checked' ? 'text-warn-text' : 'text-fg-muted'}"><Icon name={createdPhase === "problem" ? "x-circle" : createdPhase === "online" ? "check-circle" : createdPhase === "checked" ? "alert" : "clock"} size={16} /></span>
								<span class="{createdPhase === 'problem' ? 'text-danger-text' : createdPhase === 'online' ? 'text-fg' : 'text-fg-muted'}">{waitText(createdPhase, createdRunner)}</span>
							</div>
							{#if createdStuck}
								<div class="flex flex-col gap-[7px] text-small text-fg-muted" data-runner-stuck>
									<span>Still not online? On the machine run <code class="font-mono text-fg-muted">yard runner up</code> to carry on, or <code class="font-mono text-fg-muted">yard runner service logs</code> to see why.</span>
									<div class="flex flex-wrap gap-[8px]">
										{#each STUCK_COMMANDS as line (line)}
											<Button variant="secondary" size="sm" onclick={() => copyLine(line)}>Copy {line}</Button>
										{/each}
									</div>
								</div>
							{/if}
						{:else}
							{#if step.body}<span class="text-small text-fg-muted">{step.body}</span>{/if}
							{#if step.items}
								<ul class="m-0 flex list-disc flex-col gap-[4px] pl-[18px] text-small text-fg-muted">
									{#each step.items as item (item)}<li>{item}</li>{/each}
								</ul>
							{/if}
							{#if step.code}
								{#if step.code.kind === "file"}
									<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
									<code tabindex="0" aria-label="Docker Compose file" class="max-h-[180px] select-all overflow-auto whitespace-pre rounded-panel border border-line bg-bg p-[12px] font-mono text-small text-fg-muted" data-runner-compose>{step.code.text}</code>
								{:else}
									<code class="select-all whitespace-pre-wrap break-all rounded-panel border border-line bg-bg p-[12px] font-mono text-small text-fg">{step.code.text}</code>
								{/if}
							{/if}
							{#if step.code || step.link}
								<div class="flex min-w-0 flex-wrap items-center gap-[10px]">
									{#if step.code}<Button variant="secondary" size="sm" class="flex-none" onclick={() => copyStep(step.code!)}>{step.code.copyLabel}</Button>{/if}
									{#if step.link}<a class="min-w-0 truncate font-mono text-small text-accent-text underline-offset-2 hover:underline" href={step.link.href} target="_blank" rel="noreferrer">{step.link.label}</a>{/if}
								</div>
							{/if}
							{#if step.note}<span class="text-small text-fg-muted">{step.note}</span>{/if}
						{/if}
					</div>
				</li>
			{/each}
		</ol>
	</div>
{/snippet}

{#if registerOpen}
	<Modal label="Register runner" width={600} onclose={() => (registerOpen = false)}>
		{#if !created}
			<DialogHeader title="Register runner" description="A runner is a machine with Docker that hosts workspaces: a server, a cloud VM or your own PC (macOS, Linux or Windows). It connects out to Yard; no inbound port is needed." />
			<DialogBody>
				{#if org.isAdmin}
					<Segmented items={KIND_ITEMS} value={registerKind} onchange={(v) => (registerKind = v as "org" | "personal")} label="Who can use it" />
				{/if}
				<p class="m-0 text-small text-fg-muted" data-register-kind={registerKind}>
					{registerKind === "personal"
						? "Only you can put workspaces on it, in any organization you are in. Teammates can still open those workspaces while it is online, but only to view them unless you allow editing in its settings."
						: "Anyone in this organization can put workspaces on it."}
				</p>
				<TextField label="Name" mono placeholder="northport-gpu-01" value={name} hint={nameHint} error={nameError} autofocus oninput={(v) => ((name = v), (nameError = null))} onenter={register} />
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={() => (registerOpen = false)}>Cancel</Button>
				<Button variant="primary" size="sm" loading={registering} onclick={register}>Create runner</Button>
			</DialogFooter>
		{:else}
			<DialogHeader title="Start {created.runner.name}" description="Follow these steps on the machine. The token is in the commands below and is shown only now." />
			<DialogBody>
				{@render registerBlock(created)}
			</DialogBody>
			<DialogFooter>
				<Button variant="primary" size="sm" onclick={() => (registerOpen = false)}>Done</Button>
			</DialogFooter>
		{/if}
	</Modal>
{/if}

{#if runners.confirmUpdate}
	{@const pending = runners.confirmUpdate}
	{@const target = runners.runners.find((r) => r.id === pending.id)}
	<RunnerUpdateDialog
		runner={target?.name ?? "the runner"}
		version={pending.busy.version ?? target?.version}
		rows={busyRows(pending.busy, Date.now(), page.params.org)}
		hidden={pending.busy.hidden}
		listed={pending.busy.listed}
		whenIdle={pending.busy.whenIdle}
		turns={pending.busy.work.some((item) => item.kind === "turn")}
		busy={updateBusy === pending.id ? updateMode : null}
		onidle={() => target && void update(target, "idle")}
		onforce={() => target && void update(target, "force")}
		oncancel={() => (runners.confirmUpdate = null)}
	/>
{/if}

{#if removing}
	<ConfirmDialog
		title={`Remove runner "${removing.name}"?`}
		body="The runner is disconnected and its token stops working. Files already on that machine are not deleted."
		confirmLabel="Remove runner"
		tone="danger"
		busy={removeBusy}
		onconfirm={confirmRemove}
		oncancel={() => (removing = null)}
	/>
{/if}
