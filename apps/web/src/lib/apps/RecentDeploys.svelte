<!--
	"Recent deploys · all apps" under the apps list: the newest deploys, restarts, starts and moves across the listed
	apps, each with its app, what it was, who started it and when; a failed one offers Ask Claude. Stateless: the page
	passes `HostedAppsState.recent`.
-->
<script lang="ts">
	import type { AppDeployEntry } from "@yard/shared/contract";
	import { timeAgo } from "@yard/shared";
	import { Button, Icon } from "@yard/shared/ui";
	import type { RecentDeploy } from "./hosted.svelte.ts";

	interface Props {
		deploys: readonly RecentDeploy[];
		loading?: boolean;
		onask?: (row: RecentDeploy) => void;
		onselect?: (appId: string) => void;
	}

	let { deploys, loading = false, onask, onselect }: Props = $props();

	const KIND_WORDS: Record<AppDeployEntry["kind"], string> = { deploy: "deploy", restart: "restart", wake: "start", move: "move", reset: "daily reset" };
	const LOOK: Record<AppDeployEntry["status"], { icon: "loader-circle" | "circle-check" | "circle-x"; tone: string }> = {
		running: { icon: "loader-circle", tone: "p-t-info spin" },
		live: { icon: "circle-check", tone: "p-t-success" },
		failed: { icon: "circle-x", tone: "p-t-danger" },
	};
	function sub(e: AppDeployEntry): string {
		if (e.status === "failed" && e.error) return e.error;
		const parts = [KIND_WORDS[e.kind]];
		if (e.sourceSha) parts.push(e.sourceSha.slice(0, 7));
		if (e.runnerName) parts.push(`on ${e.runnerName}`);
		if (e.startedBy) parts.push(`by ${e.startedBy}`);
		return parts.join(" · ");
	}
</script>

<div class="p-card" data-recent-deploys>
	<div class="p-card-head"><Icon name="history" />Recent deploys<span class="p-c3">all apps</span></div>
	{#if !deploys.length}
		<p class="p-c3 empty">{loading ? "Reading the deploys…" : "No deploys yet."}</p>
	{:else}
		<ul class="p-list" aria-label="Recent deploys">
			{#each deploys as row (row.entry.id)}
				{@const look = LOOK[row.entry.status]}
				<li class="p-row" data-recent-deploy={row.entry.status}>
					<Icon name={look.icon} class={look.tone} />
					<button type="button" class="p-row-title pick" onclick={() => onselect?.(row.app.id)}>{row.app.title} <span class="p-c3">{sub(row.entry)}</span></button>
					{#if row.entry.status === "failed" && onask}
						<Button variant="ghost" size="sm" icon="bot" onclick={() => onask(row)}>Ask Claude</Button>
					{/if}
					<span class="p-row-meta">{timeAgo(row.entry.startedAt)}</span>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.empty {
		padding: 10px 14px 12px;
	}
	.pick {
		all: unset;
		cursor: pointer;
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.pick:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.p-list :global(.spin) {
		animation: p-spin 0.9s linear infinite;
	}
</style>
