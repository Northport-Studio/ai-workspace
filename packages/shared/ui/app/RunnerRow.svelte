<script lang="ts" module>
	export type RunnerKind = "official" | "official-pro" | "org";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		name: string;
		kind: RunnerKind;
		/** Hardware line, e.g. `Linux · 32 CPU · 128 GB · RTX 4090`. */
		spec: string;
		/** Number of workspaces hosted on this runner. */
		workspaces: number;
		online: boolean;
		/** Something to act on, shown under the hardware line: `Update available: 0.1.0 → 0.2.0 · yard-runner update`. */
		notice?: string;
		/** Menu or actions at the end of the row. */
		trailing?: Snippet;
	}

	let { name, kind, spec, workspaces, online, notice, trailing }: Props = $props();

	const KINDS: Record<RunnerKind, string> = { official: "OFFICIAL", "official-pro": "OFFICIAL · PRO", org: "ORG" };
</script>

<div class="flex flex-wrap items-center gap-[16px] rounded-[12px] border border-line bg-surface-2 px-[17px] py-[15px]">
	<StatusDot tone={online ? "green" : "red"} size={9} />
	<div class="flex min-w-[200px] flex-1 flex-col gap-[3px]">
		<div class="flex items-center gap-[8px]">
			<span class="min-w-0 truncate font-mono text-[13.5px] font-semibold text-fg">{name}</span>
			<span class={cx("flex-none whitespace-nowrap rounded-[4px] px-[6px] py-[2px] font-mono text-[10px]", kind === "org" ? "bg-hover-2 text-fg-3" : "bg-accent/16 text-accent-text")}>{KINDS[kind]}</span>
		</div>
		<span class="text-[12px] text-fg-4">{spec}</span>
		{#if notice}<span class="font-mono text-[11px] text-amber" data-runner-notice>{notice}</span>{/if}
	</div>
	<span class="text-[12.5px] text-fg-3">{workspaces} {workspaces === 1 ? "workspace" : "workspaces"}</span>
	<span class={cx("font-mono text-[11.5px]", online ? "text-green" : "text-red")}>{online ? "online" : "offline"}</span>
	{@render trailing?.()}
</div>
