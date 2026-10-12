<script lang="ts">
	/*
	 * The request field with what it needs from the page: the model picker hanging from its button, dictation into its
	 * text, and "Edit context" opening the picker. Home and the board both mount it over a `RequestDraft`.
	 */
	import { ModelPicker, Popover, RequestField, type RequestKind } from "@yard/shared/ui";
	import { appendDictated, Dictation } from "#lib/chat/dictation.svelte.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import ContextPickerDialog from "./ContextPickerDialog.svelte";
	import type { RequestDraft } from "./request.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		draft: RequestDraft;
		layout: "cards" | "bar";
		placeholder: string;
		autofocus?: boolean;
		/** The kinds offered; all of them when left out. */
		kinds?: RequestKind[];
		onclose?: () => void;
		/** After a request was sent, with what it asked for. */
		onsent?: (kind: RequestKind) => void;
	}

	let { session, draft, layout, placeholder, autofocus = false, kinds, onclose, onsent }: Props = $props();

	const agent = $derived(draft.agent);
	const dictation = new Dictation(() => session.workspace?.orgId ?? null);
	$effect(() => () => dictation.stop());
	let picking = $state(false);
	// The mounted repositories say which ones a request only reads.
	$effect(() => sourcesOf(session.workspace!.id).use());

	async function submit() {
		const kind = draft.kind;
		if (await draft.submit()) onsent?.(kind);
	}
</script>

<RequestField
	{layout}
	{placeholder}
	{autofocus}
	{kinds}
	value={draft.text}
	chips={draft.chips}
	chipsNote={draft.chipsNote}
	kind={draft.kind}
	attachments={draft.attachments}
	modelLabel={agent.label}
	busy={draft.busy}
	blocked={draft.blocked}
	oninput={(value) => (draft.text = value)}
	onkind={(kind) => (draft.kind = kind)}
	onsubmit={() => void submit()}
	onremovechip={(id) => draft.remove(id)}
	oneditcontext={() => (picking = true)}
	onattach={(files) => draft.attach(files)}
	onremoveattachment={(id) => draft.removeAttachment(id)}
	onpickmodel={(anchor) => (agent.anchor = agent.anchor ? null : anchor)}
	dictation={{ listening: dictation.listening, supported: dictation.supported, busy: dictation.transcribing, ontoggle: () => dictation.toggle((phrase) => (draft.text = appendDictated(draft.text, phrase))) }}
	{onclose}
/>

{#if agent.anchor}
	<Popover anchor={agent.anchor} placement="top-start" width={300} padding={8} maxHeight={360} label="Agent and model" onclose={() => (agent.anchor = null)}>
		{#if agent.agents.length}
			<ModelPicker
				agents={agent.agents}
				agent={agent.provider ?? ""}
				model={agent.model}
				effort={agent.effort}
				efforts={agent.current?.efforts ?? []}
				onselect={(provider, model) => {
					agent.choice = { provider, model };
					agent.anchor = null;
				}}
				oneffort={(value) => (agent.effortChoice = value)}
				onconnect={() => window.open("/account#agents", "_blank", "noopener")}
			/>
		{:else}
			<p class="m-0 p-1.5 text-small text-fg-muted">No agents are available. <a href="/account#agents" class="text-accent-text underline">Connect one in your account.</a></p>
		{/if}
	</Popover>
{/if}

{#if picking}
	<ContextPickerDialog {session} title="Context for this request" initial={draft.context} confirm={(count) => `Use ${count} ${count === 1 ? "block" : "blocks"}`} onconfirm={(refs) => ((picking = false), draft.setContext(refs))} onclose={() => (picking = false)} />
{/if}
