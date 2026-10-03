<script lang="ts">
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Modal, PageHeader, RunnerRow, Segmented, TextField } from "@yard/shared/ui";
	import { copyText } from "#lib/state/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { type CreatedRunner, fileSize, releaseLabel, type Runner, runnerSpec, RunnersState, runnerUpdateNotice } from "#lib/state/runners.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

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
	let name = $state("");
	let registering = $state(false);
	let nameError = $state<string | null>(null);
	/** Set once a runner is registered: the token is shown this one time. */
	let created = $state<CreatedRunner | null>(null);
	let removing = $state<Runner | null>(null);
	let removeBusy = $state(false);

	type Platform = "unix" | "windows" | "compose" | "installed";
	const PLATFORMS = [
		{ value: "unix", label: "macOS / Linux" },
		{ value: "windows", label: "Windows" },
		{ value: "compose", label: "Compose" },
		{ value: "installed", label: "Installed" },
	];
	/** Guess the person's own machine; they can switch. */
	let platform = $state<Platform>(typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent) ? "windows" : "unix");

	const createdOnline = $derived(created ? (runners.runners.find((r) => r.id === created!.runner.id)?.online ?? false) : false);
	const command = $derived(
		created ? (platform === "unix" ? created.installCommand : platform === "windows" ? created.installCommandWindows : platform === "compose" ? created.compose.env : created.command) : "",
	);
	const commandHint = $derived(
		platform === "unix"
			? "Paste into a terminal on the machine. It downloads the runner and asks how to run workspaces: in Docker containers (recommended, one per workspace) or directly on the machine (not containerized). Then it connects and keeps running as a service."
			: platform === "windows"
				? "Paste into PowerShell on the machine, with Docker Desktop running. Windows support is experimental."
				: platform === "compose"
					? "For Coolify, Portainer or plain docker compose on a Linux host: deploy the compose file below and set these two variables. Workspaces still get one container each."
					: "On a machine that already has the yard CLI. Add --service to keep it running in the background.",
	);
	const latest = $derived(runners.releases?.latest ?? null);

	function openRegister() {
		name = "";
		nameError = null;
		created = null;
		registerOpen = true;
	}

	async function register() {
		const value = name.trim().toLowerCase();
		if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(value)) {
			nameError = "Use 3–40 lowercase letters, numbers and dashes.";
			return;
		}
		registering = true;
		created = await runners.register(value);
		registering = false;
		if (!created) nameError = runners.error;
	}

	async function copyCommand() {
		if (created && (await copyText(command))) toasts.show(platform === "compose" ? "Variables copied" : "Command copied");
		else toasts.show("Copy failed. Select the command and copy it by hand.", "error");
	}

	async function copyCompose() {
		if (created && (await copyText(created.compose.file))) toasts.show("Compose file copied");
		else toasts.show("Copy failed. Select the file and copy it by hand.", "error");
	}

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

