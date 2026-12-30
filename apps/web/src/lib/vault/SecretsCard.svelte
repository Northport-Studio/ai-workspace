<!--
	Named secrets (A65, DM38) as a Pane card: the names flows list (`secrets: [STRIPE_KEY]`), whether a value is set or
	an agent asked for one, who sees the name, and how often it is used. A value is typed once into a password field,
	sealed in the browser, and never shown again. Stateless: Secrets settings passes `VaultNamesState`'s names and form.
-->
<script lang="ts">
	import type { SecretNameView } from "@yard/shared/contract";
	import { plural } from "@yard/shared";
	import { Badge, Button, EmptyState, Icon, IconButton, Segmented, TextField } from "@yard/shared/ui";
	import type { SecretForm } from "./vault.svelte.ts";

	interface Props {
		secrets: readonly SecretNameView[];
		loading?: boolean;
		/** Org admins name secrets and enter values; members only read the names shared with them. */
		canManage: boolean;
		form: SecretForm | null;
		formError?: string | null;
		busy?: string | null;
		onopen: (existing?: SecretNameView) => void;
		onedit: (patch: Partial<SecretForm>) => void;
		onsave: () => void;
		onclose: () => void;
		onvisibility: (id: string, visibility: SecretNameView["visibility"]) => void;
	}

	let p: Props = $props();

	const STATE: Record<SecretNameView["state"], { label: string; tone: "success" | "warning" | "outline" }> = {
		set: { label: "Set", tone: "success" },
		requested: { label: "Requested", tone: "warning" },
		missing: { label: "No value", tone: "outline" },
	};
	const VISIBILITY = [
		{ value: "owners", label: "Admins" },
		{ value: "members", label: "Members" },
	];
	const used = (s: SecretNameView) => (s.useCount ? `used ${plural(s.useCount, "time")}` : "not used yet");
</script>

<div class="p-card" data-vault-secrets>
	<div class="p-card-head">
		<Icon name="key-round" class="p-i" /><span class="p-h4">Named secrets</span><span class="p-c3">{plural(p.secrets.length, "name")}</span>
		{#if p.canManage && !p.form}<Button size="sm" icon="plus" onclick={() => p.onopen()}>Add secret</Button>{/if}
	</div>
	{#if p.form}
		{@const f = p.form}
		<div class="p-card-body p-vstack" data-secret-form>
			<div class="p-hstack fields">
				<div class="grow"><TextField value={f.name} label="Name" size="sm" mono placeholder="STRIPE_KEY" readonly={!!f.id} oninput={(name) => p.onedit({ name })} /></div>
				<div class="grow"><TextField value={f.value} label="Value" size="sm" type="password" autocomplete="off" placeholder={f.id ? "The new value" : "Paste the value"} oninput={(value) => p.onedit({ value })} onenter={p.onsave} /></div>
			</div>
			{#if !f.id}
				<div class="p-hstack"><span class="p-label">Who sees the name</span><Segmented items={VISIBILITY} value={f.visibility} onchange={(v) => p.onedit({ visibility: v as SecretForm["visibility"] })} size="sm" role="radio" label="Who sees the name" /></div>
			{/if}
			<span class="p-field-hint">Sealed in your browser to the org vault: Yard stores it sealed and cannot open it, and it is never shown again. Flows name it, never hold it.</span>
			{#if p.formError}<span class="p-field-error"><Icon name="circle-alert" class="p-i" />{p.formError}</span>{/if}
			<div class="p-hstack">
				<Button size="sm" variant="primary" icon="lock" disabled={!f.name || !f.value} loading={p.busy === "secret"} onclick={p.onsave}>{f.id ? "Set value" : "Store secret"}</Button>
				<Button size="sm" variant="ghost" onclick={p.onclose}>Cancel</Button>
			</div>
		</div>
	{/if}
	{#if p.loading}
		<div class="p-card-body p-c3">Loading secrets…</div>
	{:else if !p.secrets.length && !p.form}
		<EmptyState title="No named secrets" icon="key-round">A flow lists the secrets it needs by name. An agent that needs one asks for it here, and an admin enters the value.</EmptyState>
	{:else if p.secrets.length}
		<div class="p-list lined">
			{#each p.secrets as s (s.id)}
				{@const state = STATE[s.state]}
				<div class="p-row tall" data-secret-row={s.id}>
					<Icon name="lock" class="p-i" />
					<span class="p-row-main">
						<span class="p-row-title p-mono">{s.name}</span>
						<span class="p-row-sub">{s.projectId ? "one project" : "whole org"} · {s.visibility === "members" ? "members see the name" : "admins only"} · {used(s)}</span>
					</span>
					<Badge tone={state.tone}>{state.label}</Badge>
					{#if p.canManage}
						<Button size="sm" variant={s.state === "set" ? "ghost" : "secondary"} onclick={() => p.onopen(s)}>{s.state === "set" ? "Replace" : "Enter value"}</Button>
						<IconButton label={s.visibility === "members" ? "Show to admins only" : "Show the name to members"} disabled={p.busy === s.id} onclick={() => p.onvisibility(s.id, s.visibility === "members" ? "owners" : "members")}><Icon name={s.visibility === "members" ? "users" : "shield"} size={14} /></IconButton>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.fields {
		align-items: flex-start;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
</style>
