<script lang="ts">
	/* Runner: the machine this workspace lives on, moving it to another one, and whether its containers get the GPU and Docker. */
	import { Banner, ConfirmDialog, Pill, Select, SettingsSection, StatusDot, ToggleRow } from "@yard/shared/ui";
	import type { WorkspaceDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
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
</script>

<SettingsSection title="This workspace runs on" description={canManage ? undefined : "Organization owners and admins can change these."}>
	<div class="flex min-w-0 flex-col gap-[6px] rounded-[9px] bg-input px-[12px] py-[10px]" data-runner-card data-online={current?.online ?? false}>
		{#if current}
			<div class="flex min-w-0 flex-wrap items-center gap-[8px]">
				<StatusDot tone={current.online ? "green" : "red"} size={7} />
				<span class="min-w-0 truncate font-mono text-[13px] text-fg">{current.name}</span>
				<Pill tone={current.online ? "green" : "red"}>{current.online ? "online" : "offline"}</Pill>
				<Pill tone={current.kind === "org" ? "muted" : "official"}>{runner.kind}</Pill>
				{#if runner.current?.version}<span class="font-mono text-[11px] text-fg-5" data-runner-version>v{runner.current.version}</span>{/if}
			</div>
			{#if runner.spec}<span class="font-mono text-[11px] leading-[1.5] text-fg-4" data-runner-spec>{runner.spec}</span>{/if}
		{:else}
			<span class="text-[12.5px] text-fg-4">No runner. Pick one below to set the workspace up on it.</span>
		{/if}
	</div>
</SettingsSection>

<SettingsSection title="Move to another runner">
	<div class="flex flex-col gap-[6px]">
		<Select label="Runner" full value={current?.id ?? ""} options={runner.options} placeholder="No runner" disabled={!canManage || runner.moving || runner.stuck} onchange={(value) => (runner.moveTo = value)} />
		<span class={["text-[11.5px] leading-[1.5]", runner.down ? "text-amber" : "text-fg-5"]} data-move-note>{runner.note}</span>
		{#if workspace.status === "ready" && workspace.error}<span class="text-[11.5px] text-red" data-move-error>{workspace.error}</span>{/if}
	</div>
	{#if runner.error}<Banner tone="red">{runner.error}</Banner>{/if}
</SettingsSection>

<SettingsSection title="GPU" description="All or nothing: a container either gets the runner's GPU or it does not. There is no share of it to set.">
	{#if current?.gpu || workspace.useGpu}
		<ToggleRow title="Use the runner's GPU" description="Containers start with the GPU attached. Changing this restarts them." checked={form.useGpu} disabled={!canManage || !current?.online} onchange={(checked) => (form.useGpu = checked)} />
	{:else}
		<p class="m-0 rounded-[9px] bg-input px-[12px] py-[10px] text-[12.5px] text-fg-4" data-no-gpu>This runner has no GPU.</p>
	{/if}
</SettingsSection>

<!-- Shown only where the runner can do it (Sysbox), or while it is on: elsewhere there is nothing to switch. -->
{#if current?.sandboxedDocker || workspace.useDocker}
	<SettingsSection title="Docker" description="Each workspace gets a Docker daemon of its own, in a sandboxed container (Sysbox) beside its containers: not the machine's Docker, and never a privileged container.">
		<span class="contents" data-docker-toggle>
			<ToggleRow
				title="Docker inside containers"
				description="docker and docker compose work in this workspace's containers; published ports are reached at docker:<port>. Changing this restarts them."
				checked={form.useDocker}
				disabled={!canManage || !current?.online || (!current?.sandboxedDocker && !form.useDocker)}
				onchange={(checked) => (form.useDocker = checked)}
			/>
		</span>
	</SettingsSection>
{/if}

{#if runner.moveTo}
	<ConfirmDialog
		title={`Move to ${runner.target?.name ?? "another runner"}?`}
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
