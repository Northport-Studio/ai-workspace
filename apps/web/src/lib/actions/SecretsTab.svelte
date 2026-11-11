<script lang="ts">
	/*
	 * Secrets on the Actions page: the table of the workspace's action secrets with ⋯ (Set value…, Delete…), and the Add a
	 * secret dialog: name, value (masked, with reveal), where it is available (all actions, chosen actions, one step) and,
	 * for one an agent asked for, by whom. Values are never shown again.
	 */
	import { untrack } from "svelte";
	import { ActionSecretsTable, Banner, Button, Checkbox, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, Icon, IconButton, Menu, MenuItem, Modal, Segmented, Select, Spinner, TextField } from "@yard/shared/ui";
	import type { ActionSecretScope } from "@yard/shared/contract";
	import type { ActionSecretsState } from "./secrets.svelte.ts";

	interface Props {
		secrets: ActionSecretsState;
		/** "see the chat" of a secret an agent asked for. */
		chatHref?: (chatId: string) => string;
	}

	let { secrets, chatHref }: Props = $props();

	$effect(() => untrack(() => void secrets.load()));

	const draft = $derived(secrets.draft);
	const SCOPES = [
		{ value: "workspace", label: "All actions" },
		{ value: "actions", label: "Chosen actions" },
		{ value: "step", label: "One step" },
	];
</script>

