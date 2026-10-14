<script lang="ts">
	/*
	 * The composer of a board's doc (and of a prototype's page) on its state: `DocComposer` with what the main chat's
	 * composer has too in Ask mode, for the chat it goes to (`composer.target`): the agent and model picker, that chat's
	 * queue (edit, steer, take back, clear), Steer and Queue while its agent works, `/` commands and what the chat used.
	 */
	import { goto } from "$app/navigation";
	import { DocComposer, ModelPicker, Popover } from "@yard/shared/ui";
	import { chatCommands } from "#lib/chat/composer-commands.ts";
	import type { DocComposerState } from "./composer.svelte.ts";

	interface Props {
		composer: DocComposerState;
		/** "Your computer" in Attach: the page's file input. */
		onpickfiles: () => void;
		/** Refine on a prototype's page: "Round 24 · 6 comments". */
		roundChip?: string;
		phone: boolean;
	}

	let { composer, onpickfiles, roundChip, phone }: Props = $props();

	const board = $derived(composer.board);
	const session = $derived(composer.session);
	const agent = $derived(composer.agent);
	const ask = $derived(composer.mode === "ask");
	const target = $derived(ask ? composer.target : null);
	const me = $derived(session.user.id);
	const owner = $derived(session.isOwner);
	let root = $state<HTMLElement>();
	let pickerAnchor = $state<HTMLElement | null>(null);

	const queued = $derived(
		(target?.queue ?? []).map((item) => ({
			id: item.id,
			text: `${item.held ? "Waiting for AI usage: " : ""}${item.author.id === me ? item.text : `${item.author.name}: ${item.text}`}`,
			removable: item.author.id === me || owner,
			steerable: !!target?.live?.canSteer && item.steerable && !item.pending && (item.author.id === me || owner),
			steering: item.steering,
			editable: item.editable && !item.pending && (item.author.id === me || owner),
			editing: target?.editing?.id === item.id,
		})),
	);

	const commands = $derived(
		ask && !board.readOnly
			? chatCommands({
					running: !!composer.sending,
					stop: () => void composer.stop(),
					model: () => (pickerAnchor = root?.querySelector<HTMLElement>("[data-composer-model]") ?? null),
					attach: () => ((composer.attachOpen = true), (composer.contextOpen = false)),
					spec: () => (composer.mode = "spec"),
					newChat: () => composer.chats.newChat(),
					discard: () => composer.discard(),
				})
			: [],
	);

	// What the conversation used, and the owner's plan limits, as in the main chat.
	let usageOpen = $state(false);
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});
	const usage = $derived(target?.usage);
</script>

<div class="contents" bind:this={root}>
	<DocComposer
		text={composer.shownText}
		ontext={(value) => composer.setText(value)}
		placeholder={composer.placeholder}
		chip={composer.chip}
		{roundChip}
		context={composer.context}
		contextOpen={composer.contextOpen}
		oncontextopen={(open) => ((composer.contextOpen = open), open && ((composer.attachOpen = false), composer.openSearch(false)))}
		onremovecontext={(id) => composer.removeContext(id)}
		notRead={composer.notRead}
		attachments={composer.attachmentViews}
		onremoveattachment={(id) => composer.removeAttachment(id)}
		onretry={(id) => composer.retry(id)}
		transcribed={composer.transcribed}
		attachOpen={composer.attachOpen}
		onattachopen={(open) => ((composer.attachOpen = open), open && (composer.contextOpen = false))}
		onattach={(kind) => void composer.attachFrom(kind, onpickfiles)}
		search={{ open: composer.search.open, query: composer.search.query, items: composer.searchItems, active: composer.search.active }}
		onsearch={(open) => composer.openSearch(open)}
		onsearchquery={(query) => (composer.search = { ...composer.search, query, active: 0 })}
		onsearchpick={(id) => composer.pick(id)}
		onsearchmove={(by) => composer.moveSearch(by)}
		modes={composer.modes}
		mode={composer.mode}
		onmode={(mode) => (composer.mode = mode)}
		specify={{ open: composer.specifyOpen, prefs: composer.prefs, summary: composer.specifySummary }}
		onspecify={(open) => (composer.specifyOpen = open)}
		onprefs={(prefs) => composer.setPrefs(prefs)}
		canSend={composer.canSend}
		sending={composer.sending}
		onsend={() => void composer.send()}
		onstop={() => void composer.stop()}
		offline={!composer.online}
		queued={composer.queued && composer.online}
		expanded={composer.expanded}
		onexpand={() => (composer.expanded = !composer.expanded)}
		dictating={composer.dictation.listening}
		ondictate={() => composer.dictate()}
		onfiles={(files) => composer.addFiles(files)}
		{phone}
		disabled={board.readOnly}
		modelLabel={composer.takesModel ? agent.label : undefined}
		onpickmodel={(anchor) => (pickerAnchor = pickerAnchor ? null : anchor)}
		waiting={queued}
		onremovequeued={board.readOnly ? undefined : (id) => void target?.unqueue(id)}
		onclearqueued={board.readOnly ? undefined : () => void target?.clearQueue(owner)}
		onsteerqueued={board.readOnly ? undefined : (id) => void target?.steer(id)}
		oneditqueued={board.readOnly ? undefined : (id) => composer.editQueued(id)}
		editing={composer.editing}
		oncanceledit={() => composer.cancelEdit()}
		onsteer={ask && !board.readOnly && (!target || (target.mine && target.live?.canSteer)) ? () => void composer.steer() : undefined}
		{commands}
		usage={usage ? { totals: usage.totals, windows: usage.limits?.windows ?? [], observedAt: usage.limits?.observedAt ?? null, now, open: usageOpen, ontoggle: (open) => ((usageOpen = open), open && (now = Date.now())) } : undefined}
	/>
</div>

{#if pickerAnchor}
	<Popover anchor={pickerAnchor} placement="top-start" width={280} padding={0} label="Agent and model" onclose={() => (pickerAnchor = null)}>
		<div data-chat-picker>
			<ModelPicker
				agents={agent.agents}
				agent={agent.provider ?? ""}
				model={agent.model}
				effort={agent.effort}
				efforts={agent.efforts}
				onselect={(provider, model) => {
					agent.select(provider, model);
					pickerAnchor = null;
				}}
				oneffort={(effort) => agent.setEffort(effort)}
				onconnect={() => {
					pickerAnchor = null;
					void goto("/account#agents");
				}}
			/>
		</div>
	</Popover>
{/if}
