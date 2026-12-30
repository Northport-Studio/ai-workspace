<script lang="ts" module>
	import { failureLine, hasCounts, lastOutputText, stalledText, testRunBaseText, testRunCount, testRunFinished, testRunPercent, testRunResult, testRunStateWord, testRunTook, testRunTotal, type TestRunLike } from "../../src/tests/progress-text.ts";
	import type { StatusTone } from "../Status.svelte";

	export type BackgroundState = "running" | "exited" | "stopped";

	/**
	 * A test run as a row shows it: how far it is, what runs now, what failed (`TestRun` of the API). `id` and `origin`
	 * let a failed run of the agent's be checked on its base branch.
	 */
	export type BackgroundTestRun = TestRunLike & { id?: string; origin?: "agent" | "compare" | "baseline" | "base" };

	export interface BackgroundRow {
		id: string;
		/** The command as it was started: `bun run e2e`. */
		command: string;
		state: BackgroundState;
		/** ISO times: how long it ran is counted from these. */
		startedAt: string;
		endedAt?: string;
		/** Who stopped it, when it was stopped. */
		stoppedBy?: string;
		/**
		 * The row is a test run: it shows its counts, a bar when the total is known, the test running now and the
		 * failures so far. Without counts (`source: "activity"`) it shows its last line of output and how old that is.
		 */
		test?: BackgroundTestRun;
		/** False for a row that is not a process of its own to stop (a test run of the agent's own turn, or one that ended). */
		stoppable?: boolean;
		/** Ports the process (or one below it) listens on in the box: each opens as a private preview. */
		ports?: number[];
		/** Those of its ports that are published at an address of their own (docs/previews.md, Publishing a port). */
		published?: { host: string; visibility: "team" | "public" }[];
		/** The branch the run's repository is based on (`main`): a failed run of the agent's offers "Check on main". */
		baseBranch?: string;
	}

	/** A port something in the box listens on that no row holds (the agent's own shell started it, or a terminal). */
	export interface ListeningPort {
		port: number;
		/** The listening process's command line. */
		command: string;
	}

	/** "45 s", "12 min", "1 h 05 min": how long a process ran, or has run so far (`now`). */
	export function backgroundDuration(row: Pick<BackgroundRow, "startedAt" | "endedAt">, now: number): string {
		const end = row.endedAt ? Date.parse(row.endedAt) : now;
		const seconds = Math.max(0, Math.floor((end - Date.parse(row.startedAt)) / 1000));
		if (seconds < 60) return `${seconds} s`;
		const minutes = Math.floor(seconds / 60);
		if (minutes < 60) return `${minutes} min`;
		return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
	}

	/** What a row says about itself: `Running 12 min`, `Ended after 3 min`, `Stopped by Alex after 3 min`. */
	export function backgroundStateText(row: BackgroundRow, now: number): string {
		const took = backgroundDuration(row, now);
		if (row.state === "running") return `Running ${took}`;
		if (row.state === "stopped") return `Stopped${row.stoppedBy ? ` by ${row.stoppedBy}` : ""} after ${took}`;
		return `Ended after ${took}`;
	}

	/**
	 * What a test run's row says under its command: "42 of 118, 2 failed, 6 min" while it runs with counts, "Running 6
	 * min" without them, and how it ended once it is over ("118 passed in 14 min", "3 of 118 failed in 14 min").
	 */
	export function testRowText(run: BackgroundTestRun, now: number): string {
		if (run.state !== "running") return testRunResult(run, now);
		if (!hasCounts(run)) return `Running ${testRunTook(run, now)}`;
		return `${testRunCount(run)}${run.failed ? `, ${run.failed} failed` : ""}, ${testRunTook(run, now)}`;
	}

	/**
	 * The row offers "Check on <base>": a run of the agent's that failed with its failures named, not checked on its
	 * base yet, or checked there without a result.
	 */
	export function canCheckOnBase(row: BackgroundRow): boolean {
		const run = row.test;
		return !!row.baseBranch && !!run?.id && run.origin === "agent" && run.state === "failed" && run.failures.length > 0 && (!run.base || run.base.state === "no_result");
	}

	/** A test run's status colour. The words are in the row: "2 failed", "No output for 4 min", how it ended. */
	export function testRowTone(run: BackgroundTestRun, now: number): StatusTone {
		if (run.state === "running") return run.failed > 0 ? "danger" : stalledText(run, now) ? "warn" : "info";
		return { passed: "ok", failed: "danger", stopped: "neutral", timed_out: "warn", oom: "danger", killed: "danger" }[run.state] as StatusTone;
	}
