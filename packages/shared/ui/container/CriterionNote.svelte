<script lang="ts">
	import { cx } from "../cx.ts";

	interface Failure {
		kind: "test" | "type";
		file: string;
		name: string;
	}

	interface Props {
		/** The agent's `Open:` reason for leaving the criterion unticked. */
		reason: string | null;
		/** Fails only because of failures its base branch has too (`yard tests compare --for`). */
		blocked?: { repo: string; branch: string; baseSha: string; failures: Failure[]; count: number; conflict: boolean } | null;
		/** The list of the base branch's failures is showing. */
		expanded?: boolean;
		ontoggle?: () => void;
	}

	let { reason, blocked = null, expanded = false, ontoggle }: Props = $props();

	/** `src/a.ts › TS2322: Type …`, `e2e/notes.test.ts › notes › keeps a title`. */
	const label = (f: Failure) => `${f.file ? `${f.file} › ` : ""}${f.kind === "type" ? f.name.replace(/^(TS\d+):/, "$1: ") : f.name.replaceAll(" > ", " › ")}`;
</script>

<!-- Beside an unticked criterion in the spec: why it is open. Blocked by the base branch, it is a badge that opens to what fails there. -->
{#if blocked}
	<span class={cx("criterion-note max-w-full align-baseline", expanded ? "flex flex-col items-start" : "inline")} contenteditable="false" data-criterion-note="blocked">
		<button
			type="button"
			class={cx("ml-[6px] inline-flex items-center gap-[5px] rounded-[5px] border border-amber-tint/40 bg-amber-tint/14 px-[6px] py-[0] align-baseline font-sans text-[11.5px] leading-[1.6] font-medium text-paper-amber hover:border-amber-tint/70", expanded && "border-amber-tint/70")}
			aria-expanded={expanded}
			title={blocked.conflict ? `The base moved; update ${blocked.repo} from ${blocked.branch} to re-check` : `Fails only because of ${blocked.count} ${blocked.count === 1 ? "failure" : "failures"} that ${blocked.branch} has too; Yard re-checks it when ${blocked.branch} moves`}
			onclick={() => ontoggle?.()}
		>
			Blocked by base branch<span class="font-normal text-ink-4">· {blocked.conflict ? "base moved; update from base to re-check" : `${blocked.count} on ${blocked.branch}`}</span><span class="text-[9px]" aria-hidden="true">{expanded ? "▴" : "▾"}</span>
		</button>
		{#if expanded}
			<span class="mt-[5px] ml-[6px] flex max-w-full flex-col gap-[3px] rounded-[7px] border border-paper-line bg-paper-panel px-[9px] py-[7px] font-sans text-[11.5px] leading-[1.45] text-ink-3" data-criterion-failures>
				{#if blocked.conflict}<span class="text-paper-amber">The base moved; update {blocked.repo} from {blocked.branch} to re-check.</span>{/if}
				<span class="text-ink-4">{blocked.repo} · {blocked.branch}@<span class="font-mono">{blocked.baseSha.slice(0, 7)}</span> · {blocked.count} failing on the base too</span>
				{#each blocked.failures as failure, i (i)}
					<span class="min-w-0 break-words font-mono text-[11px] text-ink-2">{label(failure)}</span>
				{/each}
				{#if blocked.count > blocked.failures.length}<span class="text-ink-4">and {blocked.count - blocked.failures.length} more</span>{/if}
			</span>
		{/if}
	</span>
{:else if reason}
	<span class="criterion-note ml-[6px] font-sans text-[12px] text-ink-4 italic" contenteditable="false" data-criterion-note="open">Open: {reason}</span>
{/if}
