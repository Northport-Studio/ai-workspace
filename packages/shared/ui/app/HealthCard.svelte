<script lang="ts" module>
	import type { BoxStats } from "../../src/protocol/link.ts";
	import { loadSource, loadText, type RunnerLoad } from "../../src/runner-load.ts";
	import type { StatusTone } from "../Status.svelte";

	export type HealthTab = "connection" | "runner" | "storage";
	export type HealthTone = Extract<StatusTone, "ok" | "warn" | "danger" | "neutral">;

	/** Tone of a round trip: fine, slow, or bad enough to feel. */
	export function roundTripTone(ms: number | null): HealthTone {
		if (ms === null) return "neutral";
		return ms < 200 ? "ok" : ms < 800 ? "warn" : "danger";
	}

	/** "24 ms", "1.2 s". */
	export function roundTripText(ms: number): string {
		return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
	}

	/** How busy the runner's machine is. Every number is null where the machine cannot say. */
	export interface HealthHost {
		cpuPercent: number | null;
		load1: number | null;
		memUsedBytes: number | null;
		memTotalBytes: number | null;
		diskUsedBytes: number | null;
		diskTotalBytes: number | null;
		/** The runner's load gate: `ok`, or new agent turns wait for the load to come down. Absent on older runners. */
		load?: "ok" | "pressured" | "critical";
		/** Agent turns waiting in the runner's queue, and running. */
		queueLength?: number;
		runningTurns?: number;
	}

	/** How close the workspace is to a limit; see `runner-load.ts`. */
	export type HealthLoad = RunnerLoad;
	/** One of the workspace's boxes against its limits. */
	export type HealthBox = BoxStats;

	const GB = 1024 ** 3;
	const inGb = (bytes: number): string => (bytes / GB).toFixed(bytes < 10 * GB ? 1 : 0);
	/** "5.1 of 16 GB". */
	export function usedOfText(used: number, total: number): string {
		return `${inGb(used)} of ${inGb(total)} GB`;
	}

	const TABS: { value: HealthTab; label: string }[] = [
		{ value: "connection", label: "Connection" },
		{ value: "runner", label: "Computer" },
		{ value: "storage", label: "Storage" },
	];
	const TEXT: Record<HealthTone, string> = { ok: "text-fg", warn: "text-warn-text", danger: "text-danger-text", neutral: "text-(--text-2)" };
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Tabs from "../resource/Tabs.svelte";
	import Meter from "../settings/Meter.svelte";
	import Sparkline from "../settings/Sparkline.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

	interface Props {
		tab: HealthTab;
		ontab: (tab: HealthTab) => void;
		/** Round trip of the last ping from this browser to the API, in ms; null while unknown. */
		apiMs: number | null;
		/** The API's round trip to the runner; null while unknown. */
		runnerMs: number | null;
		/** How long ago the last reply was, in words: "2 s ago". */
		lastReply?: string | null;
		/** `stale`: old enough to mention. `late`: the connection counts as lagging. */
		replyAge?: "fresh" | "stale" | "late";
		/** Recent API round trips in ms, oldest first. */
		trips?: number[];
		/** `none`: the workspace has no runner yet (not set up). */
		runner: "online" | "offline" | "none";
		/** CPU, memory and disk of the runner's machine; null while unknown (offline, or a runner that does not report it). */
		host?: HealthHost | null;
		/** How close the workspace is to a limit, the machine's or its own; null or normal when it is not. */
		load?: HealthLoad | null;
		/** The workspace's boxes against its limits; null when they are not measured. */
		boxes?: HealthBox[] | null;
		/** Opens Settings → Resources, offered when the workspace is at its own limits. */
		onlimits?: () => void;
		/** Nothing can be changed right now. */
		readOnly?: boolean;
		/** Why the connection counts as lagging, in words; null while it does not. */
		lag?: string | null;
		/** The workspace has been written to storage at least once. */
		persisted: boolean;
		/** When it was last written there, in words: "3m ago". */
		lastSync?: string | null;
		/** The runner's machine is below what agents need (`belowMinimum` in sizing.ts), in words; nothing is blocked. */
		sizeWarning?: string | null;
	}

	let { tab, ontab, apiMs, runnerMs, lastReply = null, replyAge = "fresh", trips = [], runner, host = null, load = null, boxes = null, onlimits, readOnly = false, lag = null, persisted, lastSync = null, sizeWarning = null }: Props = $props();

	const replyTone = $derived<HealthTone>(replyAge === "late" ? "danger" : replyAge === "stale" ? "warn" : "ok");
	const loaded = $derived(runner === "online" && !!load && load.level !== "normal");
	const source = $derived(loaded ? loadSource(load) : null);
	/** The box closest to its limits, of those that have one: what the "This workspace" meters show. */
	const share = (b: HealthBox) => Math.max(b.cpuLimit && b.cpuPercent !== null ? b.cpuPercent / (b.cpuLimit * 100) : 0, b.memLimitBytes && b.memBytes !== null ? b.memBytes / b.memLimitBytes : 0);
	const worstBox = $derived((boxes ?? []).filter((b) => b.cpuLimit || b.memLimitBytes).reduce<HealthBox | null>((worst, b) => (!worst || share(b) > share(worst) ? b : worst), null));
	const cores = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(n < 10 ? 2 : 1).replace(/0$/, ""));
