<script lang="ts">
	/*
	 * The environment editor at the right of the Monitors page: one environment at a time (the select switches, "New"
	 * makes one, the menu renames it, makes it the default or deletes it), its variables as rows, "Add a variable",
	 * and who reads it. A secret's value is never shown again once it is saved; a variable drafts read that has no
	 * value yet is marked as waiting for a person.
	 */
	import type { MonitorEnvironment } from "@yard/shared/contract";
	import { Button, ChangedFilesNotice, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EnvVarList, Icon, IconButton, Menu, MenuDivider, MenuItem, Modal, Select, TextField } from "@yard/shared/ui";
	import { changedFiles } from "./changed.ts";
	import type { ChecksState } from "./checks.svelte.ts";
	import { plural } from "@yard/shared";
	import LinkedFilesPanel from "@yard/web/lib/monitors/LinkedFilesPanel.svelte";

	interface Props {
		checks: ChecksState;
		canEdit: boolean;
		toast: (text: string, tone?: "error") => void;
		/** "New": the dialog that names a new environment. */
		onnew: () => void;
		/** "Ask the agent to check" on an environment whose linked files changed. */
		onask?: (env: MonitorEnvironment) => void;
	}

	let { checks, canEdit, toast, onnew, onask }: Props = $props();

	const store = $derived(checks.store);
	const environments = $derived(checks.environments);
	const env = $derived(checks.environment);
	const listed = $derived(env ? checks.variables(env) : { vars: [], needs: {} });
	const used = $derived(env ? checks.usedBy(env) : { checks: 0, drafts: 0 });
	const others = $derived(environments.filter((other) => other.id !== env?.id));

	let menuAnchor = $state<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element
	let renaming = $state<string | null>(null); // ui-state: the rename field's draft
	let renameBusy = $state(false); // ui-state: the rename request is under way
	let doomed = $state.raw<MonitorEnvironment | null>(null); // ui-state: the delete confirmation is open for this environment

	const attempt = async (work: Promise<unknown>) => {
		try {
			await work;
			return true;
		} catch (err) {
			toast((err as Error).message || "That did not work.", "error");
			return false;
		}
	};

	async function rename() {
		const name = renaming?.trim();
		if (!env || !name || renameBusy) return;
		renameBusy = true;
		if (name === env.name || (await attempt(store.renameEnvironment(env.id, name)))) renaming = null;
		renameBusy = false;
	}
</script>

