<script lang="ts">
	/*
	 * Publish a mod to GitHub (plan 04): the repo and folder (a mod from GitHub goes back where it came from), the
	 * version Yard suggests from what changed and its changelog, the checks (a key in a file stops it), then a commit,
	 * the tag `<id>-v<version>` and a release.
	 */
	import type { ModPublishPlan, ModSummary } from "@yard/shared/contract";
	import { Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Modal, TextArea, TextField } from "@yard/shared/ui";
	import { untrack } from "svelte";
	import { api, unwrap } from "#lib/api.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	interface Props {
		workspaceId: string;
		mod: Pick<ModSummary, "id" | "name" | "origin">;
		onclose: () => void;
		ondone?: () => void;
	}
	let { workspaceId, mod, onclose, ondone }: Props = $props();

	// The form starts from the mod as it was when the dialog opened.
	const start = untrack(() => ({ repo: mod.origin?.repo ?? "", folder: mod.origin?.path ?? `mods/${mod.id}` }));
	let repo = $state(start.repo);
	let folder = $state(start.folder);
	let create = $state(false);
	let version = $state("");
	let changelog = $state("");
	let plan = $state.raw<ModPublishPlan | null>(null);
	let busy = $state<"plan" | "publish" | null>(null);

	const valid = $derived(/^[\w.-]+\/[\w.-]+$/.test(repo.trim()));
	const body = () => ({ repo: repo.trim(), path: folder.trim(), create, private: true, ...(version.trim() ? { version: version.trim() } : {}), ...(changelog.trim() ? { changelog: changelog.trim() } : {}) });

	async function check(): Promise<void> {
		busy = "plan";
		try {
			plan = await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/publish/plan", { params: { path: { ws: workspaceId, mod: mod.id } }, body: body() }));
			version ||= plan.version;
			changelog ||= plan.changelog;
		} catch (err) {
			toasts.show((err as Error).message || "The checks did not run.", "error");
		} finally {
			busy = null;
		}
	}

	async function publish(): Promise<void> {
		busy = "publish";
		try {
			const out = await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/publish", { params: { path: { ws: workspaceId, mod: mod.id } }, body: body() }));
			toasts.show(`Published ${out.tag}.`);
			ondone?.();
			onclose();
		} catch (err) {
			toasts.show((err as Error).message || "Publishing did not work.", "error");
		} finally {
			busy = null;
		}
	}

	$effect(() => {
		if (mod.origin) void check();
	});
</script>

<Modal label="Publish to GitHub" width={560} {onclose}>
	<DialogHeader title={`Publish ${mod.name}`} description="A commit of its folder, the tag <id>-v<version> and a release. Others add it with yard mod add." />
	<DialogBody>
		<div class="flex flex-col gap-3" data-publish>
			<TextField label="Repo" placeholder="owner/repo" value={repo} mono oninput={(v) => ((repo = v), (plan = null))} />
			<TextField label="Folder" hint="Empty for the repo's root" value={folder} mono oninput={(v) => (folder = v)} />
			{#if !mod.origin}<label class="flex items-center gap-2 text-small"><Checkbox checked={create} onchange={(v) => (create = v)} />Make the repo (private)</label>{/if}
			{#if plan}
				<TextField label="Version" hint={`Suggested: ${plan.version} (${plan.bump})`} value={version} mono oninput={(v) => (version = v)} />
				<TextArea label="Changelog" value={changelog} rows={4} oninput={(v) => (changelog = v)} />
				{#each plan.problems as p (p.path + p.message)}<p class="m-0 text-small text-danger"><code>{p.path}</code>: {p.message}</p>{/each}
				{#each plan.warnings as p (p.path + p.message)}<p class="m-0 text-small text-warn"><code>{p.path}</code>: {p.message}</p>{/each}
			{/if}
		</div>
	</DialogBody>
	<DialogFooter>
		<Button variant="ghost" size="sm" onclick={onclose}>Cancel</Button>
		{#if !plan}
			<Button variant="secondary" size="sm" disabled={!valid} loading={busy === "plan"} onclick={() => void check()}>Check</Button>
		{:else}
			<Button variant="primary" size="sm" disabled={!valid || plan.problems.length > 0} loading={busy === "publish"} onclick={() => void publish()}>Publish {version || plan.version}</Button>
		{/if}
	</DialogFooter>
</Modal>
