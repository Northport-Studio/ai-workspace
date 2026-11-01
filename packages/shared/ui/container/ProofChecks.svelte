<script lang="ts" module>
	export interface ProofCheck {
		id: string;
		label: string;
		state: "passed" | "failed" | "running";
		note?: string;
	}
</script>

<script lang="ts">
	/* What was run to prove the work, above the diff it is about: a command that passed, or failed, with what it says. */
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		checks: ProofCheck[];
	}

	let { checks }: Props = $props();
	const WORD = { passed: "Passed", failed: "Failed", running: "Running" } as const;
</script>

{#if checks.length}
	<ul class="m-0 flex min-w-0 list-none flex-col rounded-panel border border-line bg-surface p-0" aria-label="Checks" data-proof-checks={checks.length}>
		{#each checks as check (check.id)}
			<li class="flex min-h-10 min-w-0 items-center gap-2.5 border-b border-line px-3.5 py-2 text-small last:border-b-0" data-proof-check={check.state}>
				{#if check.state === "running"}<Spinner size={14} />{:else}<Icon name={check.state === "passed" ? "check-circle" : "warning"} size={16} class={["flex-none", check.state === "passed" ? "text-ok-text" : "text-danger-text"].join(" ")} />{/if}
				<span class="min-w-0 flex-1 truncate font-mono text-fg" title={check.label}>{check.label}</span>
				<span class={["flex-none font-medium", check.state === "passed" ? "text-ok-text" : check.state === "failed" ? "text-danger-text" : "text-fg-muted"]}>{check.note ?? WORD[check.state]}</span>
			</li>
		{/each}
	</ul>
{/if}
