<script lang="ts" module>
	export interface FindingRow {
		finding: string;
		/** Who found it: each a logo. */
		by: { provider: string; name: string }[];
		verdict: "confirmed" | "rejected" | "unsure";
		/** "uploads.ts:41". */
		where?: string;
		note?: string;
	}
</script>

<script lang="ts">
	/* Who found what, and the reviewer's verdict on each. */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import AgentLogo from "../resource/AgentLogo.svelte";

	interface Props {
		title?: string;
		summary?: string;
		findings: FindingRow[];
		/** "Open the 3 threads". */
		onthreads?: () => void;
		threads?: number;
		/** "Fix 2 confirmed". */
		onfix?: () => void;
	}

	let { title = "Who found what", summary, findings, onthreads, threads = 0, onfix }: Props = $props();

	const VERDICT = { confirmed: { label: "Confirmed", icon: "circle-alert", tone: "text-danger-text" }, rejected: { label: "Rejected", icon: "circle-check", tone: "text-ok-text" }, unsure: { label: "Unsure, your call", icon: "info", tone: "text-warn-text" } } as const;
	const confirmed = $derived(findings.filter((row) => row.verdict === "confirmed").length);
</script>

<section class="flex min-w-0 flex-col gap-2" data-findings-table aria-label={title}>
	<header class="flex flex-wrap items-center gap-2">
		<div class="min-w-48 flex-1">
			<h3 class="m-0 text-(length:--text-md)/(--lh) font-bold text-fg">{title}</h3>
			{#if summary}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{summary}</p>{/if}
		</div>
		{#if onthreads && threads > 0}<Button size="sm" onclick={onthreads}><span data-findings-threads>Open the {threads} threads</span></Button>{/if}
		{#if onfix && confirmed > 0}<Button variant="primary" onclick={onfix}><span data-findings-fix>Fix {confirmed} confirmed</span></Button>{/if}
	</header>
	<div class="overflow-x-auto rounded-(--r-3) border border-line-strong" role="region" aria-label="Findings" tabindex="0">
		<table class="w-full border-collapse text-left text-(length:--text-sm)/(--lh)">
			<thead class="bg-(--hover) font-medium text-(--text-2)">
				<tr><th class="px-3 py-2 font-medium">Finding</th><th class="px-3 py-2 font-medium">Where</th><th class="px-3 py-2 font-medium">Found by</th><th class="px-3 py-2 font-medium">Reviewer's verdict</th></tr>
			</thead>
			<tbody class="divide-y divide-line">
				{#each findings as row, at (at)}
					{@const verdict = VERDICT[row.verdict]}
					<tr data-finding={row.verdict}>
						<td class="px-3 py-2 align-top font-medium text-fg">{row.finding}</td>
						<td class="px-3 py-2 align-top font-mono text-fg">{row.where ?? ""}</td>
						<td class="px-3 py-2 align-top"><span class="flex items-center gap-1.5">{#each row.by as who (who.name)}<AgentLogo provider={who.provider} size={18} label={who.name} />{:else}<span class="text-(--text-2)">Not said</span>{/each}</span></td>
						<td class="px-3 py-2 align-top">
							<span class="flex items-center gap-1.5 font-medium {verdict.tone}"><Icon name={verdict.icon} size={14} class="flex-none" />{verdict.label}</span>
							{#if row.note}<span class="text-(--text-2)">{row.note}</span>{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>
