<script lang="ts">
	/*
	 * Duplicate project: a name, an optional key, and whether its open items come along; the list says what else the
	 * copy takes over. Stateless: `DuplicateProject` (duplicate.svelte.ts) holds what is typed; the page acts on submit.
	 */
	import { Alert, Button, DialogBody, DialogFooter, DialogHeader, Icon, Modal } from "@yard/shared/ui";
	import { COPIED, type DuplicateProject } from "./duplicate.svelte.ts";

	interface Props {
		flow: DuplicateProject;
		onduplicate: () => void;
		onclose: () => void;
	}

	let { flow, onduplicate, onclose }: Props = $props();
</script>

<Modal width={480} label="Duplicate {flow.source.name}" onclose={() => !flow.busy && onclose()} data-dialog="duplicate-project">
	<DialogHeader title="Duplicate {flow.source.name}" description="A new project set up the same way. Docs, files and history stay with the original." />
	<DialogBody>
		<form class="p-vstack p-gap14 body" onsubmit={(e) => (e.preventDefault(), onduplicate())}>
			<div class="p-field">
				<span class="p-field-label">Name</span>
				<label class="p-input"><input value={flow.name} aria-label="Project name" data-autofocus oninput={(e) => flow.setName(e.currentTarget.value)} /></label>
			</div>
			<div class="p-field">
				<span class="p-field-label">Key</span>
				<label class={["p-input", flow.keyError && "is-error"]}><input value={flow.key} class="p-mono" aria-label="Project key" placeholder="From the name" aria-invalid={!!flow.keyError} oninput={(e) => flow.setKey(e.currentTarget.value)} /></label>
				{#if flow.keyError}
					<span class="p-field-hint p-t-danger" role="alert">{flow.keyError}</span>
				{:else}
					<span class="p-field-hint">Leave it empty to make one from the name</span>
				{/if}
			</div>
			<label class="p-check">
				<input type="checkbox" checked={flow.items} onchange={(e) => flow.setItems(e.currentTarget.checked)} data-copy-items />
				<span class={["p-box", flow.items && "on"]}></span>
				Copy open items<span class="p-c3">as planned, with new numbers</span>
			</label>
			<div class="p-field">
				<span class="p-field-label">Also copied</span>
				<ul class="copied">
					{#each COPIED as what (what)}<li><Icon name="check" class="p-i sm p-t-success" />{what}</li>{/each}
				</ul>
			</div>
			{#if flow.error}
				<Alert tone="danger" title="It was not duplicated">
					{flow.error}
					{#snippet action()}{#if flow.suggested}<Button size="sm" onclick={() => flow.useSuggested()}>Use {flow.suggested}</Button>{/if}{/snippet}
				</Alert>
			{/if}
		</form>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" disabled={flow.busy} onclick={onclose}>Cancel</Button>
		<Button variant="primary" icon="copy" loading={flow.busy} disabled={!flow.canSubmit} onclick={onduplicate} data-duplicate>Duplicate project</Button>
	</DialogFooter>
</Modal>

<style>
	.body {
		padding-bottom: var(--s3);
	}
	.copied {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: var(--text-sm);
	}
	.copied li {
		display: flex;
		align-items: center;
		gap: 6px;
	}
</style>
