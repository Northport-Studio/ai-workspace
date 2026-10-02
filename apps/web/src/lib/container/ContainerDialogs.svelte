<script lang="ts">
	/*
	 * The dialogs any view of a workspace can ask for: Create spec, taking a project's files into the workspace,
	 * and the confirms before a project is closed (archived, reopenable) or deleted for good.
	 */
	import { goto } from "$app/navigation";
	import { ConfirmDialog } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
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

	/** The agent of the project being closed is at work (or waiting for an answer): closing stops it, and the confirm says so. */
	const closingBusy = $derived.by(() => {
		const state = closing ? containers?.byId(closing.id)?.agentState : null;
		return state === "running" || state === "awaiting_input";
	});
	const CLOSE_BODY = "It is archived, not deleted: its spec, canvas, chat and files are kept, and it can be reopened from Closed in the sidebar.\nIt leaves the canvas and the sidebar, and its worktrees are removed. Branches that were pushed and open pull requests stay on GitHub.";

	const workspaceHref = () => `/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`;

	function created(container: ContainerDto) {
		session.specRequest = null;
		session.toast(`Project "${container.title}" created · the agent is writing spec.md`);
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
			session.closeTerminalTab(target.slug);
			if (session.view === target.slug) void goto(workspaceHref());
		} else if (containers.errorCode === "unpushed_changes" || containers.errorCode === "runner_offline") {
			refusal = containers.error;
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
		const ok = await containers.close(target.id, closeRefusal !== null);
		if (ok) {
			cancelClose();
			session.closeTerminalTab(target.slug);
			// Whoever closed it is done with it: back to the workspace canvas. The project is under "Closed" in the sidebar.
			if (session.view === target.slug) void goto(workspaceHref());
			session.toast(`Closed "${target.title}" · reopen it from Closed in the sidebar`);
		} else if (containers.errorCode === "unpushed_changes") {
			closeRefusal = containers.error;
		} else {
			cancelClose();
			session.toast(containers.error ?? "The project could not be closed.", "error");
		}
	}
</script>

{#if session.specRequest && containers}
	<CreateSpecDialog {session} blocks={session.specRequest.blocks} whole={session.specRequest.whole} from={session.specRequest.from} oncreated={created} onclose={() => (session.specRequest = null)} />
{/if}

{#if session.takeFilesRequest && containers}
	{#key session.takeFilesRequest.id}
		<TakeFilesDialog {session} project={session.takeFilesRequest} onclose={() => (session.takeFilesRequest = null)} />
	{/key}
{/if}

{#if closing && containers}
	<ConfirmDialog
		title={`Close project "${closing.title}"?`}
		body={closeRefusal ?? (closingBusy ? `The agent is still working on it: closing stops the agent.\n${CLOSE_BODY}` : CLOSE_BODY)}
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
	/>
{/if}
