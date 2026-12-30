<script lang="ts">
	import type { LoginVaultEntry, SecretNameView } from "@yard/shared/contract";
	import LoginsCard from "#lib/vault/LoginsCard.svelte";
	import SecretsCard from "#lib/vault/SecretsCard.svelte";
	import type { LoginForm, SecretForm } from "#lib/vault/vault.svelte.ts";

	let { kind = "SecretsCard", state: mode = "list" }: { kind?: string; state?: string } = $props();

	const now = Date.parse("2026-10-09T12:00:00Z");
	const at = (days: number) => new Date(now + days * 86_400_000).toISOString();

	const logins: LoginVaultEntry[] = [
		{ id: "lgn_shop", projectId: null, domain: "admin.shop.example", label: "Shop admin", state: "ok", hasSession: true, expiresAt: at(12), lastLoginAt: at(-2), retainDays: 30, usedBy: ["obj_orders", "obj_refunds"], createdAt: at(-60) },
		{ id: "lgn_crm", projectId: "prj_shop", domain: "crm.example", label: null, state: "expired", hasSession: true, expiresAt: at(-1), lastLoginAt: at(-31), retainDays: 30, usedBy: ["obj_leads"], createdAt: at(-90) },
		{ id: "lgn_bank", projectId: null, domain: "bank.example", label: "Payouts", state: "needs_login", hasSession: false, expiresAt: null, lastLoginAt: null, retainDays: 30, usedBy: [], createdAt: at(-1) },
	];
	const secrets: SecretNameView[] = [
		{ id: "sec_stripe", name: "STRIPE_KEY", projectId: null, visibility: "owners", state: "set", requestedByAgentId: null, requestedAt: null, useCount: 14, lastUsedAt: at(-1), createdAt: at(-80) },
		{ id: "sec_slack", name: "SLACK_WEBHOOK", projectId: null, visibility: "members", state: "set", requestedByAgentId: null, requestedAt: null, useCount: 0, lastUsedAt: null, createdAt: at(-10) },
		{ id: "sec_maps", name: "MAPS_TOKEN", projectId: null, visibility: "owners", state: "requested", requestedByAgentId: "agt_builder", requestedAt: at(-1), useCount: 0, lastUsedAt: null, createdAt: at(-1) },
	];

	let loginForm = $state<LoginForm | null>(null); // ui-state: the story's own new-login form
	let secretForm = $state<SecretForm | null>(null); // ui-state: the story's own secret form
	$effect(() => {
		loginForm = mode === "form" ? { domain: "portal.example", label: "Supplier portal" } : null;
		secretForm = mode === "form" ? { id: null, name: "GITHUB_TOKEN", value: "", visibility: "owners" } : null;
	});
	const noop = () => {};
</script>

<div style="width: 100%; min-width: 0; display: flex; flex-direction: column; gap: 12px">
	{#if kind === "LoginsCard"}
		<LoginsCard
			logins={mode === "empty" ? [] : logins}
			form={loginForm}
			projectNames={{ prj_shop: "Shop" }}
			onopen={() => (loginForm = { domain: "", label: "" })}
			onedit={(patch) => loginForm && (loginForm = { ...loginForm, ...patch })}
			onadd={noop}
			onclose={() => (loginForm = null)}
			onremove={noop}
		/>
	{:else}
		<SecretsCard
			secrets={mode === "empty" ? [] : secrets}
			canManage={mode !== "member"}
			form={secretForm}
			onopen={(s) => (secretForm = { id: s?.id ?? null, name: s?.name ?? "", value: "", visibility: s?.visibility ?? "owners" })}
			onedit={(patch) => secretForm && (secretForm = { ...secretForm, ...patch })}
			onsave={noop}
			onclose={() => (secretForm = null)}
			onvisibility={noop}
		/>
	{/if}
</div>
