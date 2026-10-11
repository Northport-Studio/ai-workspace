<script lang="ts">
	/*
	 * A runner's settings: its limits, load, queue, machine, own address, hosting, token and removal. A dialog over the page
	 * on screen, opened by `?runner=<id>` (the Runners menu, the Runners page, the chat's "Change limit" link).
	 * Someone who does not manage the runner sees its status only.
	 */
	import { agentsAtOnceNote } from "@yard/shared";
	import { Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Icon, Modal, SettingRow, TextField, Toggle } from "@yard/shared/ui";
	import { DEFAULT_AGENT_CONCURRENCY, parseAgentConcurrency, type RotatedRunnerToken, type Runner, runnerSpec, type RunnersState } from "#lib/state/runners.svelte.ts";
	import { copyText } from "#lib/state/nav.ts";
	import { RunnerHostingState } from "#lib/state/runner-hosting.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { LoadForm, retriedText, RunnerQueueState, type RunnerLoadSettings as LoadSettings } from "./load.svelte.ts";
	import type { Platform } from "./register-steps.ts";
	import RunnerCommand from "./RunnerCommand.svelte";
	import RunnerHostingSettings from "./RunnerHostingSettings.svelte";
	import RunnerLoadSettings from "./RunnerLoadSettings.svelte";
	import RunnerQueueList from "./RunnerQueueList.svelte";

	interface Props {
		runners: RunnersState;
		/** Read from the live list, so its status follows. */
		runner: Runner;
		/** May change it: an org runner for an admin, a personal one for its owner. */
		canManage: boolean;
		onclose: () => void;
	}

	let { runners, runner, canManage, onclose }: Props = $props();

	// One set of fields per opened runner: the dialog is keyed by its id where it is used.
	// svelte-ignore state_referenced_locally
	const loadForm = new LoadForm(runner.load);
	// svelte-ignore state_referenced_locally
	const scope = canManage ? runners.queueScope(runner.id) : null;
	const queue = scope ? new RunnerQueueState(scope) : null;
	$effect(() => void queue?.load());
	/** Its Hosting settings, followed live while the dialog is open. */
	const hostingScope = scope && scope.kind !== "workspace" ? scope : null;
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
	/** Set once the token is rotated: the new one is shown this one time. */
	let rotated = $state<RotatedRunnerToken | null>(null);
	/** The machine already has the CLI: the enrol command is what reconnects it. */
	let platform = $state<Platform>("installed");
	let confirmReset = $state(false);
	let resetBusy = $state(false);
	let confirmRemove = $state(false);
	let removeBusy = $state(false);

	const DIRECT_STATUS = { ok: "answers as this runner", unverified: "not checked yet", unreachable: "does not answer as this runner" } as const;
	const DEVICE_STATE: Record<string, string> = { pinned: "Pinned", unpinned: "Not pinned", pending: "Another machine waits" };

	const deviceLine = $derived(
		!runner.device
			? "None"
			: runner.device.state === "unpinned"
				? runner.version && runner.online
					? "Not pinned yet. Runners from 0.7 on pin themselves to their machine when they connect; update this one to pin it."
					: "Not pinned: the next machine that connects with its token is pinned."
				: [runner.device.hostname ?? "Unknown machine", runner.device.os].filter(Boolean).join(", "),
	);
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
		if (result) rotated = result;
		else toasts.show(runners.error ?? "Could not rotate the token", "error");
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
		removeBusy = true;
		const ok = await runners.remove(runner.id);
		removeBusy = false;
		if (!ok) return toasts.show(runners.error ?? "Could not remove the runner", "error");
		toasts.show(`Removed ${runner.name}`);
		confirmRemove = false;
		onclose();
	}
</script>

