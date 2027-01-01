<script lang="ts">
	import { tick } from "svelte";
	import { AskPanel, agentName, type AskLine } from "@yard/shared/ui";
	import type { ConversationMessageDto } from "@yard/shared/contract";
	import { askComposer } from "#lib/ask/ask-composer.svelte.ts";
	import { askRunCard } from "#lib/ask/ask-run-card.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import Composer from "#lib/composer/Composer.svelte";
	import { composerModel } from "#lib/composer/sources.svelte.ts";
	import { getPanelState } from "./panel.svelte.ts";
	import { plainBody, type AskContext, type AskSession } from "./ask.svelte.ts";

	/**
	 * The right panel's Ask tab (plan F39, W39; Pane's `.p-askpanel` parts): who answers (a model picker over the
	 * person's agent accounts, the project's default agent first), "Looking at" chips (the page's object, what the page
	 * registered with `askContext`, and what was linked here, each removable for the next question), the conversation and
	 * the composer: Link an object…, `@` agents and `#` objects. Enter asks; Shift+Enter is a new line.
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

	const panel = getPanelState();

	// ui-state: the panel, to focus its composer
	let root = $state<HTMLElement | null>(null);
	// ui-state: the conversation's scroller, kept at the newest message
	let body = $state<HTMLElement | null>(null);

	/** Link an object…, `@` agents and `#` objects (the text stays `ask.draft`). */
	const extras = $derived(askComposer(ask));
	const model = $derived(composerModel(() => ask.defaultAgent));

	$effect(() => {
		if (focus > 0) void tick().then(() => root?.querySelector<HTMLTextAreaElement>("textarea")?.focus());
	});
	$effect(() => {
		void ask.messages.length;
		void ask.waiting;
		void tick().then(() => body?.scrollTo({ top: body.scrollHeight }));
	});

	// The run an answer reports, with the research it used (W19): links are made in the shell's scope.
	const shell = getShellState();
	const place = $derived({
		org: shell?.slug ?? "",
		scope: shell?.linkScope ?? "all",
		projectId: shell?.project?.id ?? null,
		keyOf: (id: string) => shell?.projects.find((p) => p.id === id)?.key ?? null,
	});
	const runsOf = (m: ConversationMessageDto) => {
		const card = askRunCard(m, place);
		return card ? [card] : undefined;
	};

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
			runs: runsOf(m),
		})),
	);
	/** The picker: what Ask sends to; a pick changes who is asked. */
	const picker = $derived.by(() => {
		const p = model.props;
		if (!p) return null;
		const value = ask.chosen ? (p.accounts.find((a) => a.agent === ask.chosen) ?? p.value) : p.value;
		return { ...p, value, onchange: (v: typeof value) => (p.onchange(v), ask.choose(v.agent)) };
	});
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
		subtitle={context?.title ? `About ${context.title}` : undefined}
		model={picker}
		ondrop={(ref) => extras.drop(ref)}
		onrestore={(ref) => ask.registry.restore(ref)}
		onopenchat={() => void ask.openInChat()}
		onnew={() => ask.newChat()}
		onclose={panel ? () => panel.close() : undefined}
		bind:body
	>
		{#snippet composer()}
			<Composer
				value={ask.draft}
				oninput={(v, caret) => extras.input(v, caret)}
				onSubmit={() => void extras.send(context)}
				submitLabel="Ask"
				sources={["link"]}
				objects={extras.objects.props}
				trigger={extras.box.trigger}
				suggestions={extras.box.suggestions}
				caret={extras.box.caret}
				onpick={(s) => extras.pick(s)}
				ondismiss={() => extras.box.dismiss()}
				busy={ask.sending}
				ready={!!ask.draft.trim() && !ask.sending}
				placeholder="Ask {agentName(ask.agent)}… @ an agent, # an object"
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