</script>

{#snippet row(label: string, value: string, tone: HealthTone, dot = false)}
	<div class="flex items-center justify-between gap-3">
		<span class="text-(--text-2)">{label}</span>
		{#if dot}
			<Status variant="plain" {tone} label={value} class="min-w-0" />
		{:else}
			<span class={cx("min-w-0 truncate text-right", TEXT[tone])}>{value}</span>
		{/if}
	</div>
{/snippet}

<!-- The tabs sit under the content: the card opens upwards from the footer and grows at the top, so the tabs keep their place under the pointer. -->
<div class="flex max-h-[min(560px,calc(100vh-96px))] flex-col text-(length:--text-sm)/(--lh)" data-health-card data-api-ms={apiMs ?? undefined} data-runner-ms={runnerMs ?? undefined}>
	<div class="flex min-h-[112px] flex-1 flex-col gap-2 overflow-y-auto px-3 py-3" role="tabpanel" aria-label={TABS.find((item) => item.value === tab)?.label} data-health-tab={tab}>
		{#if tab === "connection"}
			{@render row("This browser to the API", apiMs === null ? "No reply yet" : roundTripText(apiMs), roundTripTone(apiMs))}
			{@render row("API to the computer", runnerMs === null ? "Unknown" : roundTripText(runnerMs), roundTripTone(runnerMs))}
			<div class="flex items-center justify-between gap-3">
				<span class="text-(--text-2)">Last reply</span>
				{#if replyAge === "fresh"}
					<span class={TEXT[lastReply ? "ok" : "neutral"]}>{lastReply ?? "None yet"}</span>
				{:else}
					<span class={TEXT[replyTone]} data-footer-stale>Last reply {lastReply}</span>
				{/if}
			</div>
			<div class="flex items-end justify-between gap-3 border-t border-line pt-2">
				<span class="text-(--text-2)">Recent round trips</span>
				<Sparkline points={trips} label="API round trips of the last pings" format={roundTripText} width={132} height={30} stale={replyAge !== "fresh"} />
			</div>
		{:else if tab === "runner"}
			{@render row("Computer", runner === "online" ? "Online" : runner === "offline" ? "Offline" : "Not set up", runner === "online" ? "ok" : runner === "offline" ? "danger" : "neutral", true)}
			{@render row("Canvas and files", readOnly ? "Read-only" : "Editable", readOnly ? "warn" : "ok")}
			{#if lag}
				{@render row("Lag", lag, "warn")}
			{/if}
			{#if sizeWarning && runner === "online"}
				<span class="flex items-start gap-1.5 text-warn-text" data-health-size-warning><Icon name="circle-alert" size={16} class="mt-0.5 flex-none" />{sizeWarning}</span>
			{/if}
			{#if loaded}
				<span class="contents" data-health-load={load?.level} data-load-source={source}>{@render row("Load", loadText(load), "warn", true)}</span>
			{/if}
			{#if host && runner === "online"}
				<!-- The whole machine, not this workspace alone: what is left for everything that runs on it. -->
				<div class="flex flex-col gap-2 border-t border-line pt-2" data-health-host>
					{#if host.cpuPercent !== null}
						<Meter label="CPU" showLabel value={host.cpuPercent / 100} text={`${Math.round(host.cpuPercent)}%${host.load1 === null ? "" : `, load ${host.load1.toFixed(1)}`}`} stale={lag !== null} />
					{/if}
					{#if host.memUsedBytes !== null && host.memTotalBytes}
						<Meter label="RAM" showLabel value={host.memUsedBytes / host.memTotalBytes} text={usedOfText(host.memUsedBytes, host.memTotalBytes)} stale={lag !== null} />
					{/if}
					{#if host.diskUsedBytes !== null && host.diskTotalBytes}
						<Meter label="Disk" showLabel value={host.diskUsedBytes / host.diskTotalBytes} text={usedOfText(host.diskUsedBytes, host.diskTotalBytes)} stale={lag !== null} />
					{/if}
					{#if host.load}
						<div data-health-agents={host.load}>
							{@render row("Agents", host.load === "ok" ? `${host.runningTurns ?? 0} running, ${host.queueLength ?? 0} waiting` : `Busy, ${host.queueLength ?? 0} waiting`, host.load === "ok" ? "ok" : host.load === "pressured" ? "warn" : "danger")}
						</div>
					{/if}
				</div>
			{/if}
			{#if worstBox && runner === "online"}
				<!-- What this workspace may use, set in Settings → Resources: its busiest box against it. -->
				<div class="flex flex-col gap-2 border-t border-line pt-2" data-health-limits>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">This workspace{worstBox.container ? `, ${worstBox.container}` : ""}</span>
					{#if worstBox.cpuLimit && worstBox.cpuPercent !== null}
						<Meter label="CPU" showLabel value={worstBox.cpuPercent / (worstBox.cpuLimit * 100)} text={`${cores(worstBox.cpuPercent / 100)} / ${cores(worstBox.cpuLimit)} cores`} stale={lag !== null} />
					{/if}
					{#if worstBox.memLimitBytes && worstBox.memBytes !== null}
						<Meter label="RAM" showLabel value={worstBox.memBytes / worstBox.memLimitBytes} text={`${inGb(worstBox.memBytes)} / ${inGb(worstBox.memLimitBytes)} GB`} stale={lag !== null} />
					{/if}
				</div>
			{/if}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">
				{#if runner === "offline"}
					Nothing can be changed until the computer is back. What you see is the last synced copy.
				{:else if runner === "none"}
					The workspace is still being set up.
				{:else if lag}
					Editing is paused until the connection answers again.
				{:else if source === "limits" || source === "both"}
					This workspace is using nearly all the CPU or memory it is allowed. Raise its limits in
					{#if onlimits}<button type="button" class="min-h-6 cursor-pointer border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:underline" data-health-limits-link onclick={onlimits}>Resources settings</button>{:else}Resources settings{/if}, or stop what is running.
				{:else if source === "machine"}
					The computer is busy. Agents, terminals and builds may be slower until it frees up.
				{:else}
					The computer holds this workspace's files, containers and agents.
				{/if}
			</p>
		{:else}
			{@render row("Storage", persisted ? "Persisted" : "Not synced yet", persisted ? "ok" : "neutral", true)}
			{@render row("Last sync", lastSync ?? "Never", lastSync ? "ok" : "neutral")}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">
				{persisted ? "A copy of the workspace is kept in storage and updated as it changes." : "The first copy is written to storage once the workspace has something to save."}
			</p>
		{/if}
	</div>
	<Tabs variant="underline" edge="bottom" items={TABS} value={tab} label="Health" class="flex-none px-3" data-health-tabs onchange={(value) => ontab(value as HealthTab)} />
</div>
