<script lang="ts">
	/*
	 * A runner's settings: a dialog over the page on screen with a tab per subject (General, Agents and load, Queue,
	 * Hosting, Network, Machine and token), opened by `?runner=<id>` (the Runners menu, the Runners page, the chat's
	 * "Change limit" link) on the tab `?runner-tab=` names. Someone who does not manage the runner sees General and the
	 * Queue read only (only General on someone else's personal runner). Until a machine has connected with its setup
	 * token, it opens on the setup steps, token included, as the Register runner dialog showed them.
	 */
	import { Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Modal, SettingsDialogShell, Status } from "@yard/shared/ui";
	import RunnerSetupSteps from "./RunnerSetupSteps.svelte";
	import RunnerUpdateConfirm from "./RunnerUpdateConfirm.svelte";
	import { runnerSettingsDialog, type RunnerSettingsProps } from "./runner-settings-dialog.svelte.ts";
	import type { RunnerTab } from "./settings-param.ts";
	import AgentsTab from "./settings/AgentsTab.svelte";
	import GeneralTab from "./settings/GeneralTab.svelte";
	import HostingTab from "./settings/HostingTab.svelte";
	import NetworkTab from "./settings/NetworkTab.svelte";
	import QueueTab from "./settings/QueueTab.svelte";
	import SecurityTab from "./settings/SecurityTab.svelte";
	import PromoteTab from "./settings/PromoteTab.svelte";
	import { ADMIN_RUNNERS_HREF } from "@yard/shared";
	import { findOrgState } from "#lib/state/orgs.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	let { runners, runner, canManage, tab, ontab, onclose }: RunnerSettingsProps = $props();

	const dialog = runnerSettingsDialog(() => ({ runners, runner, canManage, tab, ontab, onclose }));
	const { loadForm, queue, hosting, orgId, promotion } = dialog;
	const KIND = { org: "Organization runner", personal: "Personal runner", official: "Official runner", "official-pro": "Official runner" } as const;
</script>

<svelte:head><title>{dialog.setupView ? "Runner settings" : `${dialog.currentLabel} · Runner settings`}</title></svelte:head>

