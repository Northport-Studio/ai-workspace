/**
 * A runner's settings dialog: its fields per tab, what each save does and says, the setup steps until a machine has
 * connected, and the tabs this caller may open. What `RunnerSettingsDialog` draws; one per opened runner.
 */
import { agentsAtOnceNote, manualRunnerUpdate } from "@yard/shared";
import { API_URL } from "#lib/env.ts";
import { copyText } from "#lib/format/nav.ts";
import { DEFAULT_AGENT_CONCURRENCY, parseAgentConcurrency, runnerUpdateNotice } from "#lib/format/runners.ts";
import { findOrgState } from "#lib/state/orgs.svelte.ts";
import { RunnerHostingState } from "#lib/state/runner-hosting.svelte.ts";
import type { CreatedRunner, RotatedRunnerToken, Runner, RunnersState } from "#lib/state/runners.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { PromotionForm } from "./promotion.svelte.ts";
import { LoadForm, RunnerQueueState, type RunnerLoadSettings as LoadSettings } from "./load.svelte.ts";
import { loadMachineMode, type MachineMode, type Platform } from "./register-steps.ts";
import { RUNNER_TABS, type RunnerTab } from "./settings-param.ts";
import { queueTotal } from "./settings/glance.ts";
import { cancelRunnerUpdate, retryQueue, updateRunner } from "./update.ts";

