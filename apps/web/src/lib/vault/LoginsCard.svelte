<!--
	The login vault (A65, DM39) as a Pane card: the org's sign-ins automations use by `lgn_` id, whether a session is
	stored and how long it has left, which automations use each, adding or removing one, and Re-login (a new session,
	sealed in the browser) where the page passes its form. No session is ever shown: the API returns none. Stateless:
	Secrets settings and Automations → Integrations pass `VaultNamesState`'s logins and forms.
-->
<script lang="ts">
	import type { LoginVaultEntry } from "@yard/shared/contract";
	import { plural } from "@yard/shared";
	import { Badge, Button, EmptyState, Icon, IconButton, TextField } from "@yard/shared/ui";
	import type { LoginForm } from "./vault.svelte.ts";
	import { loginExpiry, type ReloginForm } from "./login-session.ts";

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
		/** The card's title ("Logins and cookies"). */
		title?: string;
		/** The clock "29 days left" is read against. */
		now?: number;
		/** What uses a login, by automation id ("nightly-asset-check.flow"); a count without it. */
		usedByName?: (id: string) => string | null;
		/** Re-login: shown on each row when the page handles it. */
		relogin?: ReloginForm | null;
		reloginError?: string | null;
		onrelogin?: (id: string) => void;
		oneditrelogin?: (patch: Partial<Omit<ReloginForm, "id">>) => void;
		onsaverelogin?: () => void;
		oncloserelogin?: () => void;
	}

	let p: Props = $props();

	const STATE: Record<LoginVaultEntry["state"], { label: string; tone: "success" | "warning" | "outline" }> = {
		ok: { label: "Signed in", tone: "success" },
		expired: { label: "Expired", tone: "warning" },
		needs_login: { label: "Needs sign-in", tone: "outline" },
	};
	const TONE = { default: "p-c3", warning: "p-t-warning", danger: "p-t-danger" } as const;
	function usedBy(l: LoginVaultEntry): string {
		if (!l.usedBy.length) return "unused";
		const names = p.usedByName ? l.usedBy.map((id) => p.usedByName!(id)).filter((n): n is string => !!n) : [];
		if (!names.length) return `used by ${plural(l.usedBy.length, "automation")}`;
		return `used by ${names[0]}${l.usedBy.length > 1 ? ` +${l.usedBy.length - 1}` : ""}`;
	}
</script>

<div class="p-card" data-vault-logins>
	<div class="p-card-head">
		<Icon name="log-in" class="p-i" /><span class="p-h4">{p.title ?? "Logins"}</span><span class="p-c3">{plural(p.logins.length, "sign-in")}</span>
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
				{@const left = loginExpiry(l, p.now)}
				<div class="p-row tall" data-login-row={l.id}>
					<Icon name="globe" class="p-i" />
					<span class="p-row-main">
						<span class="p-row-title">{l.label ?? l.domain}</span>
						<span class="p-row-sub">{l.domain}{l.projectId ? ` · ${p.projectNames?.[l.projectId] ?? "one project"}` : " · whole org"} · {usedBy(l)}</span>
					</span>
					<span class="p-row-meta {TONE[left.tone]}" data-login-expiry>{left.text}</span>
					{#if p.onrelogin}
						<Button size="sm" disabled={p.busy === l.id || p.relogin?.id === l.id} onclick={() => p.onrelogin?.(l.id)} data-login-relogin>Re-login</Button>
					{:else}
						<Badge tone={state.tone}>{state.label}</Badge>
					{/if}
					<IconButton label="Remove login" variant="danger" disabled={p.busy === l.id} onclick={() => p.onremove(l.id)}><Icon name="trash-2" size={14} /></IconButton>
				</div>
				{#if p.relogin?.id === l.id}
					<form
						class="p-card-body p-vstack relogin"
						data-relogin-form
						onsubmit={(e) => {
							e.preventDefault();
							p.onsaverelogin?.();
						}}
					>
						<div class="p-hstack fields">
							<div class="grow"><TextField value={p.relogin.username} label="User name" size="sm" autocomplete="off" oninput={(username) => p.oneditrelogin?.({ username })} /></div>
							<div class="grow"><TextField value={p.relogin.password} label="Password" type="password" size="sm" autocomplete="new-password" oninput={(password) => p.oneditrelogin?.({ password })} /></div>
						</div>
						<label class="p-field">
							<span class="p-field-label">Cookies <span class="p-c3">· optional</span></span>
							<textarea class="p-input mono" rows="3" placeholder={'{ "cookies": [ … ] } from a signed-in browser'} value={p.relogin.cookies} oninput={(e) => p.oneditrelogin?.({ cookies: e.currentTarget.value })}></textarea>
						</label>
						<span class="p-field-hint">Sealed to the vault in this browser; nothing here can read it back. A run gets the cookies, never the password.</span>
						{#if p.reloginError}<span class="p-field-error"><Icon name="circle-alert" class="p-i" />{p.reloginError}</span>{/if}
						<div class="p-hstack">
							<Button type="submit" size="sm" variant="primary" loading={p.busy === l.id}>Save session</Button>
							<Button size="sm" variant="ghost" onclick={() => p.oncloserelogin?.()}>Cancel</Button>
						</div>
					</form>
				{/if}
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
	.relogin textarea {
		height: auto;
		padding: 6px 8px;
		resize: vertical;
	}
	/* A phone: the two fields stack. */
	@media (max-width: 639px) {
		.fields {
			flex-direction: column;
			align-items: stretch;
		}
	}
</style>
