<script lang="ts">
	import { belowMinimum, RUNNER_NAME_PATTERN, runnerName } from "@yard/shared";
	import { Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Icon, IconButton, Modal, PageHeader, RunnerDeviceChange, RunnerRow, RunnerVaultApproval, Segmented, TextField } from "@yard/shared/ui";
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { type CreatedRunner, type Runner, runnerComposeNotice, runnerSpec, RunnersState, runnerUpdateNotice } from "#lib/state/runners.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { VaultState } from "#lib/state/vault.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { APPROVE_PARAM, runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
	import { cancelRunnerUpdate, restartRunner, updateRunner } from "#lib/runners/update.ts";
	import RunnerUpdateConfirm from "#lib/runners/RunnerUpdateConfirm.svelte";
	import { desktopDownloads, loadMachineMode, type MachineMode, type Platform, setupAgain } from "#lib/runners/register-steps.ts";
	import DesktopOption from "#lib/runners/DesktopOption.svelte";
	import { controlLabel, PAUSED_NOTICE } from "#lib/format/runners.ts";
	import RunnerSetupSteps from "#lib/runners/RunnerSetupSteps.svelte";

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

	/** The approval card a link pointed at (`?approve=<runner>`): outlined and focused until it is approved. */
	let highlighted = $state<string | null>(null);
	/** Why that link has nothing to approve here: not an admin, or a runner that waits for no approval. */
	let approveNotice = $state<string | null>(null);
	// `?approve=<runner>` (the chat's "Approve vault access" after a turn failed with vault_missing): once the runners and
	// the vault are read, scroll to that runner's approval card, or say why there is none; the address is then clean again.
	$effect(() => {
		const wanted = page.url.searchParams.get(APPROVE_PARAM);
		if (!wanted || !org.org?.id || !runners.loaded || (org.isAdmin && !vault.data && !vault.error)) return;
		untrack(() => {
			const runner = runners.runners.find((r) => r.id === wanted);
			const status = vault.statusOf(wanted);
			highlighted = null;
			approveNotice = null;
			if (!org.isAdmin) approveNotice = "Only an org admin can approve vault access. Send this page's link to one of your organization's admins.";
			else if (vault.candidate(wanted)) highlighted = wanted;
			else if (status === "holder" || status === "unloaded" || status === "waiting") toasts.show(`${runner?.name ?? "That runner"} already has vault access. Retry the message in the chat.`);
			else approveNotice = runner ? `${runner.name} is not waiting for vault access approval.` : "That runner is not one of this organization's runners.";
		});
		const url = new URL(page.url.href);
		url.searchParams.delete(APPROVE_PARAM);
		void goto(`${url.pathname}${url.search}${url.hash}`, { replace: true, reset: false });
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

	/** Guess the person's own machine; they can switch. */
	let platform = $state<Platform>(typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent) ? "windows" : "unix");
	let machine = $state<MachineMode>(loadMachineMode());

	const createdRunner = $derived(created ? runners.runners.find((r) => r.id === created!.runner.id) : undefined);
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

	/** A runner deployed from an older compose file than the one served: redeployed by hand, so the row says so and links the file. */
	function composeNotice(runner: Runner): { text: string; href?: string } | undefined {
		const text = manages(runner) ? runnerComposeNotice(runner, runners.releases?.composeVersion) : null;
		return text ? { text, href: runners.releases?.composeFile || undefined } : undefined;
	}

	/** Where a runner's apps get addresses, for the badge on its row. */
	const hostingBadge = (runner: Runner): string | undefined =>
		runner.hosting.enabled ? (runner.hosting.domainStatus === "verified" && runner.hosting.domain ? runner.hosting.domain : runner.hosting.publicSubdomains ? "yrd.sh" : "") : undefined;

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
		{#if approveNotice}
			<div data-vault-approve-notice><Banner tone="info">
				{approveNotice}
				{#snippet action()}<IconButton label="Dismiss" size={24} onclick={() => (approveNotice = null)}><Icon name="close" size={16} /></IconButton>{/snippet}
			</Banner></div>
		{/if}
		{#if org.isAdmin && vault.stuck}
			<div data-vault-stuck><Banner tone="amber">
				No online runner can share this organization's vault key, so runners approved for it cannot get it. Bring a runner that holds the vault back online, or reset the vault.
				{#snippet action()}<Button variant="secondary" size="sm" href={orgSettingsUrl(page.url.href, "vault")}>Vault settings</Button>{/snippet}
			</Banner></div>
		{/if}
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
				{@const again = manages(runner) ? setupAgain(runner, vault.statusOf(runner.id)) : null}
				<RunnerRow
					name={runner.name}
					kind={runner.kind}
					owner={runner.kind === "personal" ? (runner.owner?.name ?? undefined) : undefined}
					spec={[runnerSpec(runner), controlLabel(runner.capabilities?.control)].filter(Boolean).join(" · ")}
					workspaces={runner.workspaceCount}
					online={runner.online}
					lastSeen={runner.online ? undefined : relativeTime(runner.lastSeenAt, now) || undefined}
					notice={runner.online && runner.capabilities?.control?.paused ? PAUSED_NOTICE : manages(runner) ? (runnerUpdateNotice(runner, latest?.version, runners.updating[runner.id]?.to) ?? again?.notice ?? undefined) : undefined}
					compose={composeNotice(runner)}
					problem={runner.capabilities?.dataDirProblem ?? undefined}
					warning={runner.online && runner.capabilities ? (belowMinimum(runner.capabilities) ?? undefined) : undefined}
					hosting={hostingBadge(runner)}
					hostingOnly={!runner.hosting.acceptsWorkspaces}
					edge={runner.hosting.edge}
					vault={vault.statusOf(runner.id) ?? undefined}
					vaultLabel={again?.vaultLabel}
					vaultProblem={vault.problemOf(runner.id) ?? undefined}
				>
					{#snippet trailing()}
						{#if manages(runner)}
							{#if runner.updatePending}
								<Button variant="ghost" size="sm" onclick={() => cancelRunnerUpdate(runners, runner)}>Cancel update</Button>
							{:else if runner.online && !runners.updating[runner.id] && runnerUpdateNotice(runner, latest?.version)}
								<Button variant="primary" size="sm" loading={runners.updateBusy === runner.id && !runners.updateMode} onclick={() => updateRunner(runners, runner)}>Update</Button>
							{/if}
							{#if runner.online && !runners.updating[runner.id]}
								<Button variant="ghost" size="sm" loading={runners.restartBusy === runner.id} onclick={() => restartRunner(runners, runner)}>Restart</Button>
							{/if}
							{#if again}<Button variant="secondary" size="sm" href={runnerSettingsUrl(page.url.href, runner.id, again.tab)}>Set up again</Button>{/if}
							<Button variant="ghost" size="sm" href={runnerSettingsUrl(page.url.href, runner.id)}>Settings</Button>
						{/if}
					{/snippet}
				</RunnerRow>
				{#if org.isAdmin && vault.candidate(runner.id)}
					{@const candidate = vault.candidate(runner.id)!}
					<RunnerVaultApproval runner={runner.name} hostname={candidate.hostname} fingerprint={candidate.fingerprint} online={candidate.online} busy={vault.busy === runner.id} highlight={highlighted === runner.id} onapprove={() => approveVault(runner)} />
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

{#if registerOpen}
	<Modal label="Register runner" width={600} onclose={() => (registerOpen = false)}>
		{#if !created}
			<DialogHeader title="Register runner" description="A runner is a machine with Docker that hosts workspaces: a server, a cloud VM or your own PC (macOS, Linux or Windows). It connects out to Yard; no inbound port is needed." />
			<DialogBody>
				<DesktopOption downloads={desktopDownloads(runners.releases?.desktop, typeof navigator === "undefined" ? "" : navigator.userAgent)} />
				<p class="m-0 text-small font-medium text-fg" data-register-command-heading>Or a server, a VM or another machine, with a command</p>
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
			<DialogHeader title="Start {created.runner.name}" description="Follow these steps on the machine. The setup token in the commands connects it once; until then, the runner's settings show these steps again." />
			<DialogBody>
				<RunnerSetupSteps result={created} runner={createdRunner} {now} bind:platform bind:mode={machine} />
			</DialogBody>
			<DialogFooter>
				<Button variant="primary" size="sm" onclick={() => (registerOpen = false)}>Done</Button>
			</DialogFooter>
		{/if}
	</Modal>
{/if}

<RunnerUpdateConfirm {runners} />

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