<div class="flex min-w-0 flex-col gap-4" data-actions-secrets>
	<div class="flex min-w-0 flex-wrap items-center gap-3">
		<p class="m-0 min-w-0 flex-1 text-body text-fg-muted">Secrets actions use. Values are never shown again: scripts get them as environment variables; agents and logs only ever see the name.</p>
		<Button variant="primary" size="sm" disabled={!secrets.canEdit} title={secrets.canEdit ? undefined : "Viewers cannot add secrets."} onclick={() => secrets.add()}><Icon name="plus" size={14} /><span data-secrets-add>Add a secret</span></Button>
	</div>

	{#if secrets.error && !secrets.secrets.length}
		<Banner tone="red">The secrets could not be read: {secrets.error}</Banner>
	{:else if !secrets.loaded}
		<div class="flex justify-center py-6"><Spinner size={14} /></div>
	{:else if !secrets.secrets.length}
		<EmptyState title="No secrets yet"><span data-secrets-empty>Add a password or a key a script needs, or let an agent name one while it drafts an action: it shows here as Needs a value.</span></EmptyState>
	{:else}
		<ActionSecretsTable secrets={secrets.rows} open={secrets.menu?.id ?? null} onmenu={(id, anchor) => secrets.openMenu(id, anchor)} />
	{/if}
</div>

{#if secrets.menu}
	{@const id = secrets.menu.id}
	<Menu anchor={secrets.menu.anchor} placement="bottom-end" width={200} label="Secret" onclose={() => (secrets.menu = null)}>
		<MenuItem disabled={!secrets.canEdit} onselect={() => secrets.setValue(id)}>Set value…</MenuItem>
		<MenuItem tone="danger" disabled={!secrets.canEdit} onselect={() => secrets.askDelete(id)}>Delete…</MenuItem>
	</Menu>
{/if}

{#if secrets.doomed}
	<ConfirmDialog
		title={`Delete ${secrets.doomed.name}?`}
		body={secrets.doomed.usedBy.length ? `${secrets.doomed.usedBy.map((use) => use.title).join(", ")} use it: their next runs fail at the step that needs it until it is added again.` : "Nothing uses it now. Its value is deleted for good."}
		confirmLabel="Delete secret"
		tone="danger"
		busy={secrets.deleting}
		onconfirm={() => void secrets.remove()}
		oncancel={() => (secrets.doomed = null)}
		data-dialog="delete-action-secret"
	/>
{/if}

{#if draft}
	<Modal label={draft.id ? "Set a secret's value" : "Add a secret"} width={540} sheet onclose={() => !secrets.saving && (secrets.draft = null)} data-dialog="action-secret">
		<DialogHeader title={draft.id ? `Set ${draft.name}` : "Add a secret"} />
		<DialogBody>
			<div class="flex min-w-0 flex-col gap-4">
				<TextField label="Name" mono value={draft.name} disabled={draft.id !== null} placeholder="ITCH_API_KEY" autofocus={draft.id === null} oninput={(v) => secrets.update({ name: v.toUpperCase().replace(/[^A-Z0-9_]/g, "_") })} data={{ "data-secret-name": "" }} />
				<div class="flex min-w-0 flex-col gap-1.5">
					<span class="text-body font-semibold">Value</span>
					<div class="flex min-w-0 items-center gap-2">
						<TextField type={draft.reveal ? "text" : "password"} mono ariaLabel="Value" autocomplete="new-password" value={draft.value} autofocus={draft.id !== null} placeholder={draft.id ? "The new value" : "Leave empty to only name it"} oninput={(v) => secrets.update({ value: v })} class="min-w-0 flex-1" data={{ "data-secret-value": "" }} />
						<IconButton label={draft.reveal ? "Hide the value" : "Show the value"} toggle active={draft.reveal} onclick={() => secrets.update({ reveal: !draft.reveal })}><Icon name={draft.reveal ? "eye-off" : "eye"} size={16} /></IconButton>
					</div>
					<span class="text-small text-fg-muted">Stored encrypted. Scripts get it as an environment variable; agents and logs only ever see the name.</span>
				</div>
				<div class="flex min-w-0 flex-col gap-1.5">
					<span class="text-body font-semibold">Available to</span>
					<Segmented role="radio" label="Available to" items={SCOPES} value={draft.scope} onchange={(v) => secrets.update({ scope: v as ActionSecretScope })} class="self-start max-w-full" />
					{#if draft.scope === "actions"}
						<div class="flex max-h-48 min-w-0 flex-col gap-1 overflow-y-auto rounded-control border border-line p-2" data-secret-actions>
							{#each secrets.actions as action (action.id)}
								<label class="flex min-w-0 items-center gap-2 text-body"><Checkbox checked={draft.actionIds.includes(action.id)} label={action.title} onchange={(on) => secrets.toggleAction(action.id, on)} /><span class="min-w-0 truncate">{action.title}</span></label>
							{:else}
								<span class="text-small text-fg-muted">No actions yet.</span>
							{/each}
						</div>
					{:else if draft.scope === "step"}
						<div class="flex min-w-0 flex-wrap gap-2">
							<Select label="Action" hideLabel placeholder="Pick an action" value={draft.stepAction} options={secrets.actions.map((action) => ({ value: action.id, label: action.title }))} onchange={(v) => secrets.update({ stepAction: v, stepId: "" })} class="min-w-0 flex-1" />
							<Select label="Step" hideLabel placeholder={draft.stepAction ? "Pick a step" : "Pick an action first"} disabled={!draft.stepAction} value={draft.stepId} options={secrets.steps} onchange={(v) => secrets.update({ stepId: v })} class="min-w-0 flex-1" />
						</div>
					{/if}
				</div>
				{#if draft.askedBy}
					{@const asked = draft.askedBy}
					<div class="flex min-w-0 flex-col gap-1.5" data-secret-asked-by>
						<span class="text-body font-semibold">Asked for by</span>
						<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-body"><Icon name="user" size={14} class="flex-none" />An agent, while drafting “{asked.title}”{#if chatHref} · <a class="text-fg underline" href={chatHref(asked.chatId)}>see the chat</a>{/if}</span>
					</div>
				{/if}
				{#if secrets.saveError}<Banner tone="red">{secrets.saveError}</Banner>{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			{#if secrets.problem && (draft.name || draft.value)}<span class="mr-auto min-w-0 text-small text-fg-muted">{secrets.problem}</span>{/if}
			<Button variant="secondary" size="md" disabled={secrets.saving} onclick={() => (secrets.draft = null)}>Cancel</Button>
			<Button variant="primary" size="md" loading={secrets.saving} disabled={!!secrets.problem} onclick={() => void secrets.save()}><span data-secret-save>Save secret</span></Button>
		</DialogFooter>
	</Modal>
{/if}
