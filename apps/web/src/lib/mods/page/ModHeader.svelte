<script lang="ts">
	/*
	 * The mod page's header, as the prototype's top row: Mods › the mod's name, where it lives, its version and where it
	 * came from, how it is doing (setting up, failed runs today, the last run), and its actions: Update, Report broken,
	 * Edit (or Copy and change), Publish and Remove; then where it is on.
	 */
	import type { ModDetail } from "@yard/shared/contract";
	import { Button, Icon, Status, Tag, Toggle } from "@yard/shared/ui";
	import { plural } from "@yard/shared";

	interface Props {
		mod: ModDetail;
		/** The mods list and the mod's own pages (`…/mods/<id>/edit`, `/publish`). */
		base: string;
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
	let { mod, base, busy, canEditWorkspace, progress, failedToday, lastRun, onreport, onupdate, onremove, onturn }: Props = $props();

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

<header class="flex flex-col gap-3" data-mod-header>
	<nav aria-label="Breadcrumb" class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<a href={`${base}/mods`} class="text-(--text-2) no-underline hover:text-fg">Mods</a>
		<Icon name="chevron-right" size={16} />
		<span class="truncate text-fg">{mod.name}</span>
	</nav>
	<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
		<h1 class="m-0 text-h2 font-bold">{mod.name}</h1>
		<Tag>{home}</Tag>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">v{mod.version.replace(/^v/, "")} · {from}{mod.openDrafts ? ` · ${plural(mod.openDrafts, "draft")} to review` : ""}</span>
		<span class="text-(length:--text-sm)/(--lh)" data-mod-status>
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
		<span class="flex-1"></span>
		<div class="flex flex-wrap items-center gap-2">
			{#if (mod.copiedFrom || mod.origin) && mod.canEdit}<Button variant="secondary" size="sm" loading={busy === "update"} onclick={onupdate}>Update</Button>{/if}
			<Button variant="secondary" size="sm" onclick={onreport} data-mod-report><Icon name="circle-x" size={16} />Report broken</Button>
			{#if mod.canEdit && mod.home !== "project"}
				<Button variant="secondary" size="sm" href={`${base}/mods/${mod.id}/edit`} data-mod-edit><Icon name={mod.source === "byyard" ? "copy" : "pencil"} size={16} />{mod.source === "byyard" ? "Copy and change" : mod.pending ? "Open editor" : "Edit"}</Button>
			{/if}
			{#if mod.source !== "byyard" && mod.canEdit}<Button variant="secondary" size="sm" href={`${base}/mods/${mod.id}/publish`} data-mod-publish><Icon name="github" size={16} />Publish</Button>{/if}
			{#if mod.origin && mod.canEdit}<Button variant="ghost" size="sm" loading={busy === "remove"} onclick={onremove}>Remove</Button>{/if}
		</div>
	</div>
	{#if mod.description}<p class="m-0 max-w-[68ch] text-(length:--text-md)/(--lh) text-(--text-2)">{mod.description}</p>{/if}
	<div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-(length:--text-sm)/(--lh)" aria-label="Where it is on" role="group">
		<label class="flex items-center gap-2"><span class="text-(--text-2)">On in this workspace</span><Toggle checked={mod.installs.find((i) => i.scope === "workspace")?.enabled ?? mod.on} label="On in this workspace" disabled={!canEditWorkspace || !!busy || broken} onchange={(on) => onturn("workspace", on)} /></label>
		<label class="flex items-center gap-2"><span class="text-(--text-2)">On for me</span><Toggle checked={mod.on} label="On for me" disabled={!!busy || broken} onchange={(on) => onturn("user", on)} /></label>
		{#each mod.installs.filter((i) => i.scope === "project") as i (i.scopeId)}<Tag>{i.enabled ? "On" : "Off"} in project {i.scopeId}</Tag>{/each}
	</div>
</header>
