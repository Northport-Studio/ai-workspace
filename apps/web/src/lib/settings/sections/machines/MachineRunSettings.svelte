<script lang="ts">
	/*
	 * One machine's run settings (Settings → Machines → a machine): hosting, how many agents run at once, its direct
	 * address and its token. Stateless: `machine-run.svelte.ts` holds what is typed and saves it.
	 */
	import { Badge, Button, Select, TextField } from "@yard/shared/ui";
	import type { Runner } from "#lib/state/runners.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { concurrencyOptions, DIRECT_STATUS, hostingSummary, tokenSummary } from "./machine-run.svelte.ts";

	interface Props {
		runner: Runner;
		/** What is being saved (`agents`, `direct`, `direct-check`, `direct-clear`, `rotate`). */
		busy?: string | null;
		/** The direct address as typed, and whether it differs from the saved one. */
		directValue: string;
		directDirty: boolean;
		onhosting: () => void;
		onagents: (value: string) => void;
		ondirect: (value: string) => void;
		onsavedirect: () => void;
		oncheckdirect: () => void;
		oncleardirect: () => void;
		onrotate: () => void;
	}

	let { runner, busy = null, directValue, directDirty, onhosting, onagents, ondirect, onsavedirect, oncheckdirect, oncleardirect, onrotate }: Props = $props();

	const direct = $derived(runner.direct);
	const directSt = $derived(direct ? DIRECT_STATUS[direct.status] : null);
</script>

<section class="p-setgroup" aria-labelledby="mr-run" data-machine-run>
	<div class="p-setgroup-head"><h2 id="mr-run">Running work</h2><span class="p-c3">{runner.online ? "Changes reach it at once" : "It takes them when it is back online"}</span></div>
	<div class="p-setgroup-body">
		<div class="p-setting" data-machine-hosting>
			<div class="p-setting-text">
				<span class="p-setting-label">Hosting {#if runner.hosting.enabled}<Badge tone="success">On</Badge>{/if}</span>
				<div class="p-setting-desc">{hostingSummary(runner.hosting)}</div>
			</div>
			<div class="p-setting-ctl"><Button size="sm" icon="globe" onclick={onhosting} data-open-hosting>{runner.hosting.enabled ? "Hosting settings…" : "Set up hosting…"}</Button></div>
		</div>
		<div class="p-setting" data-machine-agents>
			<div class="p-setting-text">
				<span class="p-setting-label">Agents at once</span>
				<div class="p-setting-desc">How many agent turns run on it together; the next ones wait their turn</div>
			</div>
			<div class="p-setting-ctl">
				<Select size="sm" label="Agents at once" hideLabel value={runner.agentConcurrency === null ? "" : String(runner.agentConcurrency)} options={concurrencyOptions(runner.agentConcurrency)} disabled={busy === "agents"} onchange={onagents} />
			</div>
		</div>
		<div class="p-setting wide" data-machine-direct>
			<div class="p-setting-text">
				<span class="p-setting-label">Direct address {#if directSt}<Badge tone={directSt.tone} data-direct-status={direct?.status}>{directSt.label}</Badge>{/if}</span>
				<div class="p-setting-desc">
					{#if direct?.status === "unreachable" && direct.error}{direct.error}{:else if direct?.checkedAt}Checked {relativeTime(direct.checkedAt)}. Terminals and files go straight to it, not through Yard{:else}An https address browsers reach it at, so terminals and files skip the relay. Empty: through Yard{/if}
				</div>
			</div>
			<div class="p-setting-ctl mr-direct">
				<TextField size="sm" ariaLabel="Direct address" placeholder="https://runner.example.com" mono value={directValue} oninput={ondirect} onenter={() => directDirty && onsavedirect()} />
				{#if directDirty}
					<Button size="sm" variant="primary" loading={busy === "direct"} onclick={onsavedirect} data-save-direct>Save</Button>
				{:else if direct}
					<Button size="sm" loading={busy === "direct-check"} onclick={oncheckdirect} data-check-direct>Check</Button>
					<Button size="sm" variant="ghost" loading={busy === "direct-clear"} onclick={oncleardirect} data-clear-direct>Clear</Button>
				{/if}
			</div>
		</div>
		<div class="p-setting" data-machine-token>
			<div class="p-setting-text">
				<span class="p-setting-label">Token</span>
				<div class="p-setting-desc">{tokenSummary(runner.token, relativeTime)}. A new one stops the old one at once</div>
			</div>
			<div class="p-setting-ctl"><Button size="sm" icon="key-round" onclick={onrotate} data-rotate-token>Rotate token…</Button></div>
		</div>
	</div>
</section>

<style>
	.mr-direct > :global(:first-child) {
		flex: 1;
		min-width: 0;
	}
</style>
