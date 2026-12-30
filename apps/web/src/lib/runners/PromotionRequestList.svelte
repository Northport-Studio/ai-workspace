<script lang="ts">
	/* Admin → Runners: requests to make an org or personal runner official, each with Review (the confirm dialog) and Decline. */
	import { Button, Tag } from "@yard/shared/ui";
	import type { RunnerPromotion } from "./promotion.svelte.ts";

	interface Props {
		promotions: RunnerPromotion[];
		/** `confirm:<id>` / `decline:<id>` while one is in flight. */
		busy: string | null;
		since: (iso: string) => string;
		onreview: (p: RunnerPromotion) => void;
		ondecline: (p: RunnerPromotion) => void;
	}

	let { promotions, busy, since, onreview, ondecline }: Props = $props();
	const HOSTING = { keep: "keep hosting", off: "hosting off", edge: "public edge" } as const;
</script>

<section class="flex flex-col gap-[8px]" data-promotion-requests={promotions.length} aria-label="Requests to become official">
	<span class="text-(length:--text-sm)/(--lh) font-medium text-fg">Requests to become official</span>
	{#each promotions as p (p.id)}
		<div class="flex flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-promotion-request={p.runner.name}>
			<div class="flex min-w-[220px] flex-1 flex-col gap-[2px]">
				<span class="flex flex-wrap items-center gap-[6px]">
					<span class="font-mono text-(length:--text-md)/(--lh) font-medium text-fg">{p.runner.name}</span>
					<Tag>{p.from.scope === "org" ? (p.from.org?.name ?? "organization") : `${p.from.owner?.name ?? "someone"}'s personal`}</Tag>
					<Tag>{p.tier === "pro" ? "Pro" : "Standard"}</Tag>
					{#if p.runner.hostingEnabled}<Tag>{HOSTING[p.hosting]}</Tag>{/if}
				</span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">
					{p.requestedBy.name} submitted it {since(p.createdAt)} · {p.preview.workspaces} workspace{p.preview.workspaces === 1 ? "" : "s"}{p.preview.runningApps ? ` · ${p.preview.runningApps} app${p.preview.runningApps === 1 ? "" : "s"} running` : ""}{p.preview.domains.length ? ` · ${p.preview.domains.map((d) => d.domain).join(", ")}` : ""}
				</span>
				{#if p.note}<span class="text-(length:--text-sm)/(--lh) text-fg">“{p.note}”</span>{/if}
			</div>
			<div class="flex flex-none items-center gap-[6px]">
				<Button variant="ghost" size="sm" loading={busy === `decline:${p.id}`} disabled={busy !== null} onclick={() => ondecline(p)}>Decline</Button>
				<Button variant="primary" size="sm" disabled={busy !== null} onclick={() => onreview(p)}>Review</Button>
			</div>
		</div>
	{/each}
</section>
