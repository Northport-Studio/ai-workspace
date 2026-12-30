<!--
	The login vault (A65, DM39) as a Pane card: the org's sign-ins automations use by `lgn_` id, whether a session is
	stored and when it expires, which automations use each, and adding or removing one. No session is ever shown: the
	API returns none. Stateless: Secrets settings passes `VaultNamesState`'s logins and form.
-->
<script lang="ts">
	import type { LoginVaultEntry } from "@yard/shared/contract";
	import { plural } from "@yard/shared";
	import { Badge, Button, EmptyState, Icon, IconButton, TextField } from "@yard/shared/ui";
	import type { LoginForm } from "./vault.svelte.ts";

	interface Props {
		logins: readonly LoginVaultEntry[];
		loading?: boolean;
		form: LoginForm | null;
		formError?: string | null;
		busy?: string | null;
		/** Project names by id, for a project's own login. */
		projectNames?: Record<string, string>;
		onopen: () => void;
		onedit: (patch: Partial<LoginForm>) => void;
		onadd: () => void;
		onclose: () => void;
		onremove: (id: string) => void;
	}

	let p: Props = $props();

	const STATE: Record<LoginVaultEntry["state"], { label: string; tone: "success" | "warning" | "outline" }> = {
		ok: { label: "Signed in", tone: "success" },
		expired: { label: "Expired", tone: "warning" },
		needs_login: { label: "Needs sign-in", tone: "outline" },
	};
	const expiry = (l: LoginVaultEntry) => (l.expiresAt ? `expires ${new Date(l.expiresAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : null);
</script>

<div class="p-card" data-vault-logins>
	<div class="p-card-head">
		<Icon name="log-in" class="p-i" /><span class="p-h4">Logins</span><span class="p-c3">{plural(p.logins.length, "sign-in")}</span>
		{#if !p.form}<Button size="sm" icon="plus" onclick={p.onopen}>Add login</Button>{/if}
	</div>
	{#if p.form}
		<div class="p-card-body p-vstack" data-login-form>
			<div class="p-hstack fields">
				<div class="grow"><TextField value={p.form.domain} label="Domain" size="sm" mono placeholder="app.example.com" oninput={(domain) => p.onedit({ domain })} onenter={p.onadd} /></div>
				<div class="grow"><TextField value={p.form.label} label="Label" size="sm" placeholder="Billing admin" hint="Optional" oninput={(label) => p.onedit({ label })} onenter={p.onadd} /></div>
			</div>
			<span class="p-field-hint">Automations name it by its id (<span class="p-mono">logins: [lgn_…]</span> in flow.yaml). The session is stored, sealed to the vault, at its first sign-in.</span>
			{#if p.formError}<span class="p-field-error"><Icon name="circle-alert" class="p-i" />{p.formError}</span>{/if}
			<div class="p-hstack">
				<Button size="sm" variant="primary" disabled={!p.form.domain.trim()} loading={p.busy === "login"} onclick={p.onadd}>Add login</Button>
				<Button size="sm" variant="ghost" onclick={p.onclose}>Cancel</Button>
			</div>
		</div>
	{/if}
	{#if p.loading}
		<div class="p-card-body p-c3">Loading logins…</div>
	{:else if !p.logins.length && !p.form}
		<EmptyState title="No logins" icon="log-in">A login lets an automation's browser or HTTP step act signed in to another site, without its password in a flow.</EmptyState>
	{:else if p.logins.length}
		<div class="p-list lined">
			{#each p.logins as l (l.id)}
				{@const state = STATE[l.state]}
				<div class="p-row tall" data-login-row={l.id}>
					<Icon name="globe" class="p-i" />
					<span class="p-row-main">
						<span class="p-row-title">{l.label ?? l.domain}</span>
						<span class="p-row-sub"><span class="p-mono">{l.id}</span> · {l.domain}{l.projectId ? ` · ${p.projectNames?.[l.projectId] ?? "one project"}` : " · whole org"}{expiry(l) ? ` · ${expiry(l)}` : ""}</span>
					</span>
					<span class="p-row-meta">{l.usedBy.length ? `used by ${plural(l.usedBy.length, "automation")}` : "unused"}</span>
					<Badge tone={state.tone}>{state.label}</Badge>
					<IconButton label="Remove login" variant="danger" disabled={p.busy === l.id} onclick={() => p.onremove(l.id)}><Icon name="trash-2" size={14} /></IconButton>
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
