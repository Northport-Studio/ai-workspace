<script lang="ts">
	import { tick } from "svelte";
	import { AskPanel, agentName, type AskLine } from "@yard/shared/ui";
	import Composer from "#lib/composer/Composer.svelte";
	import { plainBody, type AskContext, type AskSession } from "./ask.svelte.ts";

	/**
	 * The right panel's Ask tab (plan F39, W39; Pane's `.p-askpanel` parts): who answers, "Looking at" chips (the page's
	 * object and what the page registered with `askContext`, each removable for the next question), the conversation
	 * and the composer. Enter asks; Shift+Enter is a new line. "Open in Chat" moves the conversation into Chat.
	 */
	interface Props {
		ask: AskSession;
		/** The page's object: quoted with the question. */
		context: AskContext | null;
		/** Bumped to put the keyboard in the composer. */
		focus: number;
		userId: string | null;
	}

	let { ask, context, focus, userId }: Props = $props();

	// ui-state: the panel, to focus its composer
	let root = $state<HTMLElement | null>(null);
	// ui-state: the conversation's scroller, kept at the newest message
	let body = $state<HTMLElement | null>(null);

	$effect(() => {
		if (focus > 0) void tick().then(() => root?.querySelector<HTMLTextAreaElement>("textarea")?.focus());
	});
	$effect(() => {
		void ask.messages.length;
		void ask.waiting;
		void tick().then(() => body?.scrollTo({ top: body.scrollHeight }));
	});

	const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
	const chips = $derived(ask.chips(context).map((c) => ({ ...c, dropped: ask.registry.dropped(c.ref) })));
	const lines: AskLine[] = $derived(
		ask.messages.map((m) => ({
			id: m.id,
			agent: m.byAgent,
			who: m.byAgent ? (m.agent?.label ?? agentName(ask.agent)) : m.author.id === userId ? "You" : m.author.name,
			seed: m.author.id,
			text: plainBody(m.body).replace(/^@\w+\s+/, ""),
			time: time(m.createdAt),
		})),
	);
</script>

<div class="wrap" bind:this={root}>
	<AskPanel
		agent={ask.agent}
		{chips}
		{lines}
		loading={ask.loading}
		waiting={ask.waiting}
		error={ask.error}
		canOpen={!!ask.conversation && ask.messages.length > 0}
		opening={ask.promoting}
		about={context?.title ?? "this page"}
		ondrop={(ref) => ask.registry.drop(ref)}
		onrestore={(ref) => ask.registry.restore(ref)}
		onopenchat={() => void ask.openInChat()}
		onnew={() => ask.newChat()}
		bind:body
	>
		{#snippet composer()}
			<Composer
				value={ask.draft}
				oninput={(v) => (ask.draft = v)}
				onSubmit={() => void ask.send(context)}
				submitLabel="Ask"
				sources={[]}
				busy={ask.sending}
				ready={!!ask.draft.trim() && !ask.sending}
				placeholder="Ask {agentName(ask.agent)}…"
				label="Ask {agentName(ask.agent)}"
				rows={2}
				compact
			/>
		{/snippet}
	</AskPanel>
</div>

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
	}
</style>
