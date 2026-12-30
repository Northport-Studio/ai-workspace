<script lang="ts">
	/*
	 * "Start a project" on a doc's selection: a title (the selection's first words), the selection as the instructions,
	 * and whether the project's card goes under the selection, whether it gets the doc as context, whether it becomes a
	 * task of the current cycle, and which repository it works in, checked out how. The project is made through the usual
	 * create path; it links back to the doc (`started_from`) with the passage. Closes with the card to put in the doc, or
	 * null (cancelled, or not to be linked there).
	 */
	import { untrack } from "svelte";
	import type { Reference } from "@yard/shared/doc";
	import { Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Modal, Select, TextArea, TextField } from "@yard/shared/ui";
	import { titleOfSelection } from "#lib/editor/selection-actions.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { addCycleTask, StartChoices } from "./start-from-selection.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		docId: string;
		docTitle: string;
		/** The selected passage. */
		quote: string;
		onclose: (card: Reference | null) => void;
	}

	let { session, docId, docTitle, quote, onclose }: Props = $props();

	const NONE = "";
	let title = $state(untrack(() => titleOfSelection(quote))); // ui-state: the form's draft, from the passage picked
	let instructions = $state(untrack(() => quote)); // ui-state: the form's draft, from the passage picked
	let linkBelow = $state(true); // ui-state: the form's choice
	let docContext = $state(true); // ui-state: the form's choice
	let asTask = $state(false); // ui-state: the form's choice
	let repoId = $state(NONE); // ui-state: the form's choice
	let checkout = $state<"worktree" | "direct" | "readonly">(untrack(() => session.workspace?.checkoutMode ?? "worktree")); // ui-state: the form's choice, from the workspace's default
	let busy = $state(false); // ui-state: a submit is in flight
	let error = $state<string | null>(null); // ui-state: why the last submit failed

	const choices = $derived(session.workspace ? new StartChoices(session.workspace.id) : null);
	$effect(() => {
		const loading = choices;
		if (loading) untrack(() => loading.load());
	});
	const repos = $derived(choices?.repos ?? []);
	const cycle = $derived(choices?.cycle ?? null);

	const ready = $derived(title.trim().length > 0 && !busy);

	async function start() {
		const containers = session.containerState;
		const ws = session.workspace?.id;
		if (!ready || !containers || !ws) return;
		busy = true;
		error = null;
		try {
			const made = await containers.create({
				title: title.trim().slice(0, 80),
				instructions,
				start: true,
				flow: "spec",
				docId,
				fromQuote: quote.slice(0, 300),
				blockIds: [],
				attachments: [],
				repos: repoId ? [{ repoId, mode: checkout === "readonly" ? ("readonly" as const) : ("worktree" as const) }] : [],
				...(docContext ? { context: [{ kind: "doc" as const, id: docId, label: docTitle || "Untitled" }] } : {}),

				...(repoId && checkout !== "readonly" ? { checkoutMode: checkout } : {}),
			});
			if (!made) throw new Error(containers.error ?? "The project could not be made.");
			if (asTask && cycle) {
				await addCycleTask(ws, cycle.id, made.title).catch(() => session.toast("The project was made, but its task could not be added to the cycle.", "error"));
			}
			onclose(linkBelow ? { kind: "project", target: made.id, title: made.title } : null);
		} catch (err) {
			error = (err as Error).message || "That did not work.";
		} finally {
			busy = false;
		}
	}
</script>

<Modal width={520} label="Start a project" sheet onclose={() => onclose(null)} data-start-project-dialog="open">
	<DialogHeader title="Start a project" description="From the passage you selected in this doc." />
	<DialogBody>
		<TextField label="Title" value={title} oninput={(value) => (title = value)} />
		<TextArea label="Instructions" value={instructions} rows={5} oninput={(value) => (instructions = value)} />
		<div class="flex flex-col gap-2">
			<Checkbox label="Link the project below the selection" checked={linkBelow} onchange={(on) => (linkBelow = on)} />
			<Checkbox label="Give it this doc as context" checked={docContext} onchange={(on) => (docContext = on)} />
			<Checkbox label={cycle ? `Add to ${cycle.name} as a task` : "Add to the current cycle as a task (no cycle yet)"} checked={asTask && !!cycle} disabled={!cycle} onchange={(on) => (asTask = on)} />
		</div>
		<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
			<Select label="Repository" value={repoId} options={[{ value: NONE, label: "None" }, ...repos]} onchange={(value) => (repoId = value)} />
			<Select
				label="Checkout"
				value={checkout}
				disabled={!repoId}
				options={[
					{ value: "worktree", label: "Worktree" },
					{ value: "direct", label: "Direct" },
					{ value: "readonly", label: "Read-only" },
				]}
				onchange={(value) => (checkout = value as typeof checkout)}
			/>
		</div>
		{#if error}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{error}</p>{/if}
	</DialogBody>
	<DialogFooter>
		<Button variant="secondary" disabled={busy} onclick={() => onclose(null)}>Cancel</Button>
		<Button variant="primary" loading={busy} disabled={!ready} onclick={() => void start()} data-start-project-submit>Start project</Button>
	</DialogFooter>
</Modal>
