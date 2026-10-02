<script lang="ts">
	import { Banner, Button, ConfirmDialog, DangerRow, DialogBody, DialogFooter, DialogHeader, Modal, Select, TextField, ToggleRow, type SelectOption } from "@yard/shared/ui";
	import type { CatalogAgent } from "#lib/state/agent-accounts.svelte.ts";
	import { effortOptions, loadAgentCatalog, modelOptions, modelValue, pickModel, type AgentDefaults } from "#lib/state/agent-defaults.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { RunnersState } from "#lib/state/runners.svelte.ts";
	import type { WorkspaceDto, WorkspacePatch, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "./time.ts";

	interface Props {
		session: WorkspaceSession;
		/** Saved. The slug changes with the name, so the caller may have to move to the new address. */
		onsaved: (workspace: WorkspaceDto) => void;
		onarchived: () => void;
		onclose: () => void;
	}

	let { session, onsaved, onarchived, onclose }: Props = $props();

	const workspace = $derived(session.workspace!);
	const canManage = $derived(session.isOwner);
	const runners = new RunnersState(() => session.workspace?.orgId);
	void runners.load();

	// svelte-ignore state_referenced_locally
	let name = $state(workspace.name);
	// svelte-ignore state_referenced_locally
	let deleteWorktrees = $state(workspace.deleteWorktreesWhenDone);
	// svelte-ignore state_referenced_locally
	let useGpu = $state(workspace.useGpu);
	// The agent that container agents and chats start with when a person has not picked one.
	let catalog = $state.raw<CatalogAgent[]>([]);
	void loadAgentCatalog().then(
		(agents) => (catalog = agents),
		() => {},
	);
	// svelte-ignore state_referenced_locally
	let agentDefaults = $state.raw<AgentDefaults>({ defaultAgent: workspace.defaultAgent, defaultModel: workspace.defaultModel, defaultEffort: workspace.defaultEffort });
	const modelChoices = $derived(modelOptions(catalog, "No default · each person picks", agentDefaults));
	const effortChoices = $derived(effortOptions(catalog, agentDefaults.defaultAgent));
	let saving = $state(false);
	let error = $state<string | null>(null);
	/** Runner picked in the select, waiting for the move to be confirmed. */
	let moveTo = $state<string | null>(null);
	let moving = $state(false);
	let confirmArchive = $state(false);
	let archiving = $state(false);

	const KIND = { official: "official", "official-pro": "official · Pro", org: "org" } as const;

	const runnerOptions = $derived.by<SelectOption[]>(() => {
		const options = runners.online.map((runner) => {
			const gpu = runner.capabilities?.gpu[0]?.replace(/^NVIDIA\s+(GeForce\s+)?/i, "");
			return { value: runner.id, label: [runner.name, KIND[runner.kind], gpu].filter(Boolean).join(" · ") };
		});
		// The current runner stays in the list even when it is offline (or the list has not loaded).
		const current = workspace.runner;
		if (current && !options.some((option) => option.value === current.id)) options.unshift({ value: current.id, label: `${current.name} · ${KIND[current.kind]}${current.online ? "" : " · offline"}` });
		return options;
	});
	const moveTarget = $derived(runners.runners.find((runner) => runner.id === moveTo) ?? null);
	// With its runner down, the only other copy of a workspace is the one in the organization's bucket.
	const runnerDown = $derived(!!workspace.runner && !workspace.runner.online);
	const stuck = $derived(runnerDown && (!workspace.storageConnected || !workspace.lastSyncedAt));
	const moveNote = $derived(
		!runnerDown
			? "Moving copies the workspace's files straight to the new runner. It stays where it is until the copy is complete; containers then restart."
			: !workspace.storageConnected
				? "This runner is offline and the organization has no storage bucket, so the only copy of this workspace is on that runner. It cannot be moved, and its images and files cannot be shown, until the runner is back. Connecting storage (Settings → Storage) keeps a copy for next time."
				: !workspace.lastSyncedAt
					? "This runner is offline and nothing of this workspace has reached storage yet, so it cannot be moved until the runner is back."
					: `This runner is offline. Moving now restores the copy that reached storage ${relativeTime(workspace.lastSyncedAt)}: anything changed after that, and commits that were not pushed, stay on the old runner.`,
	);

	async function save() {
		if (!canManage) return onclose();
		const patch: WorkspacePatch = {};
		const trimmed = name.trim();
		if (trimmed && trimmed !== workspace.name) patch.name = trimmed;
		if (deleteWorktrees !== workspace.deleteWorktreesWhenDone) patch.deleteWorktreesWhenDone = deleteWorktrees;
		if (useGpu !== workspace.useGpu) patch.useGpu = useGpu;
		if (agentDefaults.defaultAgent !== workspace.defaultAgent || agentDefaults.defaultModel !== workspace.defaultModel || agentDefaults.defaultEffort !== workspace.defaultEffort) Object.assign(patch, agentDefaults);
		if (Object.keys(patch).length === 0) return onclose();
		saving = true;
		error = null;
		try {
			onsaved(await session.update(patch));
		} catch (err) {
			error = errorText(err);
		} finally {
			saving = false;
		}
	}

	async function move() {
		if (!moveTo) return;
		moving = true;
		error = null;
		try {
			const moved = await session.update({ runnerId: moveTo });
			moveTo = null;
			session.toast(`Moving to ${moved.runner?.name ?? "the new runner"}…`);
			onsaved(moved);
		} catch (err) {
			// `runner_offline` and `storage_required` come with a sentence that says what to do.
			error = errorText(err);
			moveTo = null;
		} finally {
			moving = false;
		}
	}

	async function archive() {
		archiving = true;
		try {
			await session.archive();
			confirmArchive = false;
			onarchived();
		} catch (err) {
			error = errorText(err);
			confirmArchive = false;
		} finally {
			archiving = false;
		}
	}
</script>

<Modal width={520} label="Workspace settings" onclose={() => !saving && onclose()}>
	<div class="contents" data-dialog="workspace-settings">
		<DialogHeader title="Workspace settings" gap={8} />
		<DialogBody class="gap-[12px] pb-[14px] pt-[8px]">
			{#if !canManage}
				<p class="m-0 text-[12px] leading-[1.5] text-fg-4">Organization owners and admins can change these.</p>
			{/if}
			<TextField
				label="Name"
				name="workspace-name"
				value={name}
				disabled={!canManage}
				class="!gap-[6px] [&_input]:!px-[11px] [&_input]:!py-[9px] [&_input]:!text-[13px] [&>span]:!rounded-[8px]"
				oninput={(value) => (name = value)}
				onenter={save}
			/>
			<div class="flex flex-col gap-[6px]">
				<Select label="Runner" full value={workspace.runner?.id ?? ""} options={runnerOptions} placeholder="No runner" disabled={!canManage || moving || stuck} onchange={(value) => (moveTo = value)} />
				<span class={["text-[11.5px] leading-[1.5]", runnerDown ? "text-amber" : "text-fg-5"]} data-move-note>{moveNote}</span>
				{#if workspace.status === "ready" && workspace.error}<span class="text-[11.5px] text-red" data-move-error>{workspace.error}</span>{/if}
			</div>
			<div class="flex flex-col gap-[6px] text-[12.5px] text-fg-3" role="group" aria-label="Default model for agents" data-default-agent>
				<span>Default model for agents</span>
				<div class="flex flex-wrap gap-[8px]">
					<Select
						label="Default model"
						hideLabel
						class="min-w-[180px] flex-1"
						value={modelValue(agentDefaults)}
						options={modelChoices}
						placeholder="No default · each person picks"
						disabled={!canManage}
						onchange={(value) => (agentDefaults = pickModel(catalog, value, agentDefaults.defaultEffort))}
					/>
					{#if effortChoices.length > 0}
						<Select label="Default effort" hideLabel class="w-[150px] max-w-full" value={agentDefaults.defaultEffort ?? ""} options={effortChoices} disabled={!canManage} onchange={(value) => (agentDefaults = { ...agentDefaults, defaultEffort: value || null })} />
					{/if}
				</div>
			</div>
			<ToggleRow
				title="Delete container worktrees when done"
				description="When its pull request is merged, or when you mark the container done. Checkouts with unpushed work are kept; branches stay on the remote."
				checked={deleteWorktrees}
				disabled={!canManage}
				onchange={(checked) => (deleteWorktrees = checked)}
			/>
			{#if workspace.runner?.gpu || workspace.useGpu}
				<ToggleRow
					title="Use the runner's GPU"
					description="Containers start with the GPU attached. Changing this restarts them."
					checked={useGpu}
					disabled={!canManage || !workspace.runner?.online}
					onchange={(checked) => (useGpu = checked)}
				/>
			{/if}
			{#if canManage}
				<DangerRow title="Archive workspace" description="Stops the runtime; files are kept for the retention period" actionLabel="Archive" onaction={() => (confirmArchive = true)} />
			{/if}
			{#if error}<Banner tone="red">{error}</Banner>{/if}
		</DialogBody>
		<DialogFooter>
			<Button variant="light" size="sm" class="!px-[14px]" loading={saving} onclick={save}>{canManage ? "Save" : "Done"}</Button>
		</DialogFooter>
	</div>
</Modal>

{#if moveTo}
	<ConfirmDialog
		title={`Move to ${moveTarget?.name ?? "another runner"}?`}
		body={runnerDown
			? `The current runner is offline, so the workspace is restored on the new runner from the copy that reached storage ${relativeTime(workspace.lastSyncedAt)}. Changes after that and commits that were not pushed are not in it. Repositories are cloned again and container worktrees come back from their pushed branches.`
			: "The workspace's files, repositories and container worktrees are copied straight from its current runner to the new one. Nobody can edit while that runs. If the copy fails, the workspace stays where it is."}
		confirmLabel="Move workspace"
		busy={moving}
		onconfirm={move}
		oncancel={() => (moveTo = null)}
	/>
{/if}

{#if confirmArchive}
	<ConfirmDialog
		title={`Archive "${workspace.name}"?`}
		body="The runtime stops and the workspace leaves the list. Its files are kept in storage for the organization's retention period."
		confirmLabel="Archive workspace"
		tone="danger"
		busy={archiving}
		onconfirm={archive}
		oncancel={() => (confirmArchive = false)}
	/>
{/if}
