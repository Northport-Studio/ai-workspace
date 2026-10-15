<script lang="ts">
	/*
	 * The dialogs any view of a workspace can ask for: Create spec, taking a project's files into the workspace,
	 * and the confirms before a project is closed (archived, reopenable) or deleted for good.
	 */
	import { goto } from "$app/navigation";
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Modal, PlanBar } from "@yard/shared/ui";
	import { recordFeedbackLinks } from "#lib/feedback/made.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { closeBody } from "./close-dialog.ts";
	import { deleteSummary } from "./delete-dialog.ts";
	import CreateSpecDialog from "./CreateSpecDialog.svelte";
	import TakeFilesDialog from "./TakeFilesDialog.svelte";

	interface Props {
		session: WorkspaceSession;
	}

	let { session }: Props = $props();

	const containers = $derived(session.containerState);
	const doomed = $derived(session.deleteRequest);
	const closing = $derived(session.closeRequest);
	/** The API refused to lose work (or cannot reach the files): its message, and the next press forces. */
	let refusal = $state<string | null>(null);
	/** Closing was refused because worktree changes are not on GitHub: the API's sentence, and the next press closes anyway. */
	let closeRefusal = $state<string | null>(null);

	/** What the confirm says: two sentences, and a line about the agent or GitHub only when it applies. */
	/** A project with monitors nobody merged is being closed or deleted: merge them, or let them go with it. */
	const outputs = $derived(containers?.outputsQuestion ?? null);
	const outputsTitle = $derived(outputs ? ((containers?.byId(outputs.id) ?? containers?.closed.find((item) => item.id === outputs.id))?.title ?? "This project") : "");
	const closeText = $derived(closing ? closeBody(containers?.byId(closing.id) ?? null) : "");
	/** How far the doomed project's work is, from its row: it follows the agent while the confirm stays open. */
	const doomedSummary = $derived(doomed ? deleteSummary(containers?.byId(doomed.id) ?? containers?.closed.find((item) => item.id === doomed.id) ?? null) : null);

	const workspaceHref = () => `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`;

	function created(container: ContainerDto) {
		// Proposed on a chat's spec card: that card (and only that one) says it was created.
		const source = session.specRequest?.fromChat;
		if (source) session.specCreated(source, container);
		const fromBlock = !!session.specRequest?.specBlock;
		// Made from feedback entries: each lists the project.
		const entryIds = session.specRequest?.feedbackEntryIds ?? [];
		const onlinked = session.specRequest?.onlinked;
		if (entryIds.length) void recordFeedbackLinks(entryIds, { kind: "project", id: container.id }).then((ok) => (ok ? onlinked?.() : session.toast(`The project was made, but the feedback ${entryIds.length > 1 ? "entries" : "entry"} could not be told about it.`, "error")));
		session.specRequest = null;
		if (entryIds.length && container.flow === "direct") {
			// "Start work" on feedback: the inbox stays open, to go on with the next entry; the entry links the project.
			const next = container.unstarted ? "its agent starts with your first message or spec.md edit" : "its agent starts working once it is set up";
			session.toast(`Project "${container.title}" made: ${next}.`, "default", { label: "Open project", run: () => session.openContainer(container.id, container.slug) });
			return;
		}
		if (fromBlock && container.flow === "direct") {
			// "Start work" on a spec block: the board stays open, and the block shows the project's status and opens it.
			session.toast(`Project "${container.title}" made: its agent starts working from the spec.`, "default", { label: "Open project", run: () => session.openContainer(container.id, container.slug) });
			return;
		}
		if (fromBlock) {
			// "Write spec" on a spec block: the spec opens on its own page, where the agent completes it and it is reviewed.
			session.toast(`Project "${container.title}" made: its agent completes the spec, then waits for you.`);
			session.openContainer(container.id, container.slug);
			return;
		}
		const next = container.unstarted ? "the agent starts with your first message or spec.md edit" : container.flow === "direct" ? "the agent starts working once it is set up" : "the agent is writing spec.md";
		session.toast(`Project "${container.title}" created: ${next}`);
		// Every new project opens on its default view, Spec.
		session.openContainer(container.id, container.slug);
	}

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
			session.toast(`Deleted project "${target.title}"`);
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
		session.closeRequest = null;
	}

	async function close() {
		const target = closing;
		if (!target || !containers) return;
		const next = session.nextAfterClose(target.id);
		const ok = await containers.close(target.id, closeRefusal !== null);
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

{#if session.specRequest && containers}
	<CreateSpecDialog {session} blocks={session.specRequest.blocks} fromChat={session.specRequest.fromChat} from={session.specRequest.from} sheetId={session.specRequest.sheetId ?? null} linked={session.specRequest.linked} flow={session.specRequest.flow} initialInstructions={session.specRequest.instructions} initialRepos={session.specRequest.repos} initialAttachments={session.specRequest.attachments} unresolved={session.specRequest.unresolved} source={session.specRequest.source} specBlock={session.specRequest.specBlock} brief={session.specRequest.brief} idle={session.specRequest.idle} contextLabel={session.specRequest.feedbackEntryIds?.length ? "Context for this feedback" : undefined} oncreated={created} onclose={() => (session.specRequest = null)} />
{/if}

{#if session.takeFilesRequest && containers}
	{#key session.takeFilesRequest.id}
		<TakeFilesDialog {session} project={session.takeFilesRequest} onclose={() => (session.takeFilesRequest = null)} />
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
	/>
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
			<div class="flex flex-col gap-2 rounded-panel border border-line bg-surface p-3" data-delete-summary aria-live="polite">
				<p class="m-0 text-small font-semibold text-fg">Done so far</p>
				{#if doomedSummary.plan}
					<p class="m-0 text-body text-fg" data-delete-plan={`${doomedSummary.plan.done}/${doomedSummary.plan.total}`}>{doomedSummary.plan.line}</p>
					<PlanBar done={doomedSummary.plan.done} active={doomedSummary.plan.active} total={doomedSummary.plan.total} unit={doomedSummary.plan.unit} warn={doomedSummary.plan.warn} />
				{/if}
				{#if doomedSummary.now}<p class="m-0 text-small text-fg-muted [overflow-wrap:anywhere]" data-delete-now>{doomedSummary.now}{doomedSummary.updated ? `, ${relativeTime(doomedSummary.updated)}` : ""}</p>{/if}
				{#if doomedSummary.criteria}<p class="m-0 text-small text-fg-muted">{doomedSummary.criteria}</p>{/if}
				{#each doomedSummary.warnings as warning (warning)}<p class="m-0 text-small text-warn-text">{warning}</p>{/each}
			</div>
		{/if}
	</ConfirmDialog>
{/if}

{#if outputs}
	<!-- Over the confirm that asked: the same press goes on with the answer. -->
	<Modal width={520} label="Unmerged monitors" sheet onclose={() => outputs.answer(null)} data-unmerged-outputs={outputs.action}>
		<DialogHeader title={`"${outputsTitle}" made monitors that are not merged`} description={outputs.message} />
		<DialogBody>
			<p class="m-0 text-body text-fg">Merging turns the ready ones on in the workspace and puts their blocks on a board tab. Ones that still need values cannot be merged: they are deleted with the project either way.</p>
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" onclick={() => outputs.answer(null)}>Cancel</Button>
			<Button variant="secondary" onclick={() => outputs.answer("delete")}>Delete them with the project</Button>
			<Button variant="primary" onclick={() => outputs.answer("merge")}>Merge them into the workspace</Button>
		</DialogFooter>
	</Modal>
{/if}
