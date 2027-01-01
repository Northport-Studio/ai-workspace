<script lang="ts">
	/*
	 * A test run's banner (A59): "Test run · step 6 of 6 · 16 min · Claude · gpu-box · posts only to you", the
	 * pass and warn counts, and Stop while it runs (Dismiss once it is done). Stateless: `test-run.svelte.ts`.
	 */
	import { Banner, Button, Icon } from "@yard/shared/ui";
	import type { TestRunView } from "./test-run.svelte.ts";

	interface Props {
		view: TestRunView;
		/** Who started it ("You", "Claude"). */
		by: string | null;
		/** Where it runs. */
		runner: string | null;
		busy: boolean;
		onstop: () => void;
		ondismiss: () => void;
	}

	let p: Props = $props();

	const END_WORDS: Record<string, string> = { passed: "passed", failed: "failed", error: "could not run", stopped: "stopped" };
	const tone = $derived(p.view.live ? "info" : p.view.failed || p.view.status === "failed" || p.view.status === "error" ? "red" : p.view.warned || p.view.status === "stopped" ? "amber" : "info");
	const parts = $derived([p.view.of ? `step ${p.view.step} of ${p.view.of}` : null, p.view.elapsed, p.by, p.runner, "posts only to you"].filter((x): x is string => !!x));
</script>

<Banner {tone} data-test-run={p.view.status}>
	<b>Test run{p.view.live ? "" : ` ${END_WORDS[p.view.status] ?? p.view.status}`}</b>
	{#each parts as part (part)}<span class="sep" aria-hidden="true">·</span><span>{part}</span>{/each}
	{#if p.view.live && p.view.current}<span class="p-c3 now">· {p.view.current}</span>{/if}
	{#snippet action()}
		<span class="count ok" title="Steps passed"><Icon name="circle-check" size={14} />{p.view.passed}</span>
		<span class="count warn" title="Steps that warned or were skipped"><Icon name="triangle-alert" size={14} />{p.view.warned}</span>
		{#if p.view.failed}<span class="count bad" title="Steps failed"><Icon name="circle-x" size={14} />{p.view.failed}</span>{/if}
		{#if p.view.live}
			<Button size="sm" icon="square" disabled={p.busy} onclick={p.onstop} data-test-run-stop>Stop</Button>
		{:else}
			<Button size="sm" variant="ghost" onclick={p.ondismiss} data-test-run-dismiss>Dismiss</Button>
		{/if}
	{/snippet}
</Banner>

<style>
	.sep {
		margin: 0 6px;
		color: var(--text-3);
	}
	.now {
		margin-left: 6px;
	}
	.count {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-variant-numeric: tabular-nums;
		margin-right: 6px;
	}
	.ok {
		color: var(--success-text);
	}
	.warn {
		color: var(--warning-text);
	}
	.bad {
		color: var(--danger-text);
	}
</style>
