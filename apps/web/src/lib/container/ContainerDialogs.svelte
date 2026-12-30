<script lang="ts">
	/*
	 * The dialogs any view of a workspace can ask for: taking a project's files into the workspace,
	 * and the confirms before a project is closed (archived, reopenable) or deleted for good.
	 */
	import { goto } from "$app/navigation";
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Modal, PlanBar, RadioCard } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { closeBody } from "./close-dialog.ts";
	import { deleteSummary } from "./delete-dialog.ts";
	import TakeFilesDialog from "./TakeFilesDialog.svelte";
	import type { TakeFilesState } from "./take-files.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** "Take files into the workspace…": the files of the project asked for (`session.takeFilesRequest`). */
		takeFiles: TakeFilesState | null;
	}

	let { session, takeFiles }: Props = $props();

	const containers = $derived(session.containerState);
	const doomed = $derived(session.deleteRequest);
	const closing = $derived(session.closeRequest);
	/** The API refused to lose work (or cannot reach the files): its message, and the next press forces. */
	let refusal = $state<string | null>(null); // ui-state: the dialog asks again, with the API's reason
	/** Closing was refused because worktree changes are not on GitHub: the API's sentence, and the next press closes anyway. */
	let closeRefusal = $state<string | null>(null); // ui-state: the dialog asks again, with the API's reason
	/** A project with open sub-projects: whether they close with it, or stay open a level up. */
	let closeChildren = $state<"keep" | "close">("keep"); // ui-state: the dialog's choice
	const openChildren = $derived(closing && containers ? containers.childrenOf(closing.id).length : 0);

	/** What the confirm says: two sentences, and a line about the agent or GitHub only when it applies. */
	/** A project with monitors nobody merged is being closed or deleted: merge them, or let them go with it. */
	const outputs = $derived(containers?.outputsQuestion ?? null);
	const outputsTitle = $derived(outputs ? ((containers?.byId(outputs.id) ?? containers?.closed.find((item) => item.id === outputs.id))?.title ?? "This project") : "");
	const closeText = $derived(closing ? closeBody(containers?.byId(closing.id) ?? null) : "");
	/** How far the doomed project's work is, from its row: it follows the agent while the confirm stays open. */
	const doomedSummary = $derived(doomed ? deleteSummary(containers?.byId(doomed.id) ?? containers?.closed.find((item) => item.id === doomed.id) ?? null) : null);

	const workspaceHref = () => `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`;

	function cancel() {
		refusal = null;
		session.deleteRequest = null;
	}

	async function remove() {
		const target = doomed;
		if (!target || !containers) return;
		const ok = await containers.remove(target.id, refusal !== null);
		if (ok) {
			cancel();
			// Its files go in the background; the project says "Deleting…" until they are gone.
			session.toast(`Deleting project "${target.title}"…`);
			if (session.view === target.slug) void goto(workspaceHref());
		} else if (containers.errorCode === "unpushed_changes" || containers.errorCode === "runner_offline") {
			refusal = containers.error;
		} else if (containers.errorCode === "outputs_cancelled") {
			// Asked what happens to its unmerged monitors, the person chose neither: the project stays.
			cancel();
		} else {
			cancel();
			session.toast(containers.error ?? "The project could not be deleted.", "error");
		}
	}

	function cancelClose() {
		closeRefusal = null;
		closeChildren = "keep";
		session.closeRequest = null;
	}

	async function close() {
		const target = closing;
		if (!target || !containers) return;
		const next = session.nextAfterClose(target.id);
		const ok = await containers.close(target.id, closeRefusal !== null, openChildren ? closeChildren : undefined);
		if (ok) {
			cancelClose();
			// Whoever closed it is done with it: on to the next project, or back to the board. The project is under "Done" in the sidebar, readable and reopenable.
			session.containerClosed(target.slug, `Closed "${target.title}". It is under Done on the Projects page, to read or reopen.`, next);
		} else if (containers.errorCode === "unpushed_changes") {
			closeRefusal = containers.error;
		} else if (containers.errorCode === "outputs_cancelled") {
			cancelClose();
		} else {
			cancelClose();
			session.toast(containers.error ?? "The project could not be closed.", "error");
		}
	}
