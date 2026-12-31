<script lang="ts">
	/* The confirms a project's Close and Delete forever ask for, and the question about its unmerged monitors. Logic: `./project-confirms.svelte.ts`. */
	import { Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, Modal, RadioCard } from "@yard/shared/ui";
	import { DELETE_BODY, type ProjectConfirms } from "./project-confirms.svelte.ts";

	let { confirms }: { confirms: ProjectConfirms } = $props();

	const session = $derived(confirms.session);
	const containers = $derived(session.containerState);
	const doomed = $derived(session.deleteRequest);
	const closing = $derived(session.closeRequest);
	const outputs = $derived(containers?.outputsQuestion ?? null);
</script>

{#if closing && containers}
	<ConfirmDialog
		title={`Close project "${closing.title}"?`}
		body={confirms.closeRefusal ?? confirms.closeBody}
		confirmLabel={confirms.closeRefusal ? "Close anyway" : "Close project"}
		tone={confirms.closeRefusal ? "danger" : "accent"}
		busy={containers.isBusy(closing.id, "close")}
		onconfirm={confirms.close}
		oncancel={confirms.cancelClose}
		data-dialog="close-project"
	>
		{#if confirms.openChildren && !confirms.closeRefusal}
			{@const n = confirms.openChildren}
			<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-close-children={confirms.closeChildren}>
				<legend class="mb-2 p-0 text-(length:--text-sm)/(--lh) font-bold text-fg">Its {n === 1 ? "sub-project" : `${n} sub-projects`}</legend>
				<RadioCard name="close-children" value="keep" label="Keep them open" description="They move up a level and go on as they are." checked={confirms.closeChildren === "keep"} onselect={() => (confirms.closeChildren = "keep")} />
				<RadioCard name="close-children" value="close" label={n === 1 ? "Close it too" : `Close all ${n} too`} description="Each is closed as this one is: archived, and reopenable." checked={confirms.closeChildren === "close"} onselect={() => (confirms.closeChildren = "close")} />
			</fieldset>
		{/if}
	</ConfirmDialog>
{/if}

{#if doomed && containers}
	<ConfirmDialog
		title={`Delete project "${doomed.title}"?`}
		body={confirms.refusal ?? DELETE_BODY}
		confirmLabel={confirms.refusal ? "Delete anyway" : "Delete project"}
		tone="danger"
		busy={containers.isBusy(doomed.id, "remove")}
		onconfirm={confirms.remove}
		oncancel={confirms.cancelDelete}
		data-dialog="delete-project"
	/>
{/if}

{#if outputs}
	<!-- Over the confirm that asked: the same press goes on with the answer. -->
	<Modal width={520} label="Unmerged monitors" sheet onclose={() => outputs.answer(null)} data-unmerged-outputs={outputs.action}>
		<DialogHeader title={`"${confirms.outputsTitle}" made monitors that are not merged`} description={outputs.message} />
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
