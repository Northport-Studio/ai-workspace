<script lang="ts">
	/*
	 * The workspace's reviewer ("Who reviews") on a project's diff, in one line of the Changes tab: "Codex is
	 * reviewing…" while it reads, then how many line comments it left, or why it could not review. Nothing waits on it.
	 */
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		state: "reviewing" | "done" | "failed";
		/** The reviewer as the workspace names it: "Codex". */
		agent: string;
		/** Line comments it left. */
		comments?: number;
		/** Its one-line summary, shown as the line's title. */
		summary?: string | null;
		error?: string | null;
	}

	let { state, agent, comments = 0, summary = null, error = null }: Props = $props();
	const text = $derived(state === "reviewing" ? `${agent} is reviewing…` : state === "failed" ? `${agent} could not review${error ? `: ${error}` : ""}` : comments ? `${agent} left ${comments} comment${comments === 1 ? "" : "s"}` : `${agent} reviewed: no comments`);
</script>

<span class={["inline-flex min-w-0 max-w-full items-center gap-1.5 text-(length:--text-sm)/(--lh)", state === "failed" ? "text-danger-text" : "text-(--text-2)"]} title={state === "done" ? (summary ?? undefined) : state === "failed" ? (error ?? undefined) : undefined} aria-live="polite" data-reviewer-status={state}>
	{#if state === "reviewing"}<Spinner />{:else}<Icon name={state === "failed" ? "alert" : "check-circle"} size={14} class={state === "failed" ? "flex-none" : "flex-none text-ok-text"} />{/if}
	<span class="min-w-0 truncate">{text}</span>
</span>