</script>

<script lang="ts">
	import { untrack } from "svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

	interface Props {
		processes: BackgroundRow[];
		/** The current time, ticking while any runs: durations count up from it. */
		now: number;
		/** Ids asked to stop whose state has not changed yet. */
		stopping?: string[];
		/** Header text: `In background (2)`. */
		title?: string;
		/** A line under the rows: what happens once they end. */
		note?: string;
		/** Absent: no Stop buttons (someone who can only read). */
		onstop?: (id: string) => void;
		/** Rows whose failing tests are listed from the start; a person opens and closes them from there. */
		open?: string[];
		/** Opens a port of the box as a private preview. Absent: no Open buttons. */
		onopen?: (port: number) => void;
		/** Ports in the box that no row holds, listed under the rows with their own Open. */
		listening?: ListeningPort[];
		/** Runs again a failed run (by its id) on its base branch (`yard tests base`). Absent: no "Check on main" buttons. */
		oncheckbase?: (runId: string) => void;
		/** Run ids asked to be checked on their base whose run does not say `checking` yet. */
		checkingBase?: string[];
	}

	let { processes, now, stopping = [], title, note, onstop, open = [], onopen, listening = [], oncheckbase, checkingBase = [] }: Props = $props();

	/** Rows whose failing tests are listed. */
	let opened = $state<Record<string, boolean>>(untrack(() => Object.fromEntries(open.map((id) => [id, true]))));
</script>

