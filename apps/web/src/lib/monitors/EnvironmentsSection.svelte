<script lang="ts">
	import type { MonitorEnvironment } from "@yard/shared/contract";
	import { Button, ChangedFilesNotice, ConfirmDialog, EmptyState, EnvVarList, Status } from "@yard/shared/ui";
	import { changedFiles } from "./changed.ts";
	import LinkedFilesPanel from "./LinkedFilesPanel.svelte";
	import type { WorkspaceMonitors } from "./store.svelte.ts";

	interface Props {
		store: WorkspaceMonitors;
		canEdit: boolean;
		toast: (text: string, tone?: "error") => void;
		/** "Ask the agent to check" on an environment whose linked files changed. */
		onask?: (env: MonitorEnvironment) => void;
	}

	let { store, canEdit, toast, onask }: Props = $props();

	// A draft is on its board (or in its project) until it is turned on or merged: this lists the ones flows can run in.
	const environments = $derived(store.environments.filter((env) => env.liveAt && !env.containerId));
	let doomed = $state.raw<MonitorEnvironment | null>(null);
	const usedBy = (id: string) => store.flows.filter((f) => f.environmentId === id).length;
	const attempt = async (work: Promise<unknown>) => {
		try {
			await work;
		} catch (err) {
			toast((err as Error).message || "That did not work.", "error");
		}
	};
</script>

<div class="flex flex-col gap-8 p-4" data-monitors-environments>
	{#if !store.loaded.has("environments")}
		<p class="m-0 text-body text-fg-muted">Loading environments…</p>
	{:else if store.errors.environments}
		<p class="m-0 text-body text-danger-text" role="alert">The environments could not be read: {store.errors.environments}</p>
	{:else if environments.length === 0}
		<EmptyState title="No environments yet">
			An environment holds the values a flow's steps name, such as <code class="font-mono">{"{{env.HOST}}"}</code> and a test password, so one flow can check production and staging. Secrets are sealed and never shown again.
		</EmptyState>
	{:else}
		{#each environments as env (env.id)}
			{@const count = usedBy(env.id)}
			<section class="flex flex-col gap-3" data-environment={env.name}>
				<div class="flex flex-wrap items-center gap-3">
					<h2 class="m-0 font-mono text-body font-semibold">{env.name}</h2>
					{#if env.isDefault}<Status label="Default" tone="ok" icon="check" />{/if}
					<span class="text-small text-fg-muted">{count ? `Used by ${count} ${count === 1 ? "flow" : "flows"}` : "No flow uses it"}</span>
					{#if canEdit}
						<span class="ml-auto flex gap-2">
							{#if !env.isDefault}<Button variant="ghost" size="sm" onclick={() => attempt(store.makeDefault(env.id))}>Make default</Button>{/if}
							<Button variant="ghost" size="sm" onclick={() => (doomed = env)}>Delete…</Button>
						</span>
					{/if}
				</div>
				<EnvVarList vars={env.vars} label={env.name} editable={canEdit} onset={(name, value, secret) => attempt(store.setVar(env.id, name, value, secret))} ondelete={(name) => attempt(store.deleteVar(env.id, name))} />
				{#if env.changedCount > 0}
					<ChangedFilesNotice count={env.changedCount} variant="page" files={changedFiles(env.sources)} {canEdit} onask={() => onask?.(env)} onconfirm={() => attempt(store.confirmSources("environment", env.id))} />
				{/if}
				<LinkedFilesPanel {store} kind="environment" id={env.id} sources={env.sources} {canEdit} {toast} />
			</section>
		{/each}
	{/if}
</div>

{#if doomed}
	{@const env = doomed}
	<ConfirmDialog
		title={`Delete "${env.name}"?`}
		body={`Its variables go with it.${usedBy(env.id) ? ` ${usedBy(env.id)} ${usedBy(env.id) === 1 ? "flow runs" : "flows run"} in it and will run without an environment.` : ""}`}
		confirmLabel="Delete environment"
		tone="danger"
		onconfirm={() => {
			// Read before the dialog goes: `env` is gone with `doomed`.
			const id = env.id;
			doomed = null;
			void attempt(store.deleteEnvironment(id));
		}}
		oncancel={() => (doomed = null)}
	/>
{/if}
