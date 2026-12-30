<script lang="ts" module>
	/** Where a called action's run stands, as the card says it. */
	export type ActionCallState =
		| { kind: "loading" }
		| { kind: "running"; text?: string }
		| { kind: "done"; text: string; folder?: string | null }
		| { kind: "waiting"; label: string; detail?: string; canApprove: boolean }
		| { kind: "failed"; error: string };
</script>

<script lang="ts">
	/*
	 * In a chat, under the agent's message: an action it called as a tool. The tool's name with its badges and "Action,
	 * from the workspace", the parameters it passed as a two-column list, and the run as it goes: running, "Done in 41 s ·
	 * 12 files in files/screenshots/out/" with a link to the run, "Waiting for your approval" with Open run and Approve
	 * (only for someone who may approve), or Failed with the error. Always a word with its tone, never a colour alone.
	 */
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		toolName: string;
		params: Record<string, string>;
		state: ActionCallState;
		/** The run's page, and its name for the link ("Run 3"). */
		runHref: string;
		runLabel: string;
		busy?: boolean;
		error?: string | null;
		onapprove?: () => void;
		/** Beside the name: the action's badges (Script only, 1 approval). */
		badges?: Snippet;
	}

	let { toolName, params, state, runHref, runLabel, busy = false, error = null, onapprove, badges }: Props = $props();

	const entries = $derived(Object.entries(params));
	const FOOT: Record<ActionCallState["kind"], string> = {
		loading: "bg-bg-subtle text-(--text-2)",
		running: "bg-info-bg text-info-text",
		done: "bg-ok-bg text-ok-text",
		waiting: "bg-warn-bg text-warn-text",
		failed: "bg-danger-bg text-danger-text",
	};
</script>

<div class="flex min-w-0 flex-col overflow-hidden p-card" data-action-call-card={toolName} data-action-call-state={state.kind}>
	<div class="flex min-w-0 flex-wrap items-center gap-2 border-b border-line bg-bg-subtle px-3 py-2">
		<Icon name="zap" size={14} class="flex-none text-(--text-2)" />
		<span class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh) font-semibold">{toolName}</span>
		{#if badges}{@render badges()}{/if}
		<span class="ml-auto text-(length:--text-sm)/(--lh) text-(--text-2)">Action, from the workspace</span>
	</div>
	{#if entries.length}
		<dl class="m-0 grid min-w-0 grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-3 py-3">
			{#each entries as [name, value] (name)}
				<dt class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{name}</dt>
				<dd class="m-0 min-w-0"><code class="inline-block max-w-full break-all rounded-(--r-2) border border-line bg-bg-subtle px-1.5 py-0.5 font-mono text-(length:--text-sm)/(--lh)">{value}</code></dd>
			{/each}
		</dl>
	{/if}
	<div class={cx("flex min-w-0 flex-wrap items-center gap-2 px-3 py-2 text-(length:--text-sm)/(--lh)", FOOT[state.kind])} role="status">
		{#if state.kind === "loading"}
			<Spinner size={10} /><span>Reading the run…</span>
		{:else if state.kind === "running"}
			<Spinner size={10} /><span class="font-semibold">Running</span>{#if state.text}<span>· {state.text}</span>{/if}
			<a href={runHref} class="ml-auto text-current underline underline-offset-2">{runLabel}</a>
		{:else if state.kind === "done"}
			<Icon name="check" size={14} class="flex-none" /><span class="font-semibold">{state.text}</span>
			{#if state.folder}<code class="min-w-0 truncate rounded-(--r-2) bg-(--panel) px-1.5 py-0.5 font-mono text-info-text">{state.folder}</code>{/if}
			<a href={runHref} class="ml-auto text-current underline underline-offset-2">{runLabel}</a>
		{:else if state.kind === "waiting"}
			<Icon name="clock" size={14} class="flex-none" /><span class="font-semibold">{state.label}</span>{#if state.detail}<span>· {state.detail}</span>{/if}
			<span class="ml-auto flex flex-wrap gap-2">
				<Button variant="secondary" size="sm" href={runHref}>Open {runLabel.toLowerCase()}</Button>
				{#if state.canApprove && onapprove}<Button variant="primary" size="sm" loading={busy} onclick={onapprove}>Approve</Button>{/if}
			</span>
		{:else}
			<Icon name="circle-x" size={14} class="flex-none" /><span class="font-semibold">Failed</span><span class="min-w-0 break-words">· {state.error}</span>
			<a href={runHref} class="ml-auto text-current underline underline-offset-2">{runLabel}</a>
		{/if}
	</div>
	{#if error}<p class="m-0 border-t border-line px-3 py-2 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{error}</p>{/if}
</div>
