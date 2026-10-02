<script lang="ts">
	/* The dialogs any view of a workspace can ask for: Create spec, and the confirm before a container is deleted. */
	import { goto } from "$app/navigation";
	import { ConfirmDialog } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import CreateSpecDialog from "./CreateSpecDialog.svelte";

	interface Props {
		session: WorkspaceSession;
	}

	let { session }: Props = $props();

	const containers = $derived(session.containerState);
	const doomed = $derived(session.deleteRequest);
	/** The API refused to lose work (or cannot reach the files): its message, and the next press forces. */
	let refusal = $state<string | null>(null);

	function created(container: ContainerDto) {
		session.specRequest = null;
		session.toast(`Container "${container.title}" created · the agent is writing spec.md`);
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
			session.toast(`Deleted container "${target.title}"`);
			session.closeTerminalTab(target.slug);
			if (session.view === target.slug) void goto(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`);
		} else if (containers.errorCode === "unpushed_changes" || containers.errorCode === "runner_offline") {
			refusal = containers.error;
		} else {
			cancel();
			session.toast(containers.error ?? "The container could not be deleted.", "error");
		}
	}
</script>

{#if session.specRequest && containers}
	<CreateSpecDialog {session} blocks={session.specRequest.blocks} whole={session.specRequest.whole} oncreated={created} onclose={() => (session.specRequest = null)} />
{/if}

{#if doomed && containers}
	<ConfirmDialog
		title={`Delete container "${doomed.title}"?`}
		body={refusal ?? "Its worktrees and container shell are removed. Linked blocks stay on the workspace canvas. Open PRs are not affected."}
		confirmLabel={refusal ? "Delete anyway" : "Delete container"}
		tone="danger"
		busy={containers.isBusy(doomed.id, "remove")}
		onconfirm={remove}
		oncancel={cancel}
	/>
{/if}