<section class="flex flex-col gap-1" aria-label={title ?? "Background work"} data-background-list>
	{#if title}
		<h3 class="m-0 px-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{title}</h3>
	{/if}
	<ul class="m-0 flex list-none flex-col gap-0.5 p-0">
		{#each processes as row (row.id)}
			{@const halting = stopping.includes(row.id)}
			{@const test = row.test}
			{@const tone = test ? testRowTone(test, now) : row.state === "running" ? "info" : row.state === "stopped" ? "neutral" : "ok"}
			{@const total = test ? testRunTotal(test) : null}
			{@const stalled = test ? stalledText(test, now) : null}
			{@const listed = !!opened[row.id]}
			{@const onBase = test?.state === "failed" ? testRunBaseText(test) : null}
			{@const alsoOnBase = new Set(test?.base?.state === "checked" ? test.base.alsoOnBase.map(failureLine) : [])}
			<li class="flex min-w-0 items-start gap-1.5 rounded-(--r-2) pr-1 transition-colors duration-150 hover:bg-(--hover)" data-background-process={row.id} data-background-state={row.state} data-test-run={test?.state} data-test-source={test?.source}>
				<span class="flex min-w-0 flex-1 items-start gap-2 px-1.5 py-1.5">
					<span class="flex h-6 flex-none items-center">
						<Status variant="icon" {tone} label={test ? testRunStateWord(test) : row.state === "running" ? "Running" : row.state === "stopped" ? "Stopped" : "Ended"} />
					</span>
					<span class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh) text-fg" title={row.command} data-background-command>{row.command}</span>
						{#if !test}
							<span class="text-(length:--text-sm)/(--lh) tabular-nums text-(--text-2)" data-background-duration>{halting ? "Stopping…" : backgroundStateText(row, now)}</span>
							{#if row.state === "running"}
								{#each row.published ?? [] as address (address.host)}
									<span class="flex min-w-0 items-center gap-1 text-(length:--text-sm)/(--lh) text-ok-text" data-background-published={address.host}>
										<Icon name={address.visibility === "public" ? "globe" : "users"} size={14} class="flex-none" /><span class="min-w-0 break-all">{address.visibility === "public" ? "Public" : "Team"} at <span class="font-mono">{address.host}</span></span>
									</span>
								{/each}
							{/if}
						{:else}
							<span class={["min-w-0 break-words text-(length:--text-sm)/(--lh) tabular-nums", test.failed > 0 || test.state === "failed" || test.state === "oom" || test.state === "killed" ? "text-danger-text" : "text-(--text-2)"]} data-background-duration data-test-counts>{halting ? "Stopping…" : testRowText(test, now)}</span>
							{#if total && test.state === "running"}
								<!-- Only with a total: without one there is no bar and no percent. -->
								<span
									class="my-0.5 flex h-1.5 overflow-hidden rounded-(--r-2) bg-(--press)"
									role="progressbar"
									aria-label="{testRunCount(test)} tests done{test.failed ? `, ${test.failed} failed` : ''}"
									aria-valuemin={0}
									aria-valuemax={total.total}
									aria-valuenow={testRunFinished(test)}
									data-test-bar={testRunPercent(test)}
									data-test-total={total.estimate ? "estimate" : "exact"}
								>
									<span class="block h-full bg-ok" style="width:{((test.passed + test.skipped) / total.total) * 100}%"></span>
									<span class="block h-full bg-danger" style="width:{(test.failed / total.total) * 100}%"></span>
								</span>
							{/if}
							{#if stalled}
								<span data-test-stalled><Status variant="plain" tone="warn" label={stalled} /></span>
							{/if}
							{#if test.state === "running" && test.current}
								<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={test.current} data-test-current>Now: <span class="font-mono">{test.current}</span></span>
							{/if}
							{#if test.state === "running" && !hasCounts(test)}
								<!-- Output no reader knows: its last line and how old it is, never a count. -->
								{#if test.lastLine}
									<span class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" title={test.lastLine} data-test-last-line>{test.lastLine}</span>
									{#if !stalled}<span class="text-(length:--text-sm)/(--lh) tabular-nums text-(--text-2)" data-test-last-age>{lastOutputText(test, now)}</span>{/if}
								{:else if test.lastReportAt === null}
									<span class="min-w-0 break-words text-(length:--text-sm)/(--lh) text-(--text-2)" data-test-unread>Its output is not read: it was started without <span class="font-mono">yard run</span>.</span>
								{:else}
									<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-test-last-line>No output yet</span>
								{/if}
							{/if}
							{#if onBase}
								<!-- The same command on the base branch (`yard tests base`): which failures were there before this change. -->
								<span class={["min-w-0 break-words text-(length:--text-sm)/(--lh)", test.base?.state === "checked" && test.base.new.length > 0 ? "text-danger-text" : "text-(--text-2)"]} data-test-base={test.base?.state ?? "unchecked"}>{onBase}</span>
							{/if}
							{#if oncheckbase && test.id && canCheckOnBase(row)}
								{@const runId = test.id}
								{@const asked = checkingBase.includes(runId)}
								{@const branch = test.base?.branch ?? row.baseBranch}
								<button
									type="button"
									class="my-0.5 flex h-7 w-fit cursor-pointer items-center gap-1 rounded-(--r-2) border border-line-strong bg-transparent px-2 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) disabled:cursor-default disabled:opacity-60"
									disabled={asked}
									title="Run this command again on {branch}, to tell which failures were there before this change"
									aria-label="Check {row.command} on {branch}"
									data-test-check-base
									onclick={() => oncheckbase(runId)}><Icon name="git-branch" size={14} />{asked ? "Starting…" : test.base?.state === "no_result" ? `Try again on ${branch}` : `Check on ${branch}`}</button
								>
							{/if}
							{#if test.failed > 0 && test.failures.length > 0}
								<button
									type="button"
									class="-ml-1 flex min-h-6 w-fit cursor-pointer items-center gap-1 rounded-(--r-2) border-0 bg-transparent px-1 text-(length:--text-sm)/(--lh) text-fg underline-offset-2 hover:underline"
									aria-expanded={listed}
									aria-controls="failures-{row.id}"
									data-test-failures-toggle
									onclick={() => (opened = { ...opened, [row.id]: !listed })}
								>
									<Icon name={listed ? "chevron-down" : "chevron-right"} size={14} class="flex-none" />{listed ? "Hide" : "Show"} {test.failed === 1 ? "the failing test" : `${test.failed} failing tests`}
								</button>
								{#if listed}
									<ul class="m-0 flex list-none flex-col gap-1 p-0 pb-1" id="failures-{row.id}" data-test-failures>
										{#each test.failures as failure, i (i)}
											<li class="min-w-0 break-words font-mono text-(length:--text-sm)/(--lh) text-fg" data-test-failure data-test-also-on-base={alsoOnBase.has(failureLine(failure)) || undefined}>
												{failureLine(failure)}{#if alsoOnBase.has(failureLine(failure))}<span class="font-sans text-(--text-2)">{` · also on ${test.base?.branch}`}</span>{/if}
											</li>
										{/each}
										{#if test.failed > test.failures.length}
											<li class="text-(length:--text-sm)/(--lh) text-(--text-2)">and {test.failed - test.failures.length} more</li>
										{/if}
									</ul>
								{/if}
							{/if}
						{/if}
					</span>
				</span>
				{#if onopen && row.state === "running" && row.ports?.length}
					<span class="mt-3 flex flex-none items-center gap-1" data-background-ports>
						{#each row.ports as port (port)}
							{@render openButton(port, row.command)}
						{/each}
					</span>
				{/if}
				{#if onstop && row.state === "running" && row.stoppable !== false}
					<button
						type="button"
						class="mt-3 flex h-7 flex-none cursor-pointer items-center gap-1 rounded-(--r-2) border border-line-strong bg-transparent px-2 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) disabled:cursor-default disabled:opacity-60"
						disabled={halting}
						title="Stop this process only; the others go on"
						aria-label="Stop {row.command}"
						data-background-stop
						onclick={() => onstop(row.id)}><Icon name="square" size={14} />Stop</button
					>
				{/if}
			</li>
		{/each}
	</ul>
	{#if onopen && listening.length > 0}
		<ul class="m-0 flex list-none flex-col gap-0.5 p-0" aria-label="Also listening in the box" data-background-listening>
			{#each listening as item (item.port)}
				<li class="flex min-w-0 items-center gap-1.5 rounded-(--r-2) py-1 pl-1.5 pr-1 hover:bg-(--hover)" data-background-listening-port={item.port}>
					<Icon name="globe" size={14} class="flex-none text-(--text-2)" />
					<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={item.command}>Port <span class="font-mono text-fg">{item.port}</span>{item.command ? ` · ${item.command}` : ""}</span>
					{@render openButton(item.port, item.command)}
				</li>
			{/each}
		</ul>
	{/if}
	{#if note}
		<p class="m-0 px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-background-note>{note}</p>
	{/if}
</section>

{#snippet openButton(port: number, what: string)}
	<button
		type="button"
		class="flex h-7 flex-none cursor-pointer items-center gap-1 rounded-(--r-2) border border-line-strong bg-transparent px-2 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover)"
		title="Open port {port} in a new tab, signed in as you"
		aria-label="Open port {port} of {what}"
		data-background-open={port}
		onclick={() => onopen?.(port)}><Icon name="external-link" size={14} />:{port}</button
	>
{/snippet}
