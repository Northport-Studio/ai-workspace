<script lang="ts">
	/*
	 * The item's box (step W18): whether it runs, its CPU and memory against its limit, and a warning when it ran out
	 * of memory today (the kills the runner counted, with the last command that was stopped).
	 */
	import { Alert, Icon, Skeleton } from "@yard/shared/ui";
	import { formatBytes } from "@yard/shared";
	import { boxNotice, type BoxUsage } from "./item.svelte.ts";

	interface Props {
		box: BoxUsage | null;
		loaded: boolean;
	}

	let { box, loaded }: Props = $props();
	const notice = $derived(boxNotice(box));
	const memPct = $derived(box?.memBytes != null && box.memLimitBytes ? Math.min(100, Math.round((box.memBytes / box.memLimitBytes) * 100)) : null);
</script>

<section class="box" aria-label="Box" data-item-box>
	{#if !loaded}
		<Skeleton height={36} />
	{:else if !box}
		<p class="p-c3 line"><Icon name="box" class="p-i" /> The box is not running.</p>
	{:else}
		<div class="line">
			<span class={["dot", box.running ? "on" : "off"]} aria-hidden="true"></span>
			<span>{box.running ? "Running" : "Stopped"}</span>
			<span class="p-c3"><Icon name="cpu" class="p-i" /> CPU {box.cpuPercent != null ? `${Math.round(box.cpuPercent)}%` : "–"}</span>
			<span class="p-c3" title={box.memPeakBytes != null ? `Peak ${formatBytes(box.memPeakBytes)}` : undefined}>
				<Icon name="hard-drive" class="p-i" /> Memory {formatBytes(box.memBytes, "–")}{box.memLimitBytes ? ` of ${formatBytes(box.memLimitBytes)}` : ""}
			</span>
			{#if memPct != null}<span class="meter" aria-hidden="true"><span style:width={`${memPct}%`} class:high={memPct > 90}></span></span>{/if}
		</div>
		{#if notice}<Alert tone={notice.tone} title={notice.title}>{notice.text}</Alert>{/if}
	{/if}
</section>

<style>
	.box {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: var(--s2) var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s3);
		margin: 0;
		font-size: var(--text-sm);
	}
	.line span {
		display: inline-flex;
		align-items: center;
		gap: var(--s-1);
	}
	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--text-3);
	}
	.dot.on {
		background: var(--success);
	}
	.meter {
		width: 96px;
		height: 6px;
		overflow: hidden;
		border-radius: 999px;
		background: var(--sunken);
	}
	.meter span {
		height: 100%;
		background: var(--accent);
	}
	.meter span.high {
		background: var(--danger);
	}
</style>
