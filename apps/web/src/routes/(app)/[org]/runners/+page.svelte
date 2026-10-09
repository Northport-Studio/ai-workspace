<script lang="ts">
	import { RUNNER_NAME_PATTERN, runnerName } from "@yard/shared";
	import { Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Icon, Modal, PageHeader, RunnerDeviceChange, RunnerRow, Segmented, SettingRow, SettingsSection, TextField, Toggle } from "@yard/shared/ui";
	import { page } from "$app/state";
	import { copyText } from "#lib/state/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { type CreatedRunner, DEFAULT_AGENT_CONCURRENCY, parseAgentConcurrency, type RotatedRunnerToken, type Runner, runnerSpec, RunnersState, runnerUpdateNotice } from "#lib/state/runners.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { LoadForm, retriedText, RunnerQueueState, type RunnerLoadSettings as LoadSettings } from "#lib/runners/load.svelte.ts";
	import RunnerLoadSettings from "#lib/runners/RunnerLoadSettings.svelte";
	import RunnerQueueList from "#lib/runners/RunnerQueueList.svelte";
	import RunnerHostingSettings from "#lib/runners/RunnerHostingSettings.svelte";
	import { RunnerHostingState } from "#lib/state/runner-hosting.svelte.ts";
	import { type Platform, type RegisterStep, registerSteps, STUCK_COMMANDS, stillNotOnline, waitPhase, waitText } from "#lib/runners/register-steps.ts";

	const org = getOrgState();
	const runners = new RunnersState(() => org.org?.id);

	$effect(() => {
		if (!org.org?.id) return;
		void runners.loadReleases();
		return runners.watch();
	});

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

	/** The runner whose settings dialog is open; read from the live list so its status follows. */
	let settingsId = $state<string | null>(null);
	const settingsRunner = $derived(settingsId ? (runners.runners.find((r) => r.id === settingsId) ?? null) : null);
	/** The runner whose update request is on its way. */
	let updateBusy = $state<string | null>(null);
	let confirmRotate = $state(false);
	let rotating = $state(false);
	/** Set once the token is rotated: the new one is shown this one time. */
	let rotated = $state<RotatedRunnerToken | null>(null);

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
	/** The rotate dialog keeps a single command: the machine is set up already. */
	const commandFor = (result: CreatedRunner) => (platform === "unix" ? result.installCommand : platform === "windows" ? result.installCommandWindows : platform === "compose" ? result.compose.env : result.command);
	const commandHint = $derived(
		platform === "unix"
			? "Paste into a terminal on the machine. It downloads the runner and connects it with the new token."
			: platform === "windows"
				? "Paste into PowerShell on the machine, with Docker Desktop running. Windows support is experimental."
				: platform === "compose"
					? "Set these two variables where the compose file is deployed, and redeploy it."
					: "On a machine that already has the yard CLI.",
	);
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

	async function copyCommand(result: CreatedRunner) {
		if (await copyText(commandFor(result))) toasts.show(platform === "compose" ? "Variables copied" : "Command copied");
		else toasts.show("Copy failed. Select the command and copy it by hand.", "error");
	}

	async function copyStep(code: NonNullable<RegisterStep["code"]>) {
		if (await copyText(code.text)) toasts.show(code.copied);
		else toasts.show("Copy failed. Select it and copy it by hand.", "error");
	}

	async function copyLine(text: string) {
		if (await copyText(text)) toasts.show("Command copied");
		else toasts.show("Copy failed. Select the command and copy it by hand.", "error");
	}

	async function copyCompose(result: CreatedRunner) {
		if (await copyText(result.compose.file)) toasts.show("Compose file copied");
		else toasts.show("Copy failed. Select the file and copy it by hand.", "error");
	}

	/** The load settings being typed, and the queue, of the runner whose Settings are open. */
	let loadForm = $state<LoadForm | null>(null);
	/** Its Hosting settings, followed live while the dialog is open. */
	let hosting = $state<RunnerHostingState | null>(null);
	$effect(() => hosting?.watch());

	/** Where a runner's apps get addresses, for the badge on its row. */
	const hostingBadge = (runner: Runner): string | undefined =>
		runner.hosting.enabled ? (runner.hosting.domainStatus === "verified" && runner.hosting.domain ? runner.hosting.domain : runner.hosting.publicSubdomains ? "yrd.sh" : "") : undefined;

	async function saveHosting(runner: Runner) {
		if (!hosting) return;
		const ok = await hosting.save();
		if (!ok) return;
		void runners.load();
		const h = hosting.hosting;
		toasts.show(!h?.enabled ? `Hosting is off on ${runner.name}` : h.domain && h.domain.status !== "verified" ? `Saved. Create the DNS records for ${h.domain.domain}, then Verify.` : `Hosting saved on ${runner.name}`);
	}

	async function verifyHosting() {
		if (!hosting) return;
		const ok = await hosting.verify();
		const d = hosting.hosting?.domain;
		if (ok && d) toasts.show(d.status === "verified" ? `${d.domain} is verified: apps get addresses under it` : `${d.domain} is not verified yet${d.lastError ? `: ${d.lastError}` : ""}`, d.status === "verified" ? "default" : "error");
	}

	async function copyRecord(text: string) {
		if (await copyText(text)) toasts.show("Copied");
		else toasts.show("Copy failed. Select it and copy it by hand.", "error");
	}
	let loadBusy = $state(false);
	let queue = $state<RunnerQueueState | null>(null);

	async function saveLoad(runner: Runner, value: LoadSettings) {
		loadBusy = true;
		const ok = await runners.setLoad(runner.id, value);
		loadBusy = false;
		if (ok) {
			loadForm?.reset(value);
			toasts.show(`${runner.name}: new agent turns wait above ${value.cpuThreshold}% CPU or ${value.memoryThreshold}% memory`);
		} else toasts.show(runners.error ?? "Could not change the load settings", "error");
	}

	async function retryAll() {
		const result = await queue?.retryAll();
		if (result) toasts.show(retriedText(result));
		else if (queue?.error) toasts.show(queue.error, "error");
	}

	function openSettings(runner: Runner) {
		settingsId = runner.id;
		loadForm = new LoadForm(runner.load);
		const scope = runners.queueScope(runner.id);
		queue = scope ? new RunnerQueueState(scope) : null;
		hosting = scope && scope.kind !== "workspace" ? new RunnerHostingState(() => scope) : null;
		void queue?.load();
		directUrl = runner.direct?.url ?? "";
		limitText = runner.agentConcurrency === null ? "" : String(runner.agentConcurrency);
		rotated = null;
		confirmRotate = false;
	}

	// `?settings=<runner>` (the chat's "Change limit" link) opens that runner's settings, once, for someone who manages it.
	let linked = false;
	$effect(() => {
		const wanted = page.url.searchParams.get("settings");
		if (linked || !wanted || !runners.loaded) return;
		linked = true;
		const runner = runners.runners.find((r) => r.id === wanted);
		if (runner && manages(runner)) openSettings(runner);
	});

	/** "Agents at once" being typed in a runner's Settings; empty is the runner's own setting. */
	let limitText = $state("");
	let limitBusy = $state(false);
	const limitValue = $derived(parseAgentConcurrency(limitText));

	async function saveLimit(runner: Runner) {
		if (limitValue === undefined) return;
		limitBusy = true;
		const ok = await runners.setAgentConcurrency(runner.id, limitValue);
		limitBusy = false;
		if (ok) toasts.show(limitValue === null ? `${runner.name} uses its own limit again` : `${runner.name} now runs up to ${limitValue} agents at once`);
		else toasts.show(runners.error ?? "Could not change the limit", "error");
	}

	async function update(runner: Runner) {
		updateBusy = runner.id;
		const started = await runners.update(runner.id);
		updateBusy = null;
		if (started) toasts.show(`${runner.name} is updating to ${started.to}. It goes offline for a moment.`);
		else toasts.show(runners.error ?? "Could not update the runner", "error");
	}

	$effect(() => {
		if (!runners.stuck) return;
		toasts.show(runners.stuck, "error");
		runners.stuck = null;
	});

	async function rotate() {
		if (!settingsRunner) return;
		rotating = true;
		const result = await runners.rotateToken(settingsRunner.id);
		rotating = false;
		confirmRotate = false;
		if (result) {
			rotated = result;
			// The machine already has the CLI: the enrol command is what reconnects it.
			platform = "installed";
		}
		else toasts.show(runners.error ?? "Could not rotate the token", "error");
	}

	const rotateBody = (runner: Runner) =>
		runner.online
			? `${runner.name} is online. It gets the new token over its connection, saves it and stays connected: there is nothing to do on the machine.\n\nThe old token stops working right away.`
			: `${runner.name} is offline. The old token stops working right away, so the machine cannot connect again until you run the command shown next on it (or set the new RUNNER_TOKEN in its compose file).`;

	/** The runner's own address being typed in its Settings, and whether a change to it is in flight. */
	let directUrl = $state("");
	let directBusy = $state(false);
	const DIRECT_STATUS = { ok: "answers as this runner", unverified: "not checked yet", unreachable: "does not answer as this runner" } as const;

	async function saveDirect(runner: Runner, value: string | null | "verify") {
		directBusy = true;
		const ok = await runners.setDirect(runner.id, value);
		directBusy = false;
		if (!ok) return toasts.show(runners.error ?? "Could not change the runner's address", "error");
		const now = runners.runners.find((r) => r.id === runner.id)?.direct;
		if (value === null) toasts.show(`${runner.name} is reached through the API again`);
		else if (now?.status === "ok") toasts.show(`Terminals and downloads now go straight to ${runner.name}`);
		else toasts.show(`${runner.name}'s address ${now?.error ? `did not answer: ${now.error}` : "did not answer"}`, "error");
	}

	let accessBusy = $state(false);

	async function setOthersCanEdit(runner: Runner, value: boolean) {
		accessBusy = true;
		const ok = await runners.setOthersCanEdit(runner.id, value);
		accessBusy = false;
		if (!ok) return toasts.show(runners.error ?? "Could not change who can edit", "error");
		toasts.show(value ? `Others can now edit workspaces on ${runner.name}` : `Others can only view workspaces on ${runner.name}`);
	}

	/** Which device decision is in flight, as `<runner id>:<action>`. */
	let deviceBusy = $state<string | null>(null);
	let confirmReset = $state(false);

	async function decideDevice(runner: Runner, action: "approve" | "reject" | "reset") {
		deviceBusy = `${runner.id}:${action}`;
		const ok = await runners.decideDevice(runner.id, action);
		deviceBusy = null;
		confirmReset = false;
		if (!ok) return toasts.show(runners.error ?? "Could not change the runner's machine", "error");
		toasts.show(action === "approve" ? `${runner.name} is pinned to its new machine` : action === "reject" ? `Refused the other machine. Rotate ${runner.name}'s token if it may have leaked.` : `${runner.name} will be pinned to the next machine it connects from`);
	}

	const deviceLine = (runner: Runner) =>
		!runner.device
			? "None"
			: runner.device.state === "unpinned"
				? runner.version && runner.online
					? "Not pinned yet. Runners from 0.7 on pin themselves to their machine when they connect; update this one to pin it."
					: "Not pinned: the next machine that connects with its token is pinned."
				: [runner.device.hostname ?? "Unknown machine", runner.device.os].filter(Boolean).join(", ");

	const DEVICE_STATE: Record<string, string> = { pinned: "Pinned", unpinned: "Not pinned", pending: "Another machine waits" };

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
					hosting={hostingBadge(runner)}
					hostingOnly={!runner.hosting.acceptsWorkspaces}
					edge={runner.hosting.edge}
				>
					{#snippet trailing()}
						{#if manages(runner)}
							<!-- The app updates organization runners; a personal runner is updated on its machine with yard update. -->
							{#if runner.kind === "org" && runner.online && !runners.updating[runner.id] && runnerUpdateNotice(runner, latest?.version)}
								<Button variant="primary" size="sm" loading={updateBusy === runner.id} onclick={() => update(runner)}>Update</Button>
							{/if}
							<Button variant="ghost" size="sm" onclick={() => openSettings(runner)}>Settings</Button>
						{/if}
					{/snippet}
				</RunnerRow>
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

{#snippet commandBlock(result: CreatedRunner)}
	<div class="flex flex-col gap-[10px]" data-runner-command>
		<div class="max-w-full overflow-x-auto"><Segmented items={PLATFORMS} value={platform} onchange={(v) => (platform = v as Platform)} label="How to run it" /></div>
		<code class="select-all whitespace-pre-wrap break-all rounded-panel border border-line bg-bg p-[12px] font-mono text-small text-fg">{commandFor(result)}</code>
		<div class="flex items-start gap-[10px]">
			<Button variant="secondary" size="sm" class="flex-none" onclick={() => copyCommand(result)}>{platform === "compose" ? "Copy variables" : "Copy command"}</Button>
			<span class="text-small text-fg-muted">{commandHint}</span>
		</div>
		{#if platform === "compose"}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<code tabindex="0" aria-label="Docker Compose file" class="max-h-[180px] select-all overflow-auto whitespace-pre rounded-panel border border-line bg-bg p-[12px] font-mono text-small text-fg-muted" data-runner-compose>{result.compose.file}</code>
			<div class="flex items-center gap-[10px]">
				<Button variant="secondary" size="sm" class="flex-none" onclick={() => copyCompose(result)}>Copy compose file</Button>
				<a class="truncate font-mono text-small text-accent-text underline-offset-2 hover:underline" href={result.compose.url} target="_blank" rel="noreferrer">{result.compose.url}</a>
			</div>
		{/if}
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

{#if settingsRunner}
	<Modal label="Runner settings" width={600} onclose={() => !rotating && (settingsId = null)}>
		{#if !rotated}
			<DialogHeader title={settingsRunner.name} description={settingsRunner.kind === "personal" ? "Your personal runner. Only you can put workspaces on it." : "An organization runner. Its token connects the machine to Yard."} />
			<DialogBody>
				<div class="flex flex-col gap-[10px]" data-runner-settings>
					<SettingRow label="Status" description={runnerSpec(settingsRunner)} value={settingsRunner.online ? "Online" : "Offline"} />
					{#if settingsRunner.capabilities?.dataDirProblem}
						<div data-runner-settings-problem><Banner tone="red">{settingsRunner.capabilities.dataDirProblem}</Banner></div>
					{/if}
					{#if settingsRunner.kind === "personal"}
						<SettingRow label="Let others edit" description="Off: everyone else can only view the workspaces on this runner, even organization admins. On: they can edit them, but never manage them. Agents and terminals they start run on your machine.">
							<Toggle checked={settingsRunner.othersCanEdit} label="Let others edit workspaces on this runner" disabled={accessBusy} onchange={(v) => settingsRunner && setOthersCanEdit(settingsRunner, v)} />
						</SettingRow>
					{/if}
					<SettingRow label="Agents at once" description="How many agent turns this runner runs at the same time. Further ones wait in a queue (the chat shows their position). Empty: the runner's own setting, {DEFAULT_AGENT_CONCURRENCY} unless the machine sets RUNNER_AGENT_CONCURRENCY. More agents need more memory and CPU.">
						<div class="flex flex-wrap items-center gap-[6px]" data-runner-limit>
							<TextField size="sm" placeholder={String(DEFAULT_AGENT_CONCURRENCY)} value={limitText} oninput={(v) => (limitText = v)} error={limitValue === undefined ? "A number from 1 to 64" : undefined} />
							<Button variant="secondary" size="sm" loading={limitBusy} disabled={limitValue === undefined || limitValue === settingsRunner.agentConcurrency} onclick={() => settingsRunner && saveLimit(settingsRunner)}>Save</Button>
						</div>
					</SettingRow>
					{#if loadForm}
						<SettingRow label="Load" description="Above either threshold, new agent turns wait in this runner's queue (the chat says why and where they are) and start one at a time once the load is down. Turns already running finish." />
						<RunnerLoadSettings form={loadForm} busy={loadBusy} onsave={(value) => settingsRunner && saveLoad(settingsRunner, value)} />
					{/if}
					{#if queue}
						<SettingRow label="Queue" description="What runs and waits on this runner, what waits for an account's AI usage, and what failed. Retried turns go through the queue like any other." />
						<RunnerQueueList queue={queue.queue} loading={queue.loading} error={queue.error} retrying={queue.retrying} onrefresh={() => void queue?.load()} onretryall={() => void retryAll()} />
					{/if}
					<SettingRow label="Machine" description={deviceLine(settingsRunner)} value={settingsRunner.device ? DEVICE_STATE[settingsRunner.device.state] : undefined}>
						{#if settingsRunner.device?.state === "pinned"}
							<Button variant="secondary" size="sm" onclick={() => (confirmReset = true)}>Reset device</Button>
						{/if}
					</SettingRow>
					<SettingRow
						label="Own address"
						description={settingsRunner.direct
							? `${settingsRunner.direct.url} ${DIRECT_STATUS[settingsRunner.direct.status]}${settingsRunner.direct.error ? ` (${settingsRunner.direct.error})` : ""}. Terminals and downloads go straight there from browsers that can reach it.`
							: "Optional. An https address this runner answers on (yard runner direct set on the machine, behind your proxy or with a certificate), so terminals and downloads do not pass through the API."}
					>
						<div class="flex flex-wrap items-center gap-[6px]" data-runner-direct>
							<TextField size="sm" mono placeholder="https://runner-1.example.com" value={directUrl} oninput={(v) => (directUrl = v)} />
							<Button variant="secondary" size="sm" loading={directBusy} disabled={!directUrl.trim() || directUrl.trim() === settingsRunner.direct?.url} onclick={() => settingsRunner && saveDirect(settingsRunner, directUrl.trim())}>Save</Button>
							{#if settingsRunner.direct}
								<Button variant="ghost" size="sm" disabled={directBusy} onclick={() => settingsRunner && saveDirect(settingsRunner, "verify")}>Check</Button>
								<Button variant="ghost" size="sm" disabled={directBusy} onclick={() => settingsRunner && saveDirect(settingsRunner, null)}>Remove</Button>
							{/if}
						</div>
					</SettingRow>
					{#if hosting?.hosting && hosting.form}
						<RunnerHostingSettings
							hosting={hosting.hosting}
							form={hosting.form}
							busy={hosting.busy}
							error={hosting.error}
							oncopy={(text) => void copyRecord(text)}
							onsave={() => settingsRunner && void saveHosting(settingsRunner)}
							onverify={() => void verifyHosting()}
						/>
					{/if}
					<SettingRow label="Token" description="Rotate it when it may have leaked, or when someone who had it leaves. The old token stops working.">
						<Button variant="secondary" size="sm" onclick={() => (confirmRotate = true)}>Rotate token</Button>
					</SettingRow>
					<SettingRow label="Remove runner" description="Disconnects the machine and revokes its token. Files on the machine are not deleted." tone="danger">
						<Button variant="ghost" size="sm" class="text-danger-text" onclick={() => ((removing = settingsRunner), (settingsId = null))}>Remove</Button>
					</SettingRow>
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="primary" size="sm" onclick={() => (settingsId = null)}>Done</Button>
			</DialogFooter>
		{:else if rotated.delivered}
			<DialogHeader title="Token rotated" description="The old token no longer works." />
			<DialogBody>
				<div class="flex flex-col gap-[10px]" data-runner-rotated="delivered">
					<Banner>{settingsRunner.name} saved the new token and stays connected. Nothing to do on the machine.</Banner>
					{#if rotated.fromEnv}
						<p class="text-small text-fg-muted">
							This runner reads its token from RUNNER_TOKEN. It keeps working, also after a restart, but set the new value in its compose file or environment when convenient. It is shown only now.
						</p>
						<code class="select-all whitespace-pre-wrap break-all rounded-panel border border-line bg-bg p-[12px] font-mono text-small text-fg">{rotated.compose.env}</code>
					{/if}
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="primary" size="sm" onclick={() => (settingsId = null)}>Done</Button>
			</DialogFooter>
		{:else}
			<DialogHeader title="Reconnect {settingsRunner.name}" description="The old token no longer works. Run this on the machine to connect it with the new one. The token is shown only now." />
			<DialogBody>
				<div class="flex flex-col gap-[10px]" data-runner-rotated="command">
					{@render commandBlock(rotated)}
				</div>
				<div class="flex items-center gap-[9px] rounded-panel bg-bg px-[12px] py-[10px] text-small" data-runner-wait>
					<span class="flex-none {settingsRunner.online ? 'text-ok-text' : 'text-warn-text'}"><Icon name={settingsRunner.online ? "check-circle" : "clock"} size={16} /></span>
					<span class={settingsRunner.online ? "text-fg" : "text-fg-muted"}>{settingsRunner.online ? "Connected with the new token." : "Waiting for the runner to connect…"}</span>
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="primary" size="sm" onclick={() => (settingsId = null)}>Done</Button>
			</DialogFooter>
		{/if}
	</Modal>
{/if}

{#if confirmReset && settingsRunner}
	<ConfirmDialog
		title={`Reset the machine of "${settingsRunner.name}"?`}
		body="The runner forgets which machine it belongs to. The next machine that connects with its token is pinned without asking, as when it was new. Use it when you move the runner and cannot approve the move from here."
		confirmLabel="Reset device"
		busy={deviceBusy === `${settingsRunner.id}:reset`}
		onconfirm={() => settingsRunner && decideDevice(settingsRunner, "reset")}
		oncancel={() => (confirmReset = false)}
	/>
{/if}

{#if confirmRotate && settingsRunner}
	<ConfirmDialog
		title={`Rotate the token of "${settingsRunner.name}"?`}
		body={rotateBody(settingsRunner)}
		confirmLabel="Rotate token"
		busy={rotating}
		onconfirm={rotate}
		oncancel={() => (confirmRotate = false)}
	/>
{/if}
