<script lang="ts">
	/*
	 * Publish a mod to GitHub (plan 04): the repo and folder (a mod from GitHub goes back where it came from), the
	 * version Yard suggests from what changed and its changelog, the checks (a key in a file stops it), then a commit,
	 * the tag `<id>-v<version>` and a release. Logic: `publish-mod.svelte.ts`.
	 */
	import { Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Modal, TextArea, TextField } from "@yard/shared/ui";
	import type { PublishModState } from "./publish-mod.svelte.ts";

	interface Props {
		/** The form and its checks, made by the page each time the dialog opens. */
		model: PublishModState;
		onclose: () => void;
		ondone?: () => void;
	}
	let { model, onclose, ondone }: Props = $props();
	const mod = $derived(model.mod);
	const plan = $derived(model.plan);
	const busy = $derived(model.busy);
	const version = $derived(model.version);

	async function publish(): Promise<void> {
		if (!(await model.publish())) return;
		ondone?.();
		onclose();
	}
</script>

<Modal label="Publish to GitHub" width={560} {onclose}>
	<DialogHeader title={`Publish ${mod.name}`} description="A commit of its folder, the tag <id>-v<version> and a release. Others add it with yard mod add." />
	<DialogBody>
		<div class="flex flex-col gap-3" data-publish>
			<TextField label="Repo" placeholder="owner/repo" value={model.repo} mono oninput={(v) => model.setRepo(v)} />
			<TextField label="Folder" hint="Empty for the repo's root" value={model.folder} mono oninput={(v) => (model.folder = v)} />
			{#if !mod.origin}<label class="flex items-center gap-2 text-small"><Checkbox checked={model.create} onchange={(v) => (model.create = v)} />Make the repo (private)</label>{/if}
			{#if plan}
				<TextField label="Version" hint={`Suggested: ${plan.version} (${plan.bump})`} value={model.version} mono oninput={(v) => (model.version = v)} />
				<TextArea label="Changelog" value={model.changelog} rows={4} oninput={(v) => (model.changelog = v)} />
				{#each plan.problems as p (p.path + p.message)}<p class="m-0 text-small text-danger"><code>{p.path}</code>: {p.message}</p>{/each}
				{#each plan.warnings as p (p.path + p.message)}<p class="m-0 text-small text-warn"><code>{p.path}</code>: {p.message}</p>{/each}
			{/if}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="sm" onclick={onclose}>Cancel</Button>
		{#if !plan}
			<Button variant="secondary" size="sm" disabled={!model.valid} loading={busy === "plan"} onclick={() => void model.check()}>Check</Button>
		{:else}
			<Button variant="primary" size="sm" disabled={!model.valid || plan.problems.length > 0} loading={busy === "publish"} onclick={() => void publish()}>Publish {version || plan.version}</Button>
		{/if}
	</DialogFooter>
</Modal>