</script>

{#if session.takeFilesRequest && containers && takeFiles}
	{#key session.takeFilesRequest.id}
		<TakeFilesDialog {session} project={session.takeFilesRequest} take={takeFiles} onclose={() => (session.takeFilesRequest = null)} />
	{/key}
{/if}

{#if closing && containers}
	<ConfirmDialog
		title={`Close project "${closing.title}"?`}
		body={closeRefusal ?? closeText}
		confirmLabel={closeRefusal ? "Close anyway" : "Close project"}
		tone={closeRefusal ? "danger" : "accent"}
		busy={containers.isBusy(closing.id, "close")}
		onconfirm={close}
		oncancel={cancelClose}
		data-dialog="close-project"
	>
		{#if openChildren && !closeRefusal}
			<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-close-children={closeChildren}>
				<legend class="mb-2 p-0 text-(length:--text-sm)/(--lh) font-bold text-fg">Its {openChildren === 1 ? "sub-project" : `${openChildren} sub-projects`}</legend>
				<RadioCard name="close-children" value="keep" label="Keep them open" description="They move up a level and go on as they are." checked={closeChildren === "keep"} onselect={() => (closeChildren = "keep")} />
				<RadioCard name="close-children" value="close" label={openChildren === 1 ? "Close it too" : `Close all ${openChildren} too`} description="Each is closed as this one is: archived, and reopenable." checked={closeChildren === "close"} onselect={() => (closeChildren = "close")} />
			</fieldset>
		{/if}
	</ConfirmDialog>
{/if}

{#if doomed && containers}
	<ConfirmDialog
		title={`Delete project "${doomed.title}"?`}
		body={refusal ?? "This cannot be undone: its files, worktrees and project shell are removed. Linked blocks stay on the workspace canvas. Open PRs are not affected.\nTo keep it, close it instead: a closed project is archived and can be reopened."}
		confirmLabel={refusal ? "Delete anyway" : "Delete project"}
		tone="danger"
		busy={containers.isBusy(doomed.id, "remove")}
		onconfirm={remove}
		oncancel={cancel}
	>
		{#if doomedSummary}
			<div class="flex flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-3" data-delete-summary aria-live="polite">
				<p class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-fg">Done so far</p>
				{#if doomedSummary.plan}
					<p class="m-0 text-(length:--text-md)/(--lh) text-fg" data-delete-plan={`${doomedSummary.plan.done}/${doomedSummary.plan.total}`}>{doomedSummary.plan.line}</p>
					<PlanBar done={doomedSummary.plan.done} active={doomedSummary.plan.active} total={doomedSummary.plan.total} unit={doomedSummary.plan.unit} warn={doomedSummary.plan.warn} />
				{/if}
				{#if doomedSummary.now}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2) [overflow-wrap:anywhere]" data-delete-now>{doomedSummary.now}{doomedSummary.updated ? `, ${relativeTime(doomedSummary.updated)}` : ""}</p>{/if}
				{#if doomedSummary.criteria}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{doomedSummary.criteria}</p>{/if}
				{#each doomedSummary.warnings as warning (warning)}<p class="m-0 text-(length:--text-sm)/(--lh) text-warn-text">{warning}</p>{/each}
			</div>
		{/if}
	</ConfirmDialog>
{/if}

{#if outputs}
	<!-- Over the confirm that asked: the same press goes on with the answer. -->
	<Modal width={520} label="Unmerged monitors" sheet onclose={() => outputs.answer(null)} data-unmerged-outputs={outputs.action}>
		<DialogHeader title={`"${outputsTitle}" made monitors that are not merged`} description={outputs.message} />
		<DialogBody>
			<p class="m-0 text-(length:--text-md)/(--lh) text-fg">Merging turns the ready ones on in the workspace and puts their blocks on a canvas. Ones that still need values cannot be merged: they are deleted with the project either way.</p>
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => outputs.answer(null)}>Cancel</Button>
			<Button variant="secondary" onclick={() => outputs.answer("delete")}>Delete them with the project</Button>
			<Button variant="primary" onclick={() => outputs.answer("merge")}>Merge them into the workspace</Button>
		</DialogFooter>
	</Modal>
{/if}
