<script lang="ts">
	/*
	 * The mod page's header, in Pane: the page's head bar (`.p-main-head`) with Mods › the mod's name as crumbs and its
	 * actions (Update, Report broken, Edit or Copy and change, Publish, Remove); under it the name, where it lives, its
	 * version and where it came from, how it is doing (setting up, failed runs today, the last run), and where it is on.
	 */
	import type { ModDetail } from "@yard/shared/contract";
	import { Badge, Button, Icon, Status, Toggle } from "@yard/shared/ui";
	import { plural } from "@yard/shared";

	interface Props {
		mod: ModDetail;
		/** The mods list and the mod's own pages (`…/mods/<id>/edit`, `/publish`) when no href below is given. */
		base: string;
		/** The Mods list; else `${base}/mods`. */
		modsHref?: string;
		/** The mod's editor; else `${base}/mods/<id>/edit`. */
		editHref?: string;
		/** The Publish page; else `${base}/mods/<id>/publish`. */
		publishHref?: string;
		busy: string | null;
		/** The caller may turn it on for the workspace. */
		canEditWorkspace: boolean;
		/** Setting up · `done` of `total`, while some are not done. */
		progress: { done: number; total: number };
		failedToday: number;
		/** When it last ran, as `2m ago`. */
		lastRun: { ago: string; ok: boolean } | null;
		onreport: () => void;
		onupdate: () => void;
		onremove: () => void;
		onturn: (scope: "workspace" | "user", on: boolean) => void;
	}
	let { mod, base, modsHref, editHref, publishHref, busy, canEditWorkspace, progress, failedToday, lastRun, onreport, onupdate, onremove, onturn }: Props = $props();

	const list = $derived(modsHref ?? `${base}/mods`);
	const edit = $derived(editHref ?? `${base}/mods/${mod.id}/edit`);
	const publish = $derived(publishHref ?? `${base}/mods/${mod.id}/publish`);
	const home = $derived(mod.source === "byyard" ? "By Yard" : mod.home === "project" ? "Project" : mod.home === "user" ? "Yours" : mod.home === "org" ? "Org" : "Workspace");
	const from = $derived(
		mod.copiedFrom
			? `your copy of ${mod.copiedFrom.id} ${mod.copiedFrom.version}`
			: mod.origin
				? `from ${mod.origin.repo}${mod.origin.path ? `/${mod.origin.path}` : ""} · ${mod.origin.sha.slice(0, 7)}`
				: mod.source === "byyard"
					? "by Yard"
					: `by ${mod.by}`,
	);
	const broken = $derived(mod.problems.length > 0);
</script>

<header class="mod-header" data-mod-header>
	<div class="p-main-head">
		<nav class="p-main-title p-crumbs" aria-label="Breadcrumb">
			<a href={list}>Mods</a>
			<Icon name="chevron-right" class="p-i" />
			<span class="p-ell" aria-current="page">{mod.name}</span>
		</nav>
		<span class="p-sm" data-mod-status>
			{#if broken}
				<Status variant="plain" tone="danger" label="Off until its problems are fixed" />
			{:else if progress.total && progress.done < progress.total}
				<Status variant="plain" tone="info" label={`Setting up · ${progress.done} of ${progress.total}`} />
			{:else if failedToday}
				<Status variant="plain" tone="danger" label={`${plural(failedToday, "failed run")} today`} />
			{:else if lastRun}
				<Status variant="plain" tone={lastRun.ok ? "ok" : "danger"} label={`Last run ${lastRun.ago}`} />
			{/if}
		</span>
		<div class="p-main-actions">
			{#if (mod.copiedFrom || mod.origin) && mod.canEdit}<Button variant="secondary" size="sm" loading={busy === "update"} onclick={onupdate}>Update</Button>{/if}
			<Button variant="ghost" size="sm" onclick={onreport} data-mod-report><Icon name="circle-x" size={16} />Report broken</Button>
			{#if mod.canEdit && mod.home !== "project"}
				<Button variant="secondary" size="sm" href={edit} data-mod-edit><Icon name={mod.source === "byyard" ? "copy" : "pencil"} size={16} />{mod.source === "byyard" ? "Copy and change" : mod.pending ? "Open editor" : "Edit"}</Button>
			{/if}
			{#if mod.source !== "byyard" && mod.canEdit}<Button variant="primary" size="sm" href={publish} data-mod-publish><Icon name="github" size={16} />Publish</Button>{/if}
			{#if mod.origin && mod.canEdit}<Button variant="ghost" size="sm" loading={busy === "remove"} onclick={onremove}>Remove</Button>{/if}
		</div>
	</div>
	<div class="mod-summary p-vstack">
		<div class="p-hstack mod-title-row">
			<h1 class="p-h2 mod-title">{mod.name}</h1>
			<Badge tone="outline">{home}</Badge>
			{#if mod.openDrafts}<Badge tone="warning">{plural(mod.openDrafts, "draft")} to review</Badge>{/if}
			<span class="p-sm p-c2 p-ell">v{mod.version.replace(/^v/, "")} · {from}</span>
		</div>
		{#if mod.description}<p class="p-c2 mod-desc">{mod.description}</p>{/if}
		<div class="p-hstack p-sm mod-on" aria-label="Where it is on" role="group">
			<label class="p-hstack"><span class="p-c2">On in this workspace</span><Toggle checked={mod.installs.find((i) => i.scope === "workspace")?.enabled ?? mod.on} label="On in this workspace" disabled={!canEditWorkspace || !!busy || broken} onchange={(on) => onturn("workspace", on)} /></label>
			<label class="p-hstack"><span class="p-c2">On for me</span><Toggle checked={mod.on} label="On for me" disabled={!!busy || broken} onchange={(on) => onturn("user", on)} /></label>
			{#each mod.installs.filter((i) => i.scope === "project") as i (i.scopeId)}<Badge tone={i.enabled ? "success" : "neutral"}>{i.enabled ? "On" : "Off"} in project {i.scopeId}</Badge>{/each}
		</div>
	</div>
</header>

<style>
	.mod-header {
		display: flex;
		flex-direction: column;
	}
	/* At phone width the buttons go to a line of their own under the crumbs, and the status gives way with an ellipsis. */
	.mod-header .p-main-head {
		flex-wrap: wrap;
		height: auto;
		min-height: 44px;
		padding-block: 6px;
		row-gap: 4px;
	}
	.mod-header .p-main-actions {
		flex-wrap: wrap;
	}
	.mod-header [data-mod-status] {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.mod-summary {
		padding: var(--s3) var(--s4) var(--s2);
		gap: var(--s2);
	}
	.mod-title-row {
		flex-wrap: wrap;
	}
	.mod-title {
		margin: 0;
	}
	.mod-desc {
		margin: 0;
		max-width: 68ch;
	}
	.mod-on {
		flex-wrap: wrap;
		gap: var(--s2) var(--s5);
	}
</style>
