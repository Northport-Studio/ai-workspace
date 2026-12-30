<script lang="ts">
	/*
	 * "Access to org resources" (plan O5): machines (the one it runs on is always ticked), the caller's own agent
	 * accounts (nobody grants another person's), and the org's secrets by name only. Stateless.
	 */
	import type { AgentAccount, SecretNameView } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";
	import type { Runner } from "#lib/state/runners.svelte.ts";
	import type { Grants } from "./new-project.ts";

	interface Props {
		runners: Runner[];
		accounts: AgentAccount[];
		secrets: SecretNameView[];
		grants: Grants;
		/** The machine it runs on. */
		runnerId: string | null;
		ongrant: (kind: keyof Grants, id: string, on: boolean) => void;
	}

	let { runners, accounts, secrets, grants, runnerId, ongrant }: Props = $props();
	const initials = (s: string) => s.slice(0, 2).replace(/^./, (c) => c.toUpperCase());
</script>

<section class="p-formsec" aria-label="Access to org resources" data-new-project-grants>
	<div class="p-formsec-head"><Icon name="key-round" class="p-i" />Access to org resources<small>the project sees only what you tick</small></div>
	<div class="p-cols p-newproj-access">
		<div class="p-vstack p-gap2" role="group" aria-label="Machines">
			<span class="p-c3 p-sm">Machines · where it runs is always on</span>
			{#each runners as r (r.id)}
				{@const home = r.id === runnerId}
				{@const on = home || grants.machines.includes(r.id)}
				<div class="p-row p-row-tight">
					<label class="p-check">
						<input type="checkbox" checked={on} disabled={home} onchange={(e) => ongrant("machines", r.id, e.currentTarget.checked)} />
						<span class={["p-box", on && "on"]}></span><Icon name={r.kind === "personal" ? "laptop" : "server"} class="p-i" /><span class="p-ell">{r.name}</span>
						{#if !r.online}<span class="p-c3">offline</span>{/if}
					</label>
				</div>
			{:else}
				<span class="p-c3 p-sm">No machines</span>
			{/each}
		</div>
		<div class="p-vstack p-gap2" role="group" aria-label="Agents">
			<span class="p-c3 p-sm">Agents · your accounts</span>
			{#each accounts as a (a.id)}
				{@const on = grants.agentAccounts.includes(a.id)}
				<div class="p-row p-row-tight">
					<label class="p-check">
						<input type="checkbox" checked={on} onchange={(e) => ongrant("agentAccounts", a.id, e.currentTarget.checked)} />
						<span class={["p-box", on && "on"]}></span><span class={["p-avatar agent sm", `ag-${a.provider}`]} aria-hidden="true">{initials(a.provider)}</span><span class="p-ell">{a.label}</span>
						{#if a.isActive}<span class="p-c3">default</span>{/if}
					</label>
				</div>
			{:else}
				<span class="p-c3 p-sm">No agent accounts</span>
			{/each}
		</div>
		<div class="p-vstack p-gap2" role="group" aria-label="Secrets">
			<span class="p-c3 p-sm">Secrets · names only</span>
			{#each secrets as s (s.id)}
				{@const on = grants.secrets.includes(s.id)}
				<div class="p-row p-row-tight">
					<label class="p-check">
						<input type="checkbox" checked={on} onchange={(e) => ongrant("secrets", s.id, e.currentTarget.checked)} />
						<span class={["p-box", on && "on"]}></span><span class="p-mono p-ell">{s.name}</span>
					</label>
				</div>
			{:else}
				<span class="p-c3 p-sm">No org secrets</span>
			{/each}
		</div>
	</div>
</section>