<Modal label="Runner settings" width={600} onclose={() => !rotating && onclose()}>
	{#if !rotated}
		<DialogHeader title={runner.name} description={runner.kind === "personal" ? "Your personal runner. Only you can put workspaces on it." : "An organization runner. Its token connects the machine to Yard."} />
		<DialogBody>
			<div class="flex flex-col gap-[10px]" data-runner-settings={runner.id}>
				<SettingRow label="Status" description={runnerSpec(runner)} value={runner.online ? "Online" : "Offline"} />
				{#if runner.capabilities?.dataDirProblem}
					<div data-runner-settings-problem><Banner tone="red">{runner.capabilities.dataDirProblem}</Banner></div>
				{/if}
				{#if !canManage}
					<p class="m-0 text-small text-fg-muted" data-runner-settings-readonly>{runner.kind === "personal" ? "Only its owner changes the settings of a personal runner." : "Organization admins change the settings of this runner."}</p>
				{:else}
					{#if runner.kind === "personal"}
						<SettingRow label="Let others edit" description="Off: everyone else can only view the workspaces on this runner, even organization admins. On: they can edit them, but never manage them. Agents and terminals they start run on your machine.">
							<Toggle checked={runner.othersCanEdit} label="Let others edit workspaces on this runner" disabled={accessBusy} onchange={(v) => setOthersCanEdit(v)} />
						</SettingRow>
					{/if}
					<SettingRow label="Agents at once" description="How many agent turns this runner runs at the same time. Further ones wait in a queue (the chat shows their position). Empty: the runner's own setting, {DEFAULT_AGENT_CONCURRENCY} unless the machine sets RUNNER_AGENT_CONCURRENCY. More agents need more memory and CPU.">
						<div class="flex flex-wrap items-center gap-[6px]" data-runner-limit>
							<TextField size="sm" placeholder={String(DEFAULT_AGENT_CONCURRENCY)} value={limitText} oninput={(v) => (limitText = v)} error={limitValue === undefined ? "A number from 1 to 64" : undefined} />
							<Button variant="secondary" size="sm" loading={limitBusy} disabled={limitValue === undefined || limitValue === runner.agentConcurrency} onclick={saveLimit}>Save</Button>
							{#if limitNote}<span class="basis-full text-small text-warn-text" data-runner-limit-note>{limitNote}</span>{/if}
						</div>
					</SettingRow>
					<SettingRow label="Load" description="Above either threshold, new agent turns wait in this runner's queue (the chat says why and where they are) and start one at a time once the load is down. Turns already running finish." />
					<RunnerLoadSettings form={loadForm} busy={loadBusy} onsave={(value) => saveLoad(value)} />
					{#if queue}
						<SettingRow label="Queue" description="What runs and waits on this runner, what waits for an account's AI usage, and what failed. Retried turns go through the queue like any other." />
						<RunnerQueueList queue={queue.queue} loading={queue.loading} error={queue.error} retrying={queue.retrying} onrefresh={() => void queue?.load()} onretryall={() => void retryAll()} />
					{/if}
					<SettingRow label="Machine" description={deviceLine} value={runner.device ? DEVICE_STATE[runner.device.state] : undefined}>
						{#if runner.device?.state === "pinned"}
							<Button variant="secondary" size="sm" onclick={() => (confirmReset = true)}>Reset device</Button>
						{/if}
					</SettingRow>
					<SettingRow
						label="Own address"
						description={runner.direct
							? `${runner.direct.url} ${DIRECT_STATUS[runner.direct.status]}${runner.direct.error ? ` (${runner.direct.error})` : ""}. Terminals and downloads go straight there from browsers that can reach it.`
							: "Optional. An https address this runner answers on (yard runner direct set on the machine, behind your proxy or with a certificate), so terminals and downloads do not pass through the API."}
					>
						<div class="flex flex-wrap items-center gap-[6px]" data-runner-direct>
							<TextField size="sm" mono placeholder="https://runner-1.example.com" value={directUrl} oninput={(v) => (directUrl = v)} />
							<Button variant="secondary" size="sm" loading={directBusy} disabled={!directUrl.trim() || directUrl.trim() === runner.direct?.url} onclick={() => saveDirect(directUrl.trim())}>Save</Button>
							{#if runner.direct}
								<Button variant="ghost" size="sm" disabled={directBusy} onclick={() => saveDirect("verify")}>Check</Button>
								<Button variant="ghost" size="sm" disabled={directBusy} onclick={() => saveDirect(null)}>Remove</Button>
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
							onsave={() => void saveHosting()}
							onverify={() => void verifyHosting()}
							onadddomain={(domain) => hosting.addDomain(domain)}
							onremovedomain={(domain) => void hosting.removeDomain(domain)}
						/>
					{/if}
					<SettingRow label="Token" description="Rotate it when it may have leaked, or when someone who had it leaves. The old token stops working.">
						<Button variant="secondary" size="sm" onclick={() => (confirmRotate = true)}>Rotate token</Button>
					</SettingRow>
					<SettingRow label="Remove runner" description="Disconnects the machine and revokes its token. Files on the machine are not deleted." tone="danger">
						<Button variant="ghost" size="sm" class="text-danger-text" onclick={() => (confirmRemove = true)}>Remove</Button>
					</SettingRow>
				{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="primary" size="sm" onclick={onclose}>Done</Button>
		</DialogFooter>
	{:else if rotated.delivered}
		<DialogHeader title="Token rotated" description="The old token no longer works." />
		<DialogBody>
			<div class="flex flex-col gap-[10px]" data-runner-rotated="delivered">
				<Banner>{runner.name} saved the new token and stays connected. Nothing to do on the machine.</Banner>
				{#if rotated.fromEnv}
					<p class="text-small text-fg-muted">
						This runner reads its token from RUNNER_TOKEN. It keeps working, also after a restart, but set the new value in its compose file or environment when convenient. It is shown only now.
					</p>
					<code class="select-all whitespace-pre-wrap break-all rounded-panel border border-line bg-bg p-[12px] font-mono text-small text-fg">{rotated.compose.env}</code>
				{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="primary" size="sm" onclick={onclose}>Done</Button>
		</DialogFooter>
	{:else}
		<DialogHeader title="Reconnect {runner.name}" description="The old token no longer works. Run this on the machine to connect it with the new one. The token is shown only now." />
		<DialogBody>
			<div class="flex flex-col gap-[10px]" data-runner-rotated="command">
				<RunnerCommand result={rotated} bind:platform />
			</div>
			<div class="flex items-center gap-[9px] rounded-panel bg-bg px-[12px] py-[10px] text-small" data-runner-wait>
				<span class="flex-none {runner.online ? 'text-ok-text' : 'text-warn-text'}"><Icon name={runner.online ? "check-circle" : "clock"} size={16} /></span>
				<span class={runner.online ? "text-fg" : "text-fg-muted"}>{runner.online ? "Connected with the new token." : "Waiting for the runner to connect…"}</span>
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="primary" size="sm" onclick={onclose}>Done</Button>
		</DialogFooter>
	{/if}
</Modal>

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
