<script lang="ts">
	import { onMount } from "svelte";
	import { EmptyState, Segmented, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import { admin, type AiUsageGroup } from "#lib/admin/admin.svelte.ts";

	onMount(() => void admin.loadUsage());
	const GROUPS = [
		{ value: "org", label: "Organization" },
		{ value: "user", label: "Person" },
		{ value: "provider", label: "Agent" },
		{ value: "model", label: "Model" },
		{ value: "day", label: "Day" },
	];
	const DAYS = [
		{ value: "1", label: "24 h" },
		{ value: "7", label: "7 days" },
		{ value: "30", label: "30 days" },
		{ value: "90", label: "90 days" },
	];
	const n = (v: number) => v.toLocaleString("en-US");
	const usd = (v: number | null) => (v === null ? "—" : `$${v.toFixed(2)}`);
</script>

<SettingsHeading first title="AI usage" description="Agent turns as the agents' command-line tools reported them: tokens in and out, and cost where the tool says it." />
<div class="flex flex-wrap items-center gap-[10px]">
	<Segmented items={GROUPS} value={admin.usageGroup} onchange={(v) => ((admin.usageGroup = v as AiUsageGroup), void admin.loadUsage())} label="Group by" />
	<Segmented items={DAYS} value={String(admin.usageDays)} onchange={(v) => ((admin.usageDays = Number(v)), void admin.loadUsage())} label="Period" />
</div>
{#if !admin.usage}
	<Skeleton width={240} />
{:else if admin.usage.length === 0}
	<EmptyState title="No agent turns in this period">Pick a longer period, or another grouping.</EmptyState>
{:else}
	<div class="overflow-x-auto rounded-[10px] border border-line" data-admin-usage>
		<table class="w-full border-collapse text-[12.5px]">
			<thead class="bg-surface-2 text-left text-fg-4">
				<tr><th class="px-[12px] py-[8px] font-medium">{GROUPS.find((g) => g.value === admin.usageGroup)?.label}</th><th class="px-[12px] py-[8px] text-right font-medium">Turns</th><th class="px-[12px] py-[8px] text-right font-medium">Errors</th><th class="px-[12px] py-[8px] text-right font-medium">Tokens in</th><th class="px-[12px] py-[8px] text-right font-medium">Tokens out</th><th class="px-[12px] py-[8px] text-right font-medium" title="Read from and written to the provider's prompt cache">Cache read / write</th><th class="px-[12px] py-[8px] text-right font-medium">Cost</th></tr>
			</thead>
			<tbody>
				{#each admin.usage as row (row.key)}
					<tr class="border-t border-line text-fg-2">
						<td class="max-w-[260px] truncate px-[12px] py-[8px] text-fg">{row.label}</td>
						<td class="px-[12px] py-[8px] text-right font-mono tabular-nums">{n(row.turns)}</td>
						<td class="px-[12px] py-[8px] text-right font-mono tabular-nums">{n(row.errors)}</td>
						<td class="px-[12px] py-[8px] text-right font-mono tabular-nums">{n(row.inputTokens)}</td>
						<td class="px-[12px] py-[8px] text-right font-mono tabular-nums">{n(row.outputTokens)}</td>
						<td class="px-[12px] py-[8px] text-right font-mono tabular-nums">{n(row.cacheReadTokens)} / {n(row.cacheWriteTokens)}</td>
						<td class="px-[12px] py-[8px] text-right font-mono tabular-nums">{usd(row.costUsd)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
