<script lang="ts">
	import type { StepResult } from "../../src/contract/monitors.ts";
	import { cx } from "../cx.ts";
	import Status, { type StatusTone } from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		/** The run's step results, in order. */
		steps: StepResult[];
		/** Steps that have not reported yet (a run under way): drawn as waiting, by name. */
		waiting?: string[];
		/** The step whose response is open beside the list. */
		selected?: number | null;
		onselect?: (index: number) => void;
	}

	let { steps, waiting = [], selected = null, onselect }: Props = $props();

	const WORD: Record<StepResult["status"], { label: string; tone: StatusTone }> = {
		passed: { label: "Passed", tone: "ok" },
		failed: { label: "Failed", tone: "danger" },
		timeout: { label: "Timed out", tone: "danger" },
		error: { label: "Error", tone: "danger" },
		skipped: { label: "Skipped", tone: "neutral" },
	};
	const ms = (v: number | null) => (v === null ? "" : v < 1000 ? `${v} ms` : `${(v / 1000).toFixed(1)} s`);
	const text = (v: unknown) => (v === undefined ? "nothing" : typeof v === "string" ? v : JSON.stringify(v));
	/** "Status code equals 200: got 502". */
	const describe = (r: StepResult["assertionResults"][number]) => {
		const what = r.type === "status_code" ? "Status code" : r.type === "response_time" ? "Response time" : r.type === "response_schema" ? "Response matches the schema" : (r.target ?? r.type);
		if (r.type === "response_schema") return r.passed ? what : `${what}: ${text(r.actual)}`;
		return `${what} ${r.type === "response_time" ? "below" : r.type === "field_exists" ? "exists" : "equals"}${r.type === "field_exists" ? "" : ` ${text(r.expected)}`}${r.passed ? "" : `: got ${text(r.actual)}`}`;
	};
</script>

<ol class="m-0 flex list-none flex-col gap-2 p-0" data-run-timeline>
	{#each steps as step (step.index)}
		{@const word = WORD[step.status]}
		{@const failed = step.assertionResults.filter((r) => !r.passed)}
		<li>
			<button
				type="button"
				class={cx("flex w-full min-w-0 flex-col gap-1.5 rounded-(--r-2) border p-3 text-left transition-colors duration-150", selected === step.index ? "border-line-strong bg-(--press)" : "border-line bg-(--panel) hover:bg-(--hover)")}
				aria-current={selected === step.index ? "step" : undefined}
				data-run-step={step.index}
				data-step-status={step.status}
				onclick={() => onselect?.(step.index)}
			>
				<span class="flex min-w-0 items-center gap-2">
					<Status label={word.label} tone={word.tone} />
					<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-fg"><span class="font-semibold">{step.method}</span> {step.url}</span>
					{#if step.isCleanup}<Tag>Cleanup</Tag>{/if}
					<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{[step.statusCode ?? "", ms(step.responseTimeMs)].filter(Boolean).join(", ")}</span>
				</span>
				{#if step.name}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{step.index + 1}. {step.name}{(step.attempts ?? 1) > 1 ? `, attempt ${step.attempts}` : ""}</span>{/if}
				{#if step.status === "skipped"}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{step.skipReason === "condition" ? "Its condition was false." : "An earlier step failed."}</span>
				{:else if step.error}
					<span class="break-words text-(length:--text-sm)/(--lh) text-danger-text">{step.failureSource === "runner" ? "The computer could not reach it: " : ""}{step.error}</span>
				{/if}
				{#if failed.length}
					<ul class="m-0 flex list-none flex-col gap-0.5 p-0">
						{#each failed as result, i (i)}<li class="break-words text-(length:--text-sm)/(--lh) text-danger-text">{describe(result)}</li>{/each}
					</ul>
				{:else if step.assertionResults.length && step.status === "passed"}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{step.assertionResults.length} {step.assertionResults.length === 1 ? "check" : "checks"} passed</span>
				{/if}
			</button>
		</li>
	{/each}
	{#each waiting as name, i (i)}
		<li class="flex min-w-0 items-center gap-2 rounded-(--r-2) border border-dashed border-line p-3" data-run-waiting>
			<Status label={i === 0 ? "Running" : "Waiting"} tone={i === 0 ? "info" : "neutral"} />
			<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{name}</span>
		</li>
	{/each}
</ol>
