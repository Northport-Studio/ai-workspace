<script lang="ts" module>
	export type RemoteSessionState = "starting" | "running" | "done" | "failed" | "stopped";

	export interface RemoteSessionView {
		title: string;
		agent: string;
		computer: string;
		/** Its folder on that computer, as the box sees it; null until the computer made it. */
		folder: string | null;
		state: RemoteSessionState;
		/** The end of what the agent is saying now. */
		text: string;
		steps: { label: string; done: boolean; ok?: boolean }[];
		/** The last lines its commands printed. */
		output: string[];
		summary: string | null;
	}
</script>

<script lang="ts">
	/*
	 * An agent working on another computer, live in the chat that called it (plan 20): what it says, its last steps and
	 * what its commands print, while it runs; a summary once it ends, opened again on demand. Its folder there is kept
	 * for review.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import Status, { type StatusTone } from "../Status.svelte";

	interface Props {
		session: RemoteSessionView;
		/** Its details shown after it ended (while it runs they always are). */
		expanded?: boolean;
		busy?: boolean;
		ontoggle?: () => void;
		onstop?: () => void;
		onopen?: () => void;
	}

	let { session, expanded = false, busy = false, ontoggle, onstop, onopen }: Props = $props();

	const live = $derived(session.state === "starting" || session.state === "running");
	const open = $derived(live || expanded);
	const STATUS: Record<RemoteSessionState, { label: string; tone: StatusTone }> = {
		starting: { label: "Starting", tone: "info" },
		running: { label: "Running", tone: "info" },
		done: { label: "Done", tone: "ok" },
		failed: { label: "Failed", tone: "danger" },
		stopped: { label: "Stopped", tone: "neutral" },
	};
</script>

<section class="w-full min-w-0 max-w-[640px] overflow-hidden rounded-(--r-3) border border-line-strong" data-remote-session={session.state} aria-label="{session.agent} on {session.computer}">
	<header class="flex min-w-0 flex-wrap items-center gap-2 border-b border-line-strong bg-(--hover) px-3 py-2 text-(length:--text-sm)/(--lh)">
		<Icon name="monitor" size={16} class="flex-none text-(--text-2)" />
		<span class="min-w-0 flex-1 truncate font-medium text-fg" title={session.title}>{session.agent} on {session.computer}</span>
		<Status label={STATUS[session.state].label} tone={STATUS[session.state].tone} />
	</header>
	<div class="flex flex-col gap-2 px-3 py-2.5">
		<p class="m-0 min-w-0 truncate text-(length:--text-sm)/(--lh) text-fg" title={session.title}>{session.title}</p>
		<p class="m-0 flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-remote-session-folder={session.folder ?? ""}>
			<Icon name="folder" size={14} class="flex-none" />
			{#if session.folder}<code class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh)" title={session.folder}>{session.folder}</code>{:else}<span>Its folder is being made…</span>{/if}
		</p>
		{#if !live && session.summary}
			<p class="m-0 whitespace-pre-wrap break-words text-(length:--text-sm)/(--lh) text-fg" data-remote-session-summary>{session.summary}</p>
		{/if}
		{#if open}
			{#if session.text}
				<p class="m-0 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-(length:--text-sm)/(--lh) text-fg" data-remote-session-text>{session.text}</p>
			{:else if live}
				<span class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={12} />{session.state === "starting" ? `Starting on ${session.computer}…` : "Working…"}</span>
			{/if}
			{#if session.steps.length}
				<ul class="m-0 flex list-none flex-col gap-1 p-0" data-remote-session-steps>
					{#each session.steps as step, i (i)}
						<li class="flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
							{#if !step.done}<Spinner size={12} />{:else}<Icon name={step.ok === false ? "x-circle" : "check-circle"} size={14} class="flex-none {step.ok === false ? 'text-danger-text' : 'text-ok-text'}" />{/if}
							<span class="min-w-0 truncate">{step.label}</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if session.output.length}
				<pre class="m-0 max-h-32 overflow-auto rounded-(--r-2) bg-(--sunken) px-2 py-1.5 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-remote-session-output>{session.output.join("\n")}</pre>
			{/if}
		{/if}
	</div>
	<footer class="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
		{#if live && onstop}<Button size="sm" variant="ghost" disabled={busy} onclick={onstop}><span data-remote-session-stop>Stop</span></Button>{/if}
		{#if !live && ontoggle}<Button size="sm" variant="ghost" onclick={ontoggle}><span data-remote-session-toggle>{expanded ? "Hide details" : "Show details"}</span></Button>{/if}
		{#if onopen}<Button size="sm" variant="ghost" onclick={onopen}><span data-remote-session-open>Open its chat</span></Button>{/if}
	</footer>
</section>