<div class="contents" data-page="runners">
	<PageHeader
		title="Runners"
		description="Runners host workspace files, containers, worktrees and terminals. The API only brokers: auth, database, signed upload URLs. If a runner goes offline, its workspaces become read-only from persistent storage."
	>
		{#snippet action()}
			{#if org.isAdmin}
				<Button variant="outline" class="font-semibold" onclick={openRegister}>+ Register runner</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#if runners.loaded && runners.runners.length === 0}
		<EmptyState class="rounded-[14px]! p-[18px]! text-[13px]!">
			No runners yet. {org.isAdmin ? "Register one on a server or on your own PC to host this organization's workspaces." : "Ask an admin to register one."}
		</EmptyState>
	{:else}
		<div class="flex flex-col gap-[10px]" data-runner-list>
			{#each runners.runners as runner (runner.id)}
				<RunnerRow
					name={runner.name}
					kind={runner.kind}
					spec={runnerSpec(runner)}
					workspaces={runner.workspaceCount}
					online={runner.online}
					lastSeen={runner.online ? undefined : relativeTime(runner.lastSeenAt, now) || undefined}
					notice={org.isAdmin && runner.kind === "org" ? (runnerUpdateNotice(runner, latest?.version) ?? undefined) : undefined}
				>
					{#snippet trailing()}
						{#if org.isAdmin && runner.kind === "org"}
							<Button variant="ghost" size="xs" onclick={() => (removing = runner)}>Remove</Button>
						{/if}
					{/snippet}
				</RunnerRow>
			{/each}
		</div>
	{/if}

	{#if org.isAdmin && latest}
		<section class="mt-[28px] flex flex-col gap-[10px]" data-runner-downloads>
			<div class="flex flex-col gap-[3px]">
				<h2 class="text-[14px] font-semibold text-fg">Runner {latest.version}</h2>
				<p class="text-[12.5px] text-fg-4">
					One executable per platform with everything inside; it needs only Docker on the machine. <strong class="font-medium text-fg-3">Register runner</strong> gives you a one-line installer. These are the same files, for installing by hand.
				</p>
			</div>
			<div class="flex flex-wrap gap-[8px]">
				{#each latest.files as file (file.name)}
					<a
						class="flex items-center gap-[8px] rounded-[9px] border border-line bg-surface-2 px-[12px] py-[8px] text-[12.5px] text-fg transition-colors hover:bg-hover"
						href={file.url}
						download={file.name}
					>
						<span class="font-medium">{releaseLabel(file)}</span>
						<span class="font-mono text-[11px] text-fg-4">{fileSize(file.size)}</span>
					</a>
				{/each}
			</div>
			<p class="font-mono text-[11.5px] text-fg-4">
				Unpack, then: ./yard runner up --api &lt;api&gt; --token &lt;token&gt; --service
			</p>
			<p class="text-[12.5px] text-fg-4">
				An installed runner updates itself with <span class="font-mono text-[11.5px] text-fg-3">yard update</span>.
				{#if runners.releases?.composeFile}
					To host one as a container (Coolify, docker compose), use
					<a class="text-accent-text underline-offset-2 hover:underline" href={runners.releases.composeFile} target="_blank" rel="noreferrer">runner-compose.yml</a>.
				{/if}
			</p>
		</section>
	{/if}
</div>

{#if registerOpen}
	<Modal label="Register runner" width={600} onclose={() => (registerOpen = false)}>
		{#if !created}
			<DialogHeader title="Register runner" description="A runner is a machine with Docker that hosts workspaces: a server, a cloud VM or your own PC (macOS, Linux or Windows). It connects out to Yard; no inbound port is needed." />
			<DialogBody>
				<TextField label="Name" mono placeholder="northport-gpu-01" value={name} error={nameError} autofocus oninput={(v) => ((name = v), (nameError = null))} onenter={register} />
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={() => (registerOpen = false)}>Cancel</Button>
				<Button size="sm" loading={registering} onclick={register}>Create runner</Button>
			</DialogFooter>
		{:else}
			<DialogHeader title="Start {created.runner.name}" description="Run this on the machine. The token is shown only now." />
			<DialogBody>
				<div class="flex flex-col gap-[10px]" data-runner-command>
					<div class="max-w-full overflow-x-auto"><Segmented items={PLATFORMS} value={platform} onchange={(v) => (platform = v as Platform)} label="How to run it" /></div>
					<code class="select-all whitespace-pre-wrap break-all rounded-[9px] border border-line bg-input p-[12px] font-mono text-[12px] leading-[1.6] text-fg">{command}</code>
					<div class="flex items-start gap-[10px]">
						<Button variant="soft" size="sm" class="flex-none" onclick={copyCommand}>{platform === "compose" ? "Copy variables" : "Copy command"}</Button>
						<span class="text-[12px] leading-[1.5] text-fg-4">{commandHint}</span>
					</div>
					{#if platform === "compose"}
						<code class="max-h-[180px] select-all overflow-auto whitespace-pre rounded-[9px] border border-line bg-input p-[12px] font-mono text-[11.5px] leading-[1.55] text-fg-3" data-runner-compose>{created.compose.file}</code>
						<div class="flex items-center gap-[10px]">
							<Button variant="soft" size="sm" class="flex-none" onclick={copyCompose}>Copy compose file</Button>
							<a class="truncate font-mono text-[11.5px] text-accent-text underline-offset-2 hover:underline" href={created.compose.url} target="_blank" rel="noreferrer">{created.compose.url}</a>
						</div>
					{/if}
				</div>
				<div class="flex items-center gap-[9px] rounded-[9px] bg-input px-[12px] py-[10px] text-[12.5px]" data-runner-wait>
					<span class="h-[8px] w-[8px] flex-none rounded-full {createdOnline ? 'bg-green' : 'bg-amber'}"></span>
					<span class={createdOnline ? "text-fg" : "text-fg-3"}>{createdOnline ? "Connected. This runner can host workspaces now." : "Waiting for the runner to connect…"}</span>
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="light" size="sm" onclick={() => (registerOpen = false)}>Done</Button>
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
