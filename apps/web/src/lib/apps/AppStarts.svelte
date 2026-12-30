<!--
	A hosted app's starts (A72), newest first: each deploy, restart, start, move or daily reset with the runner it ran
	on, the commit and why it failed. Pane's `.p-steps`. Shared by the app panel's logs and the app page's Overview.
-->
<script lang="ts">
	import type { AppDeployEntry } from "@yard/shared/contract";
	import { Alert, Icon } from "@yard/shared/ui";

	interface Props {
		deploys: readonly AppDeployEntry[];
		loading?: boolean;
		error?: string | null;
		/** Show only the newest few (the Overview). */
		limit?: number;
	}

	let { deploys, loading = false, error = null, limit }: Props = $props();

	const KIND_WORDS: Record<AppDeployEntry["kind"], string> = { deploy: "Deploy", restart: "Restart", wake: "Start", move: "Move", reset: "Daily reset" };
	const DEPLOY_LOOK: Record<AppDeployEntry["status"], { icon: "loader-circle" | "circle-check" | "circle-x"; tone: string }> = {
		running: { icon: "loader-circle", tone: "p-t-info" },
		live: { icon: "circle-check", tone: "p-t-success" },
		failed: { icon: "circle-x", tone: "p-t-danger" },
	};
	const shown = $derived(limit ? deploys.slice(0, limit) : deploys);
	const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
</script>

{#if error}
	<Alert tone="danger" title={error} />
{:else if !deploys.length}
	<p class="p-c3">{loading ? "Reading the starts…" : "No starts yet."}</p>
{:else}
	<ul class="p-steps" data-app-deploys>
		{#each shown as d (d.id)}
			<li class="p-step">
				<span class="p-step-ic {DEPLOY_LOOK[d.status].tone}"><Icon name={DEPLOY_LOOK[d.status].icon} size="sm" class={d.status === "running" ? "spin" : ""} /></span>
				<span class="p-step-text">
					{KIND_WORDS[d.kind]}{d.runnerName ? ` on ${d.runnerName}` : ""}{#if d.sourceSha}<span class="p-mono p-c3"> · {d.sourceSha.slice(0, 7)}</span>{/if}
					{#if d.error}<span class="p-c p-t-danger">{d.error}</span>{/if}
				</span>
				<span class="p-step-time">{when(d.startedAt)}</span>
			</li>
		{/each}
	</ul>
{/if}

<style>
	ul :global(.spin) {
		animation: p-spin 0.9s linear infinite;
	}
</style>