{#snippet subtitle()}
	<span class="truncate font-medium text-fg">{runner.name}</span>
	<span class="flex-none">· {KIND[runner.kind]} ·</span>
	<Status variant="plain" tone={runner.online ? "ok" : "neutral"} label={runner.online ? "Online" : "Offline"} />
{/snippet}

{#if dialog.setupView}
	<Modal label="Runner settings" width={600} onclose={() => !dialog.rotating && onclose()}>
		<DialogHeader
			title="{dialog.reconnect ? 'Reconnect' : 'Set up'} {runner.name}"
			description={dialog.reconnect
				? "The old token no longer works. Run this on the machine to connect it again with a new setup token. On a multi runner machine, the add-org command replaces the old token."
				: "No machine has connected to this runner yet. Follow these steps on the machine."}
		/>
		<DialogBody>
			<div class="flex flex-col gap-[10px]" data-runner-setup={runner.id}>
				{#if dialog.setup}
					<RunnerSetupSteps result={dialog.setup} {runner} now={dialog.now} bind:platform={dialog.platform} bind:mode={dialog.machine} />
					<p class="m-0 text-small text-fg-muted">The setup token in these commands connects the machine once; the machine then gets a token of its own. Until it has connected, these steps show here again.</p>
				{:else}
					<p class="m-0 text-small text-fg-muted">Loading the setup steps…</p>
				{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" size="sm" onclick={() => ((dialog.setupView = false), ontab("general"))}>Settings</Button>
			<Button variant="primary" size="sm" onclick={onclose}>Done</Button>
		</DialogFooter>
	</Modal>
{:else}
	<SettingsDialogShell
		title="Runner settings"
		{subtitle}
		items={dialog.items}
		value={dialog.current}
		onchange={(value) => ontab(value as RunnerTab)}
		tabsLabel="Runner settings"
		idPrefix="runner-settings"
		closeLabel="Close runner settings"
		spacing="sections"
		onclose={() => !dialog.rotating && onclose()}
		data-dialog="runner-settings"
		data-runner-settings={runner.id}
		data-runner-settings-tab={dialog.current}
		data-runner-settings-readonly={canManage ? undefined : ""}
	>
		{#if !canManage && dialog.current === "general"}
			<div data-runner-readonly-banner>
				<Banner>{runner.kind === "personal" ? "Only its owner changes the settings of a personal runner." : "Organization admins change the settings of this runner. You can see how it is doing and what runs on it."}</Banner>
			</div>
		{/if}
		{#if dialog.current === "agents"}
			<AgentsTab
				limitText={dialog.limitText}
				limitValue={dialog.limitValue}
				saved={runner.agentConcurrency}
				limitNote={dialog.limitNote}
				limitBusy={dialog.limitBusy}
				onlimitinput={(v) => (dialog.limitText = v)}
				onsavelimit={dialog.saveLimit}
				{loadForm}
				loadBusy={dialog.loadBusy}
				onsaveload={(value) => dialog.saveLoad(value)}
			/>
		{:else if dialog.current === "queue" && queue}
			<QueueTab queue={queue.queue} loading={queue.loading} error={queue.error} retrying={queue.retrying} onrefresh={() => void queue?.load()} onretryall={canManage ? () => void dialog.retryAll() : undefined} own={!canManage} />
		{:else if dialog.current === "hosting" && hosting}
			<HostingTab
				hosting={hosting.hosting}
				form={hosting.form}
				busy={hosting.busy}
				error={hosting.error}
				oncopy={(text) => void dialog.copyRecord(text)}
				onsave={() => void dialog.saveHosting()}
				onverify={() => void dialog.verifyHosting()}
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
		{:else if dialog.current === "network"}
			<NetworkTab {runner} url={dialog.directUrl} busy={dialog.directBusy} oninput={(v) => (dialog.directUrl = v)} onsave={(value) => dialog.saveDirect(value)} />
		{:else if dialog.current === "official" && promotion}
			<PromoteTab
				form={promotion}
				runnerName={runner.name}
				owner={runner.kind === "personal" ? "you" : (findOrgState()?.org?.name ?? "the organization")}
				hostingOn={runner.hosting.enabled}
				domains={(hosting?.hosting?.domains ?? []).flatMap((d) => (d ? [d.domain] : []))}
				open={runner.promotion ? { requestedBy: runner.promotion.requestedBy.name, since: relativeTime(runner.promotion.createdAt) } : null}
				onsubmit={() => void dialog.submitPromotion()}
				onwithdraw={() => void dialog.withdrawPromotion()}
				adminHref={ADMIN_RUNNERS_HREF}
			/>
		{:else if dialog.current === "security"}
			<SecurityTab {runner} rotated={dialog.rotated} {orgId} bind:mode={dialog.machine} onresetdevice={() => (dialog.confirmReset = true)} onrotate={() => (dialog.confirmRotate = true)} onsetup={() => (dialog.setupView = true)} oncopy={(text) => void dialog.copyRecord(text)} />
		{:else}
			<GeneralTab
				{runner}
				queue={queue?.queue ?? null}
				{canManage}
				updateNotice={dialog.updateNotice}
				canUpdate={dialog.canUpdate}
				manualUpdate={dialog.manualUpdate}
				oncopy={(text) => void dialog.copyRecord(text)}
				updateBusy={runners.updateBusy === runner.id && !runners.updateMode}
				onupdate={() => void dialog.update()}
				oncancelupdate={() => void dialog.cancelUpdate()}
				accessBusy={dialog.accessBusy}
				onotherscanedit={(v) => dialog.setOthersCanEdit(v)}
				onremove={() => (dialog.confirmRemove = true)}
				onqueue={queue ? () => ontab("queue") : undefined}
			/>
		{/if}
		{#snippet footer()}
			<DialogFooter justify="between">
				<span class="min-w-0 truncate text-small text-fg-muted" data-runner-settings-footer>{dialog.rotated ? "The old token no longer works" : canManage ? "Each section saves its own changes" : "Read only"}</span>
				<Button variant="secondary" size="sm" class="!px-[14px]" onclick={onclose}>Done</Button>
			</DialogFooter>
		{/snippet}
	</SettingsDialogShell>
{/if}

<RunnerUpdateConfirm {runners} />

{#if dialog.confirmReset}
	<ConfirmDialog
		title={`Reset the machine of "${runner.name}"?`}
		body="The runner forgets which machine it belongs to. The next machine that connects with its token is pinned without asking, as when it was new. Use it when you move the runner and cannot approve the move from here."
		confirmLabel="Reset device"
		busy={dialog.resetBusy}
		onconfirm={dialog.resetDevice}
		oncancel={() => (dialog.confirmReset = false)}
	/>
{/if}

{#if dialog.confirmRotate}
	<ConfirmDialog title={`Rotate the token of "${runner.name}"?`} body={dialog.rotateBody} confirmLabel="Rotate token" busy={dialog.rotating} onconfirm={dialog.rotate} oncancel={() => (dialog.confirmRotate = false)} />
{/if}

{#if dialog.confirmRemove}
	<ConfirmDialog
		title={`Remove runner "${runner.name}"?`}
		body="The runner is disconnected and its token stops working. Files already on that machine are not deleted."
		confirmLabel="Remove runner"
		tone="danger"
		busy={dialog.removeBusy}
		onconfirm={dialog.remove}
		oncancel={() => (dialog.confirmRemove = false)}
	/>
{/if}
