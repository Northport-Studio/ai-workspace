<script lang="ts">
	import { Status, type StatusTone, TextField } from "@yard/shared/ui";
	import type { ActivityEntry } from "../types.ts";

	interface Props {
		entries: ActivityEntry[];
		onfilter: (method: string) => void;
	}
	let { entries, onfilter }: Props = $props();
	let filter = $state("");
	const TONE: Record<ActivityEntry["outcome"], StatusTone> = { ok: "neutral", approved: "ok", denied: "warn", refused: "warn", error: "danger" };
	const time = (iso: string) => new Date(iso).toLocaleString();
</script>

<section class="flex flex-col gap-4" data-screen="activity">
	<div>
		<h1 class="m-0 text-h2 font-bold">Activity</h1>
		<p class="m-0 mt-1 text-small text-fg-muted">Everything Yard asked this computer to do: what, for which workspace, who asked, and how it ended. Never file contents. Kept only on this computer.</p>
	</div>
	<TextField label="Only this request" placeholder="agent.turn, pty.open, fs.write…" value={filter} oninput={(v: string) => (filter = v)} onenter={() => onfilter(filter.trim())} />
	<table class="w-full border-collapse rounded-xl border border-line bg-surface text-small" data-activity>
		<thead><tr class="text-left text-fg-muted"><th class="px-3 py-2 font-normal">When</th><th class="px-3 py-2 font-normal">Request</th><th class="px-3 py-2 font-normal">Workspace</th><th class="px-3 py-2 font-normal">Asked by</th><th class="px-3 py-2 font-normal">Outcome</th></tr></thead>
		<tbody>
			{#each entries as e, i (i)}
				<tr class="border-t border-line">
					<td class="px-3 py-2 whitespace-nowrap">{time(e.at)}</td>
					<td class="px-3 py-2 font-mono">{e.method}</td>
					<td class="px-3 py-2 font-mono">{e.workspaceId ?? "–"}</td>
					<td class="px-3 py-2">{e.requestedBy?.name || (e.requestedBy ? e.requestedBy.userId : "Yard")}</td>
					<td class="px-3 py-2"><Status label={e.outcome} tone={TONE[e.outcome]} /></td>
				</tr>
			{:else}
				<tr><td colspan="5" class="px-3 py-4 text-fg-muted">Nothing yet.</td></tr>
			{/each}
		</tbody>
	</table>
</section>
