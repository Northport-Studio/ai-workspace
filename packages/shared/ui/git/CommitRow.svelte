<script lang="ts">
	/*
	 * A commit in a log on Pane's `.p-commit` (F27): its graph row, refs and message, author and time, the short sha.
	 * Enter or a click opens it; the sha copies itself.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import GraphLane from "./GraphLane.svelte";
	import type { Lane } from "./git.ts";

	export interface CommitRef {
		name: string;
		kind?: "head" | "tag" | "branch" | "remote";
	}

	interface Props {
		sha: string;
		message: string;
		author: string;
		/** A short time ("2h") or an ISO time, shown as it is given. */
		at: string;
		refs?: CommitRef[];
		stat?: { add: number; del: number };
		lane?: Lane[];
		signed?: boolean;
		selected?: boolean;
		onOpen?: (sha: string) => void;
		onCopySha?: (sha: string) => void;
		actions?: Snippet;
		class?: string;
	}

	let { sha, message, author, at, refs = [], stat, lane, signed = false, selected = false, onOpen, onCopySha, actions, class: klass = "" }: Props = $props();

	const subject = $derived(message.split("\n")[0] ?? "");
	const short = $derived(sha.slice(0, 7));
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	class="p-commit {klass}"
	class:is-selected={selected}
	class:pl-2.5={!lane}
	role="listitem"
	tabindex={onOpen ? 0 : undefined}
	aria-current={selected ? "true" : undefined}
	data-sha={sha}
	onclick={() => onOpen?.(sha)}
	onkeydown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen?.(sha)}
>
	{#if lane}<GraphLane lanes={lane} />{:else}<span></span>{/if}
	<span class="p-commit-msg" title={message}>
		{#each refs as ref (ref.name)}<span class="p-commit-ref" class:head={ref.kind === "head"} class:tag={ref.kind === "tag"}>{ref.name}</span>{/each}{subject}
	</span>
	<span class="p-commit-meta">
		{#if stat}<span class="p-diffstat"><span class="add">+{stat.add}</span> <span class="del">-{stat.del}</span></span>{/if}
		{#if signed}<span title="Signed"><Icon name="check" size={12} label="Signed" /></span>{/if}
		<span>{author}</span><span>{at}</span>
		{#if actions}{@render actions()}{/if}
	</span>
	{#if onCopySha}
		<button type="button" class="p-commit-sha" title="Copy {sha}" aria-label="Copy sha {short}" onclick={(e) => { e.stopPropagation(); onCopySha(sha); }}>{short}</button>
	{:else}
		<span class="p-commit-sha">{short}</span>
	{/if}
</div>
