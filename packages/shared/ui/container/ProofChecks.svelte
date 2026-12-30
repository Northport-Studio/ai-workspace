<script lang="ts" module>
	export interface ProofCheck {
		id: string;
		/** What was checked: "Tests", "Pull request", or the command run. */
		label: string;
		state: "passed" | "failed" | "running";
		/** What it says, after its icon: "14 pass", "#482, no conflicts"; else Passed, Failed or Running. */
		note?: string;
		/** The label is a command: in the code font. */
		code?: boolean;
		href?: string;
	}
</script>

<script lang="ts">
	/* What proves the work, above the diff it is about: one card, each check its name, then an icon and a word. */
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		checks: ProofCheck[];
	}

	let { checks }: Props = $props();
	const WORD = { passed: "Passed", failed: "Failed", running: "Running" } as const;
	const TONE = { passed: "text-ok-text", failed: "text-danger-text", running: "text-ok-text" } as const;
</script>

{#if checks.length}
	<ul class="m-0 flex min-w-0 list-none flex-wrap gap-x-5 gap-y-1 rounded-(--r-3) border border-line bg-(--panel) px-3 py-2" aria-label="Checks" data-proof-checks={checks.length}>
		{#each checks as check (check.id)}
			<li class="flex min-h-7 min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh)" data-proof-check={check.state}>
				<span class={["min-w-0 truncate text-(--text-2)", check.code && "font-mono"]} title={check.label}>{check.label}</span>
				<span class={["flex min-w-0 items-center gap-1.5 font-medium", TONE[check.state]]}>
					{#if check.state === "running"}<Spinner size={14} tone="current" />{:else}<Icon name={check.state === "passed" ? "check-circle" : "x-circle"} size={16} class="flex-none" />{/if}
					{#if check.href}<a href={check.href} target="_blank" rel="noopener noreferrer" class="truncate text-current no-underline hover:underline">{check.note ?? WORD[check.state]}</a>{:else}<span class="truncate">{check.note ?? WORD[check.state]}</span>{/if}
				</span>
			</li>
		{/each}
	</ul>
{/if}
