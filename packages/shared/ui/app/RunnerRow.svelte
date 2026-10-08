<script lang="ts" module>
	export type RunnerKind = "official" | "official-pro" | "org" | "personal";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		name: string;
		kind: RunnerKind;
		/** Whose it is, for a personal runner: shown after the kind (`PERSONAL · Alex`). */
		owner?: string;
		/** Hardware line, e.g. `Linux · 32 CPU · 128 GB · RTX 4090`. */
		spec: string;
		/** Number of workspaces hosted on this runner. */
		workspaces: number;
		online: boolean;
		/** When it was last heard from, in words (`2m ago`). Shown beside "offline". */
		lastSeen?: string;
		/** Something to act on, shown under the hardware line: `Update available: 0.1.0 → 0.2.0 · yard-runner update`. */
		notice?: string;
		/** Why the runner cannot start workspaces (a data directory Docker cannot see), in red under the row. */
		problem?: string;
		/** Menu or actions at the end of the row. */
		trailing?: Snippet;
	}

	let { name, kind, owner, spec, workspaces, online, lastSeen, notice, problem, trailing }: Props = $props();

	const KINDS: Record<RunnerKind, string> = { official: "OFFICIAL", "official-pro": "OFFICIAL · PRO", org: "ORG", personal: "PERSONAL" };
</script>

<div class="flex flex-wrap items-center gap-[16px] rounded-panel border border-line bg-surface px-[17px] py-[15px]" data-runner={name} data-online={online}>
	<StatusDot tone={online ? "green" : "red"} size={9} />
	<div class="flex min-w-[200px] flex-1 flex-col gap-[3px]">
		<div class="flex items-center gap-[8px]">
			<span class="min-w-0 truncate font-mono text-small font-semibold text-fg">{name}</span>
			<span class={cx("flex-none whitespace-nowrap rounded-control px-[6px] py-[2px] font-mono text-small", kind === "org" || kind === "personal" ? "bg-surface-hover text-fg-muted" : "bg-accent-subtle text-accent-text")}>{KINDS[kind]}{owner ? ` · ${owner}` : ""}</span>
		</div>
		<span class="text-small text-fg-muted">{spec}</span>
		{#if notice}<span class="font-mono text-small text-warn-text" data-runner-notice>{notice}</span>{/if}
		{#if problem}<span role="alert" class="mt-[4px] rounded-panel border border-danger bg-danger-bg px-[10px] py-[7px] text-small text-danger-text" data-runner-problem>{problem}</span>{/if}
	</div>
	<span class="text-small text-fg-muted">{workspaces} {workspaces === 1 ? "workspace" : "workspaces"}</span>
	<span class="flex flex-col items-end gap-[1px]" data-runner-state>
		<span class={cx("font-mono text-small transition-colors duration-300", online ? "text-ok-text" : "text-danger-text")}>{online ? "online" : "offline"}</span>
		{#if !online && lastSeen}<span class="whitespace-nowrap text-small text-fg-muted" data-runner-seen>seen {lastSeen}</span>{/if}
	</span>
	{@render trailing?.()}
</div>