<div class="flex min-w-0 flex-col gap-4" data-environment-editor data-monitors-environments>
	<div class="flex flex-col gap-1">
		<h2 class="m-0 text-h3 font-bold">Environment</h2>
		<p class="m-0 text-small text-fg-muted">Values the checks read as <code class="font-mono">{"{{env.NAME}}"}</code>. The same checks run against another environment by switching it.</p>
	</div>

	{#if !store.loaded.has("environments")}
		<p class="m-0 text-small text-fg-muted" role="status">Loading the environments.</p>
	{:else if store.errors.environments}
		<p class="m-0 text-small text-danger-text" role="alert">The environments could not be read: {store.errors.environments}</p>
	{:else if !env}
		<div class="flex flex-col items-start gap-3 rounded-control bg-bg-subtle p-3" data-environment-none>
			<p class="m-0 text-small text-fg-muted">No environment yet. One holds the address and the test sign-in your checks use, so the same checks can run against production and staging.</p>
			{#if canEdit}<Button variant="secondary" size="sm" onclick={onnew}><Icon name="plus" size={16} class="text-fg-muted" />New environment</Button>{/if}
		</div>
	{:else}
		<div class="flex min-w-0 items-center gap-2">
			<Select value={env.id} options={environments.map((item) => ({ value: item.id, label: item.name, hint: item.isDefault ? "Default" : undefined }))} label="Environment" hideLabel size="sm" class="min-w-0 flex-1 [&>button]:!h-9" full onchange={(id) => (checks.environmentId = id)} />
			{#if canEdit}
				<Button variant="secondary" onclick={onnew}><Icon name="plus" size={16} class="text-fg-muted" />New</Button>
				<span class="flex flex-none" data-environment-menu><IconButton label="Rename or delete {env.name}" size={36} onclick={(event) => (menuAnchor = menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="ellipsis" size={16} /></IconButton></span>
			{/if}
		</div>

		<div class="flex min-w-0 flex-col gap-3" data-environment={env.name}>
			<EnvVarList
				vars={listed.vars}
				needs={listed.needs}
				panel
				label={env.name}
				editable={canEdit}
				onset={(name, value, secret) => void attempt(store.setVar(env.id, name, value, secret))}
				ondelete={(name) => void (env.vars.some((v) => v.name === name) ? attempt(store.deleteVar(env.id, name)) : toast(`${name} is not in ${env.name} yet: the drafts that read it name it. Give it a value, or change the drafts.`))}
			/>
			{#if env.changedCount > 0}
				<ChangedFilesNotice count={env.changedCount} variant="page" files={changedFiles(env.sources)} {canEdit} onask={() => onask?.(env)} onconfirm={() => void attempt(store.confirmSources("environment", env.id))} />
			{/if}
		</div>

		<p class="m-0 rounded-control bg-bg-subtle p-3 text-small text-fg-muted" data-environment-used>
			{used.checks || used.drafts ? `Used by ${plural(used.checks, "check")} and ${plural(used.drafts, "draft")}.` : "No check uses it yet."}
			{#if others.length}
				Other environments:
				{#each others as other, i (other.id)}{i ? ", " : ""}<button type="button" class="min-h-6 rounded-control border-none bg-transparent p-0 text-small text-accent-text underline" data-environment-other={other.name} onclick={() => (checks.environmentId = other.id)}>{other.name}</button>{/each}.
			{/if}
		</p>

		<!-- The files it was written from, when it has any: a change to one of them is what the notice above is about. -->
		{#if env.sources.length}
			<LinkedFilesPanel {store} kind="environment" id={env.id} sources={env.sources} {canEdit} {toast} />
		{/if}
	{/if}
</div>

{#if menuAnchor && env}
	{@const current = env}
	<Menu anchor={menuAnchor} placement="bottom-end" width={220} label="Environment {current.name}" onclose={() => (menuAnchor = null)}>
		<MenuItem onselect={() => ((menuAnchor = null), (renaming = current.name))}><span data-environment-action="rename">Rename</span></MenuItem>
		<MenuItem disabled={current.isDefault} onselect={() => ((menuAnchor = null), void attempt(store.makeDefault(current.id)))}><span data-environment-action="default">{current.isDefault ? "Is the default" : "Make default"}</span></MenuItem>
		<MenuDivider />
		<MenuItem tone="danger" onselect={() => ((menuAnchor = null), (doomed = current))}><span data-environment-action="delete">Delete…</span></MenuItem>
	</Menu>
{/if}

{#if renaming !== null && env}
	<Modal width={460} label="Rename environment" sheet onclose={() => (renaming = null)} data-monitor-dialog="rename-environment">
		<DialogHeader title={`Rename "${env.name}"`} description="Checks keep using it under its new name." />
		<DialogBody>
			<TextField label="Name" value={renaming} mono autofocus oninput={(v) => (renaming = v)} onenter={() => void rename()} />
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => (renaming = null)}>Cancel</Button>
			<Button variant="primary" loading={renameBusy} disabled={!renaming.trim()} onclick={() => void rename()}>Rename</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if doomed}
	{@const gone = doomed}
	{@const readers = checks.usedBy(gone)}
	<ConfirmDialog
		title={`Delete "${gone.name}"?`}
		body={`Its variables go with it.${readers.checks ? ` ${readers.checks === 1 ? "1 check runs" : `${readers.checks} checks run`} in it and will run ${gone.isDefault ? "without an environment" : "in the default one"}.` : ""}`}
		confirmLabel="Delete environment"
		tone="danger"
		onconfirm={() => {
			// Read before the dialog goes: `gone` leaves with `doomed`.
			const id = gone.id;
			doomed = null;
			if (checks.environmentId === id) checks.environmentId = null;
			void attempt(store.deleteEnvironment(id));
		}}
		oncancel={() => (doomed = null)}
	/>
{/if}
