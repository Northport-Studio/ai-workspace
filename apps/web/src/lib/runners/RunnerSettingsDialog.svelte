<script lang="ts">
	/*
	 * A runner's settings: a dialog over the page on screen with a tab per subject (General, Agents and load, Queue,
	 * Hosting, Network, Machine and token), opened by `?runner=<id>` (the Runners menu, the Runners page, the chat's
	 * "Change limit" link) on the tab `?runner-tab=` names. Someone who does not manage the runner sees General and the
	 * Queue read only (only General on someone else's personal runner). Until a machine has connected with its setup
	 * token, it opens on the setup steps, token included, as the Register runner dialog showed them.
	 */
	import { agentsAtOnceNote } from "@yard/shared";
	import { Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Modal, SettingsDialogShell, Status } from "@yard/shared/ui";
	import { type CreatedRunner, DEFAULT_AGENT_CONCURRENCY, parseAgentConcurrency, type RotatedRunnerToken, type Runner, type RunnersState, runnerUpdateNotice } from "#lib/state/runners.svelte.ts";
	import { copyText } from "#lib/format/nav.ts";
	import { findOrgState } from "#lib/state/orgs.svelte.ts";
	import { RunnerHostingState } from "#lib/state/runner-hosting.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { LoadForm, retriedText, RunnerQueueState, type RunnerLoadSettings as LoadSettings } from "./load.svelte.ts";
	import { loadMachineMode, type MachineMode, type Platform } from "./register-steps.ts";
	import RunnerSetupSteps from "./RunnerSetupSteps.svelte";
	import RunnerUpdateConfirm from "./RunnerUpdateConfirm.svelte";
	import { RUNNER_TABS, type RunnerTab } from "./settings-param.ts";
	import { queueTotal } from "./settings/glance.ts";
	import AgentsTab from "./settings/AgentsTab.svelte";
	import GeneralTab from "./settings/GeneralTab.svelte";
	import HostingTab from "./settings/HostingTab.svelte";
	import NetworkTab from "./settings/NetworkTab.svelte";
	import QueueTab from "./settings/QueueTab.svelte";
	import SecurityTab from "./settings/SecurityTab.svelte";
	import { cancelRunnerUpdate, updateRunner } from "./update.ts";

	interface Props {
		runners: RunnersState;
		/** Read from the live list, so its status follows. */
		runner: Runner;
		/** May change it: an org runner for an admin, a personal one for its owner. */
		canManage: boolean;
		/** The tab the address asks for; one the caller may not see opens General. */
		tab: RunnerTab;
		ontab: (tab: RunnerTab) => void;
		onclose: () => void;
	}

	let { runners, runner, canManage, tab, ontab, onclose }: Props = $props();

	// One set of fields per opened runner: the dialog is keyed by its id where it is used.
	// svelte-ignore state_referenced_locally
	const loadForm = new LoadForm(runner.load);
	// Whoever manages the runner reads all of its queue; another member of the organization the counts and their own
	// turns. Nobody else may read someone else's personal runner's queue.
	// svelte-ignore state_referenced_locally
	const scope = canManage || runner.kind === "org" ? runners.queueScope(runner.id) : null;
	const queue = scope ? new RunnerQueueState(scope) : null;
	/** Its Hosting settings, followed live while the dialog is open. */
	// svelte-ignore state_referenced_locally
	const hostingScope = canManage && scope && scope.kind !== "workspace" ? scope : null;
	const hosting = hostingScope ? new RunnerHostingState(() => hostingScope) : null;
	$effect(() => hosting?.watch());

	let loadBusy = $state(false);
	// svelte-ignore state_referenced_locally
	let limitText = $state(runner.agentConcurrency === null ? "" : String(runner.agentConcurrency));
	let limitBusy = $state(false);
	const limitValue = $derived(parseAgentConcurrency(limitText));
	/** More agents at once than the machine's memory fits (packages/shared/src/sizing.ts): said, never blocked. */
	const limitNote = $derived(agentsAtOnceNote(limitValue ?? DEFAULT_AGENT_CONCURRENCY, runner.capabilities?.memBytes));
	// svelte-ignore state_referenced_locally
	let directUrl = $state(runner.direct?.url ?? "");
	let directBusy = $state(false);
	let accessBusy = $state(false);
	let confirmRotate = $state(false);
	let rotating = $state(false);
	/** Set once the token is rotated and the runner took it over its connection. */
	let rotated = $state<RotatedRunnerToken | null>(null);
	/** Not set up yet (new, or rotated while offline): the setup steps show instead of the settings until "Settings". */
	// svelte-ignore state_referenced_locally
	let setupView = $state(canManage && runner.setupPending);
	/** The setup steps with the setup token, once read. */
	let setup = $state<CreatedRunner | null>(null);
	/** Set up again after a rotation: the machine already has the CLI, so the enrol command is what reconnects it. */
	let reconnect = $state(false);
	let platform = $state<Platform>(typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent) ? "windows" : "unix");
	let machine = $state<MachineMode>(loadMachineMode());
	const orgId = findOrgState()?.org?.id;
	$effect(() => {
		if (!setupView || setup) return;
		void runners.setup(runner.id).then((result) => {
			if (result) setup = result;
			// It has connected meanwhile (or the token cannot be read): its settings are what is left to show.
			else setupView = false;
		});
	});
	// "Still not online?" moves on by itself.
	let now = $state(Date.now());
	$effect(() => {
		if (!setupView) return;
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});
	let confirmReset = $state(false);
	let resetBusy = $state(false);
	let confirmRemove = $state(false);
	let removeBusy = $state(false);

	/** The tabs this caller may open. */
	const items = $derived(
		RUNNER_TABS.filter((t) => {
			if (!canManage) return t.id === "general" || (t.id === "queue" && !!queue);
			if (t.id === "queue") return !!queue;
			if (t.id === "hosting") return !!hosting;
			return true;
		}).map((t) => ({ value: t.id, label: t.label, count: t.id === "queue" ? queueTotal(queue?.queue ?? null) : undefined })),
	);
	/** A tab the caller may not open (by its address) is General. */
	const current = $derived<RunnerTab>(items.some((i) => i.value === tab) ? tab : "general");
	const currentLabel = $derived(RUNNER_TABS.find((t) => t.id === current)!.label);
	const KIND = { org: "Organization runner", personal: "Personal runner", official: "Official runner", "official-pro": "Official runner" } as const;

	// General and the Queue show the queue: read again whenever one of them opens.
	$effect(() => {
		if (current === "general" || current === "queue") void queue?.load();
	});
	// The new token is shown once, on its tab: leaving it drops the value.
	$effect(() => {
		if (current !== "security") rotated = null;
	});
	// The version on General compares with the newest build this API serves.
	$effect(() => {
		if (canManage && !runners.releases) void runners.loadReleases();
	});
	const latest = $derived(runners.releases?.latest?.version ?? null);
	const updateNotice = $derived(runnerUpdateNotice(runner, latest, runners.updating[runner.id]?.to));
	const canUpdate = $derived(runner.online && !runners.updating[runner.id] && !!runnerUpdateNotice(runner, latest));
	const rotateBody = $derived(
		runner.online
			? `${runner.name} is online. It gets the new token over its connection, saves it and stays connected: there is nothing to do on the machine.\n\nThe old token stops working right away.`
			: `${runner.name} is offline. The old token stops working right away, so the machine cannot connect again until you run the command shown next on it (or set the new RUNNER_TOKEN in its compose file).`,
	);

	async function saveLoad(value: LoadSettings) {
		loadBusy = true;
		const ok = await runners.setLoad(runner.id, value);
		loadBusy = false;
		if (ok) {
			loadForm.reset(value);
			toasts.show(`${runner.name}: new agent turns wait above ${value.cpuThreshold}% CPU or ${value.memoryThreshold}% memory`);
		} else toasts.show(runners.error ?? "Could not change the load settings", "error");
	}

	async function retryAll() {
		const result = await queue?.retryAll();
		if (result) toasts.show(retriedText(result));
		else if (queue?.error) toasts.show(queue.error, "error");
	}

	async function saveLimit() {
		if (limitValue === undefined) return;
		limitBusy = true;
		const ok = await runners.setAgentConcurrency(runner.id, limitValue);
		limitBusy = false;
		if (ok) toasts.show(limitValue === null ? `${runner.name} uses its own limit again` : `${runner.name} now runs up to ${limitValue} agents at once`);
		else toasts.show(runners.error ?? "Could not change the limit", "error");
	}

	async function saveHosting() {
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

	async function saveDirect(value: string | null | "verify") {
		directBusy = true;
		const ok = await runners.setDirect(runner.id, value);
		directBusy = false;
		if (!ok) return toasts.show(runners.error ?? "Could not change the runner's address", "error");
		const now = runners.runners.find((r) => r.id === runner.id)?.direct;
		if (value === null) toasts.show(`${runner.name} is reached through the API again`);
		else if (now?.status === "ok") toasts.show(`Terminals and downloads now go straight to ${runner.name}`);
		else toasts.show(`${runner.name}'s address ${now?.error ? `did not answer: ${now.error}` : "did not answer"}`, "error");
	}

	async function setOthersCanEdit(value: boolean) {
		accessBusy = true;
		const ok = await runners.setOthersCanEdit(runner.id, value);
		accessBusy = false;
		if (!ok) return toasts.show(runners.error ?? "Could not change who can edit", "error");
		toasts.show(value ? `Others can now edit workspaces on ${runner.name}` : `Others can only view workspaces on ${runner.name}`);
	}

	async function rotate() {
		rotating = true;
		const result = await runners.rotateToken(runner.id);
		rotating = false;
		confirmRotate = false;
		if (!result) toasts.show(runners.error ?? "Could not rotate the token", "error");
		else if (result.delivered) {
			rotated = result;
			void runners.load();
		}
		else {
			setup = result;
			reconnect = true;
			platform = "installed";
			setupView = true;
		}
	}

	async function resetDevice() {
		resetBusy = true;
		const ok = await runners.decideDevice(runner.id, "reset");
		resetBusy = false;
		confirmReset = false;
		if (!ok) return toasts.show(runners.error ?? "Could not change the runner's machine", "error");
		toasts.show(`${runner.name} will be pinned to the next machine it connects from`);
	}

	async function remove() {
		// Gone from the list, the runner is no longer passed in: its name is read before.
		const { id, name } = runner;
		removeBusy = true;
		const ok = await runners.remove(id);
		removeBusy = false;
		if (!ok) return toasts.show(runners.error ?? "Could not remove the runner", "error");
		toasts.show(`Removed ${name}`);
		confirmRemove = false;
		onclose();
	}
</script>

<svelte:head><title>{setupView ? "Runner settings" : `${currentLabel} · Runner settings`}</title></svelte:head>

{#snippet subtitle()}
	<span class="truncate font-medium text-fg">{runner.name}</span>
	<span class="flex-none">· {KIND[runner.kind]} ·</span>
	<Status variant="plain" tone={runner.online ? "ok" : "neutral"} label={runner.online ? "Online" : "Offline"} />
{/snippet}

{#if setupView}
	<Modal label="Runner settings" width={600} onclose={() => !rotating && onclose()}>
		<DialogHeader
			title="{reconnect ? 'Reconnect' : 'Set up'} {runner.name}"
			description={reconnect
				? "The old token no longer works. Run this on the machine to connect it again with a new setup token. On a multi runner machine, the add-org command replaces the old token."
				: "No machine has connected to this runner yet. Follow these steps on the machine."}
		/>
		<DialogBody>
			<div class="flex flex-col gap-[10px]" data-runner-setup={runner.id}>
				{#if setup}
					<RunnerSetupSteps result={setup} {runner} {now} bind:platform bind:mode={machine} />
					<p class="m-0 text-small text-fg-muted">The setup token in these commands connects the machine once; the machine then gets a token of its own. Until it has connected, these steps show here again.</p>
				{:else}
					<p class="m-0 text-small text-fg-muted">Loading the setup steps…</p>
				{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" size="sm" onclick={() => ((setupView = false), ontab("general"))}>Settings</Button>
			<Button variant="primary" size="sm" onclick={onclose}>Done</Button>
		</DialogFooter>
	</Modal>
{:else}
	<SettingsDialogShell
		title="Runner settings"
		{subtitle}
		{items}
		value={current}
		onchange={(value) => ontab(value as RunnerTab)}
		tabsLabel="Runner settings"
		idPrefix="runner-settings"
		closeLabel="Close runner settings"
		spacing="sections"
		onclose={() => !rotating && onclose()}
		data-dialog="runner-settings"
		data-runner-settings={runner.id}
		data-runner-settings-tab={current}
		data-runner-settings-readonly={canManage ? undefined : ""}
	>
		{#if !canManage && current === "general"}
			<div data-runner-readonly-banner>
				<Banner>{runner.kind === "personal" ? "Only its owner changes the settings of a personal runner." : "Organization admins change the settings of this runner. You can see how it is doing and what runs on it."}</Banner>
			</div>
		{/if}
		{#if current === "agents"}
			<AgentsTab
				{limitText}
				{limitValue}
				saved={runner.agentConcurrency}
				{limitNote}
				{limitBusy}
				onlimitinput={(v) => (limitText = v)}
				onsavelimit={saveLimit}
				{loadForm}
				{loadBusy}
				onsaveload={(value) => saveLoad(value)}
			/>
		{:else if current === "queue" && queue}
			<QueueTab queue={queue.queue} loading={queue.loading} error={queue.error} retrying={queue.retrying} onrefresh={() => void queue?.load()} onretryall={canManage ? () => void retryAll() : undefined} own={!canManage} />
		{:else if current === "hosting" && hosting}
			<HostingTab
				hosting={hosting.hosting}
				form={hosting.form}
				busy={hosting.busy}
				error={hosting.error}
				oncopy={(text) => void copyRecord(text)}
				onsave={() => void saveHosting()}
				onverify={() => void verifyHosting()}
				onadddomain={(domain) => hosting.addDomain(domain)}
				onremovedomain={(domain) => void hosting.removeDomain(domain)}
				proxyConfig={hosting.proxyConfig}
				flavor={hosting.flavor}
				upstream={hosting.upstream}
				route={hosting.route}
				onflavor={(f) => hosting.pickFlavor(f)}
				onupstream={(u) => hosting.pickUpstream(u)}
				ontestroute={() => void hosting.testRoute()}
				doctor={hosting.doctor}
				applied={hosting.applied}
				ondoctor={() => void hosting.runDoctor()}
				onapplydoctor={() => void hosting.applyDoctor()}
			/>
		{:else if current === "network"}
			<NetworkTab {runner} url={directUrl} busy={directBusy} oninput={(v) => (directUrl = v)} onsave={(value) => saveDirect(value)} />
		{:else if current === "security"}
			<SecurityTab {runner} {rotated} {orgId} bind:mode={machine} onresetdevice={() => (confirmReset = true)} onrotate={() => (confirmRotate = true)} onsetup={() => (setupView = true)} oncopy={(text) => void copyRecord(text)} />
		{:else}
			<GeneralTab
				{runner}
				queue={queue?.queue ?? null}
				{canManage}
				{updateNotice}
				{canUpdate}
				updateBusy={runners.updateBusy === runner.id && !runners.updateMode}
				onupdate={() => void updateRunner(runners, runner)}
				oncancelupdate={() => void cancelRunnerUpdate(runners, runner)}
				{accessBusy}
				onotherscanedit={(v) => setOthersCanEdit(v)}
				onremove={() => (confirmRemove = true)}
				onqueue={queue ? () => ontab("queue") : undefined}
			/>
		{/if}
		{#snippet footer()}
			<DialogFooter justify="between">
				<span class="min-w-0 truncate text-small text-fg-muted" data-runner-settings-footer>{rotated ? "The old token no longer works" : canManage ? "Each section saves its own changes" : "Read only"}</span>
				<Button variant="secondary" size="sm" class="!px-[14px]" onclick={onclose}>Done</Button>
			</DialogFooter>
		{/snippet}
	</SettingsDialogShell>
{/if}

<RunnerUpdateConfirm {runners} />

{#if confirmReset}
	<ConfirmDialog
		title={`Reset the machine of "${runner.name}"?`}
		body="The runner forgets which machine it belongs to. The next machine that connects with its token is pinned without asking, as when it was new. Use it when you move the runner and cannot approve the move from here."
		confirmLabel="Reset device"
		busy={resetBusy}
		onconfirm={resetDevice}
		oncancel={() => (confirmReset = false)}
	/>
{/if}

{#if confirmRotate}
	<ConfirmDialog title={`Rotate the token of "${runner.name}"?`} body={rotateBody} confirmLabel="Rotate token" busy={rotating} onconfirm={rotate} oncancel={() => (confirmRotate = false)} />
{/if}

{#if confirmRemove}
	<ConfirmDialog
		title={`Remove runner "${runner.name}"?`}
		body="The runner is disconnected and its token stops working. Files already on that machine are not deleted."
		confirmLabel="Remove runner"
		tone="danger"
		busy={removeBusy}
		onconfirm={remove}
		oncancel={() => (confirmRemove = false)}
	/>
{/if}