export interface RunnerSettingsProps {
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

/** Call while the component starts: the effects run for as long as it is there. */
export function runnerSettingsDialog(props: () => RunnerSettingsProps) {
	const runners = $derived(props().runners);
	const runner = $derived(props().runner);
	const canManage = $derived(props().canManage);
	const tab = $derived(props().tab);
	// One set of fields per opened runner: the dialog is keyed by its id where it is used.
	const opened = props();

	const loadForm = new LoadForm(opened.runner.load);
	// Whoever manages the runner reads all of its queue; another member of the organization the counts and their own
	// turns. Nobody else may read someone else's personal runner's queue.
	const scope = opened.canManage || opened.runner.kind === "org" ? opened.runners.queueScope(opened.runner.id) : null;
	const queue = scope ? new RunnerQueueState(scope) : null;
	/** Its Hosting settings, followed live while the dialog is open. */
	const hostingScope = opened.canManage && scope && scope.kind !== "workspace" ? scope : null;
	const hosting = hostingScope ? new RunnerHostingState(() => hostingScope) : null;
	$effect(() => hosting?.watch());
	/** "Make official": an instance admin who manages this org or personal runner submits it (docs/runner.md). */
	const promotionScope = opened.canManage && auth.user?.isAdmin && (scope?.kind === "org" || scope?.kind === "me") && (opened.runner.kind === "org" || opened.runner.kind === "personal") ? scope : null;
	const promotion = promotionScope ? new PromotionForm(() => promotionScope) : null;

	async function submitPromotion() {
		if (!promotion) return;
		if (!(await promotion.submit())) return;
		await runners.load();
		toasts.show(`${runner.name} waits for confirmation in Admin → Runners`);
	}

	async function withdrawPromotion() {
		if (!promotion) return;
		if (!(await promotion.withdraw())) return toasts.show(promotion.error ?? "Could not withdraw the request", "error");
		await runners.load();
		toasts.show(`Withdrew the request for ${runner.name}`);
	}

	let loadBusy = $state(false);
	let limitText = $state(opened.runner.agentConcurrency === null ? "" : String(opened.runner.agentConcurrency));
	let limitBusy = $state(false);
	const limitValue = $derived(parseAgentConcurrency(limitText));
	/** More agents at once than the machine's memory fits (packages/shared/src/sizing.ts): said, never blocked. */
	const limitNote = $derived(agentsAtOnceNote(limitValue ?? DEFAULT_AGENT_CONCURRENCY, runner.capabilities?.memBytes));
	let directUrl = $state(opened.runner.direct?.url ?? "");
	let directBusy = $state(false);
	let accessBusy = $state(false);
	let remoteBusy = $state(false);
	let confirmRotate = $state(false);
	let rotating = $state(false);
	/** Set once the token is rotated and the runner took it over its connection. */
	let rotated = $state<RotatedRunnerToken | null>(null);
	/** Not set up yet (new, or rotated while offline): the setup steps show instead of the settings until "Settings". */
	let setupView = $state(opened.canManage && opened.runner.setupPending);
	/** The setup steps with the setup token, once read. */
	let setup = $state<CreatedRunner | null>(null);
	/** Set up again after a rotation: the machine already has the CLI, so the enrol command is what reconnects it. */
	let reconnect = $state(false);
	let platform = $state<Platform>(typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent) ? "windows" : "unix");
	let machine = $state<MachineMode>(loadMachineMode());
	const orgId = findOrgState()?.org?.id;
	/** Who gets a domain back when this runner is made official: its org, or the owner of a personal runner. */
	const promotionOwner = opened.runner.kind === "personal" ? "you" : (findOrgState()?.org?.name ?? "the organization");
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
			if (t.id === "official") return !!promotion;
			return true;
		}).map((t) => ({ value: t.id, label: t.label, count: t.id === "queue" ? queueTotal(queue?.queue ?? null) : undefined })),
	);
	/** A tab the caller may not open (by its address) is General. */
	const current = $derived<RunnerTab>(items.some((i) => i.value === tab) ? tab : "general");
	const currentLabel = $derived(RUNNER_TABS.find((t) => t.id === current)!.label);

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
	/** A runner that cannot update itself (a Windows build before 0.50.2, a checkout): the command that updates it by hand. */
	const manualUpdate = $derived(runnerUpdateNotice(runner, latest) ? manualRunnerUpdate(runner, API_URL) : null);
	const canUpdate = $derived(runner.online && !manualUpdate && !runners.updating[runner.id] && !!runnerUpdateNotice(runner, latest));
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
		const direct = runners.runners.find((r) => r.id === runner.id)?.direct;
		if (value === null) toasts.show(`${runner.name} is reached through the API again`);
		else if (direct?.status === "ok") toasts.show(`Terminals and downloads now go straight to ${runner.name}`);
		else toasts.show(`${runner.name}'s address ${direct?.error ? `did not answer: ${direct.error}` : "did not answer"}`, "error");
	}

	async function setOthersCanEdit(value: boolean) {
		accessBusy = true;
		const ok = await runners.setOthersCanEdit(runner.id, value);
		accessBusy = false;
		if (!ok) return toasts.show(runners.error ?? "Could not change who can edit", "error");
		toasts.show(value ? `Others can now edit workspaces on ${runner.name}` : `Others can only view workspaces on ${runner.name}`);
	}

	async function setAcceptsRemoteRuns(value: boolean) {
		remoteBusy = true;
		const ok = await runners.setAcceptsRemoteRuns(runner.id, value);
		remoteBusy = false;
		if (!ok) return toasts.show(runners.error ?? "Could not change whether it takes remote runs", "error");
		toasts.show(value ? `${runner.name} now takes remote runs from projects` : `${runner.name} no longer takes remote runs`);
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
		} else {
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
		// Gone from the list, the runner is no longer passed in: its name and the way out are read before.
		const { id, name } = runner;
		const { onclose } = props();
		removeBusy = true;
		const ok = await runners.remove(id);
		removeBusy = false;
		if (!ok) return toasts.show(runners.error ?? "Could not remove the runner", "error");
		toasts.show(`Removed ${name}`);
		confirmRemove = false;
		onclose();
	}

	return {
		loadForm,
		queue,
		hosting,
		orgId,
		promotion,
		promotionOwner,
		submitPromotion,
		withdrawPromotion,
		get loadBusy() { return loadBusy; },
		get limitText() { return limitText; },
		set limitText(value) { limitText = value; },
		get limitBusy() { return limitBusy; },
		get limitValue() { return limitValue; },
		get limitNote() { return limitNote; },
		get directUrl() { return directUrl; },
		set directUrl(value) { directUrl = value; },
		get directBusy() { return directBusy; },
		get accessBusy() { return accessBusy; },
		get remoteBusy() { return remoteBusy; },
		get confirmRotate() { return confirmRotate; },
		set confirmRotate(value) { confirmRotate = value; },
		get rotating() { return rotating; },
		get rotated() { return rotated; },
		get setupView() { return setupView; },
		set setupView(value) { setupView = value; },
		get setup() { return setup; },
		get reconnect() { return reconnect; },
		get platform() { return platform; },
		set platform(value) { platform = value; },
		get machine() { return machine; },
		set machine(value) { machine = value; },
		get now() { return now; },
		get confirmReset() { return confirmReset; },
		set confirmReset(value) { confirmReset = value; },
		get resetBusy() { return resetBusy; },
		get confirmRemove() { return confirmRemove; },
		set confirmRemove(value) { confirmRemove = value; },
		get removeBusy() { return removeBusy; },
		get items() { return items; },
		get current() { return current; },
		get currentLabel() { return currentLabel; },
		get updateNotice() { return updateNotice; },
		get canUpdate() { return canUpdate; },
		get manualUpdate() { return manualUpdate; },
		get rotateBody() { return rotateBody; },
		saveLoad,
		saveLimit,
		retryAll: () => retryQueue(queue),
		saveHosting,
		verifyHosting,
		copyRecord,
		saveDirect,
		setOthersCanEdit,
		setAcceptsRemoteRuns,
		update: () => updateRunner(runners, runner),
		cancelUpdate: () => cancelRunnerUpdate(runners, runner),
		rotate,
		resetDevice,
		remove,
	};
}
