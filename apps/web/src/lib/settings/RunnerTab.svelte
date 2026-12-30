<script lang="ts">
	/*
	 * Runners: the machine this workspace lives on (moving it to another one; GPU, Docker and KVM for its containers),
	 * and the runners it also allows, where its agents run commands for what the home runner cannot do.
	 */
	import { Banner, Button, ConfirmDialog, Icon, RunnerPicker, RunnerRow, SettingsSection, SettingRow, Toggle } from "@yard/shared/ui";
	import type { WorkspaceDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { platformSpec } from "#lib/format/runners.ts";
	import type { SettingsForm } from "./form.svelte.ts";
	import type { RunnerSettings } from "./runner.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		form: SettingsForm;
		runner: RunnerSettings;
		/** The workspace was sent to another runner. */
		onmoved: (workspace: WorkspaceDto) => void;
	}

	let { session, form, runner, onmoved }: Props = $props();

	const workspace = $derived(session.workspace!);
	const canManage = $derived(session.isOwner);
	const current = $derived(workspace.runner);
	const allowed = $derived(runner.allowed.data);
	let moveOpen = $state(false); // ui-state: the move dialog is open
</script>

<SettingsSection title="Home computer" description="The workspace's files, containers and terminals live here.{canManage ? '' : ' Workspace owners can move it.'}">
	<div class="rounded-(--r-3) border border-line bg-(--panel) p-0.5" data-runner-card data-online={current?.online ?? false}>
		{#if current}
			<RunnerRow variant="item" name={current.name} kind={current.kind} spec={runner.spec || (runner.current?.version ? `v${runner.current.version}` : "")} online={current.online} workspaces={0}>
				{#snippet trailing()}{#if canManage}<Button variant="secondary" size="sm" disabled={runner.moving || runner.stuck} onclick={() => (moveOpen = !moveOpen)}>Move…</Button>{/if}{/snippet}
			</RunnerRow>
		{:else}
			<p class="m-0 px-3 py-2.5 text-(length:--text-md)/(--lh) text-(--text-2)">No computer. Pick one below to set the workspace up on it.</p>
		{/if}
	</div>
	{#if canManage && (moveOpen || !current)}
		<div class="flex flex-col gap-2" data-move-picker>
			<RunnerPicker label="Move to" runners={runner.choices} value={current?.id ?? null} onchange={(id) => id !== current?.id && (runner.moveTo = id)} />
			<span class={["text-(length:--text-sm)/(--lh)", runner.down ? "text-warn-text" : "text-(--text-2)"]} data-move-note>{runner.note}</span>
		</div>
	{/if}
	{#if workspace.status === "ready" && workspace.error}<span class="text-(length:--text-sm)/(--lh) text-danger-text" data-move-error>{workspace.error}</span>{/if}
	{#if runner.error}<Banner tone="red">{runner.error}</Banner>{/if}
</SettingsSection>

<SettingsSection title="Also allowed" description="Agents run commands on these for what the home computer can't do: another OS, a real screen, a GPU. Nothing moves: the agent sends its worktree and gets the results back. When none fits, the agent asks in the chat and you press Connect.">
	<div class="flex flex-col gap-2" data-allowed-runners>
		{#if allowed?.allowed.length}
			<div class="rounded-(--r-3) border border-line bg-(--panel) p-0.5">
				{#each allowed.allowed as a, i (a.runner.id)}
					<div class={i ? "border-t border-line" : ""} data-allowed-runner={a.runner.name}>
						<RunnerRow
							variant="item"
							name={a.runner.name}
							kind={a.runner.kind}
							spec={platformSpec(a.runner)}
							online={a.runner.online}
							workspaces={0}
							note={[a.containerTitle ? `only for ${a.containerTitle}` : null, a.source === "chat" ? "from the chat" : a.source === "connect" ? "when it was connected" : null, a.addedBy ? `by ${a.addedBy}` : null].filter(Boolean).join(", ")}
						>
							{#snippet trailing()}{#if allowed.canEdit}<Button variant="ghost" size="sm" loading={runner.allowed.busy === a.runner.id} onclick={() => runner.allowed.remove(a.runner.id)}>Remove</Button>{/if}{/snippet}
						</RunnerRow>
					</div>
				{/each}
			</div>
		{:else if allowed}
			<p class="m-0 rounded-(--r-3) border border-line bg-(--panel) px-3 py-2.5 text-(length:--text-md)/(--lh) text-(--text-2)" data-no-allowed>None yet: agents here only use the home computer.</p>
		{/if}
		{#if allowed?.canEdit}
			{#if runner.allowOpen}
				{#if runner.allowChoices.length}
					<RunnerPicker label="Allow a computer" runners={runner.allowChoices} value={runner.allowPick} onchange={(id) => (runner.allowPick = id)} ownLabel="The organization's and yours" />
					<div class="flex gap-2">
						<Button variant="primary" size="sm" disabled={!runner.allowPick} loading={!!runner.allowed.busy} onclick={() => runner.allowPicked()}>Allow</Button>
						<Button variant="ghost" size="sm" onclick={() => (runner.allowOpen = false)}>Cancel</Button>
					</div>
				{:else}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Every computer you could allow already is. Connect another machine from the Computers panel.</p>
				{/if}
			{:else}
				<span><Button variant="secondary" size="sm" onclick={() => (runner.allowOpen = true)}><Icon name="plus" size={16} />Allow a computer</Button></span>
			{/if}
		{/if}
		{#if runner.allowed.error}<Banner tone="red">{runner.allowed.error}</Banner>{/if}
	</div>
</SettingsSection>

<SettingsSection title="GPU" description="All or nothing: a container either gets the computer's GPU or it does not. There is no share of it to set.">
	{#if current?.gpu || workspace.useGpu}
		<SettingRow label="Use the computer's GPU" description="Containers start with the GPU attached. Changing this restarts them."><Toggle label="Use the computer's GPU" checked={form.useGpu} disabled={!canManage || !current?.online} onchange={(checked) => (form.useGpu = checked)} /></SettingRow>
	{:else}
		<p class="m-0 rounded-(--r-3) border border-line bg-(--panel) px-[12px] py-[10px] text-(length:--text-md)/(--lh) text-(--text-2)" data-no-gpu>This computer has no GPU.</p>
	{/if}
</SettingsSection>

<!-- The switch only where the runner can do it (Sysbox), or while it is on; elsewhere the section says what is missing. -->
<SettingsSection title="Docker" description="Each workspace gets a Docker daemon of its own, in a sandboxed container (Sysbox) beside its containers: not the machine's Docker, and never a privileged container.">
	{#if current?.sandboxedDocker || workspace.useDocker}
		<span class="contents" data-docker-toggle>
			<SettingRow label="Docker inside containers" description="docker and docker compose work in this workspace's containers; published ports are reached at docker:<port>. Changing this restarts them.">
				<Toggle label="Docker inside containers" checked={form.useDocker} disabled={!canManage || !current?.online || (!current?.sandboxedDocker && !form.useDocker)} onchange={(checked) => (form.useDocker = checked)} />
			</SettingRow>
		</span>
	{/if}
	{#if runner.dockerMissing}
		<p class="m-0 rounded-(--r-3) border border-line bg-(--panel) px-[12px] py-[10px] text-(length:--text-md)/(--lh) text-(--text-2)" data-no-docker>
			{runner.dockerMissing}
			<a class="text-accent-text underline underline-offset-2" href="/docs/install/runner#docker">How to set up Sysbox</a>
		</p>
	{/if}
</SettingsSection>

<!-- Like the GPU: the switch where the machine has KVM, or while it is on; elsewhere why not, and where it could. -->
<SettingsSection title="Android emulator" description="Hardware virtualisation (/dev/kvm) for an Android emulator, so agents can open a React Native or Expo app and look at its screens.">
	{#if current?.kvm || workspace.useKvm}
		<span class="contents" data-kvm-toggle>
			<SettingRow label="Android emulator (KVM)" description="Containers get the machine's hardware virtualisation, so an Android emulator can run. Changing this restarts them."><Toggle label="Android emulator (KVM)" checked={form.useKvm} disabled={!canManage || !current?.online || (!current?.kvm && !form.useKvm)} onchange={(checked) => (form.useKvm = checked)} /></SettingRow>
		</span>
	{/if}
	{#if runner.kvmMissing}
		<p class="m-0 rounded-(--r-3) border border-line bg-(--panel) px-[12px] py-[10px] text-(length:--text-md)/(--lh) text-(--text-2)" data-no-kvm>{runner.kvmMissing}</p>
	{/if}
</SettingsSection>

{#if runner.moveTo}
	<ConfirmDialog
		title={`Move to ${runner.target?.name ?? "another computer"}?`}
		body={runner.confirmBody}
		confirmLabel="Move workspace"
		busy={runner.moving}
		onconfirm={async () => {
			const moved = await runner.move();
			if (moved) onmoved(moved);
		}}
		oncancel={() => (runner.moveTo = null)}
	/>
{/if}
