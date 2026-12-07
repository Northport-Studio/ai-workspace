<script lang="ts">
	/*
	 * One mod: its drafts first (Approve, Refine with a note, Reject; a draft that asks for new access says so on a line
	 * of its own), then where it is on, its files and its history, where an earlier version can be put back. A By Yard
	 * mod changed here becomes this workspace's copy; "Update" proposes By Yard's newer version as a draft.
	 */
	import type { ModDetail, ModDraftDto } from "@yard/shared/contract";
	import { Button, Icon, Status, Tag, TextArea, Toggle } from "@yard/shared/ui";
	import { page } from "$app/state";
	import { goto } from "$app/navigation";
	import { api, unwrap } from "#lib/api.ts";
	import ModSetup from "#lib/mods/ModSetup.svelte";
	import ModWebhooks from "#lib/mods/ModWebhooks.svelte";
	import PublishMod from "#lib/mods/PublishMod.svelte";
	import ReportBroken from "#lib/mods/ReportBroken.svelte";
	import { ModSetupState } from "#lib/mods/mod-setup.svelte.ts";
	import { ModWebhooksState } from "#lib/mods/mod-webhooks.svelte.ts";
	import { PublishModState } from "#lib/mods/publish-mod.svelte.ts";
	import { ReportBrokenState, type ReportTarget } from "#lib/mods/report-broken.svelte.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const modId = $derived(page.params.mod ?? "");
	/** A project's own mod (`.yard/mods`) is seen from its project: `?project=ctr_…`. */
	const projectId = $derived(page.url.searchParams.get("project"));

	let mod = $state.raw<ModDetail | null>(null);
	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let refining = $state<string | null>(null);
	let note = $state("");
	let file = $state<string | null>(null);
	/** The Report broken and Publish dialogs while open, each made fresh when it opens. */
	let reporting = $state<ReportBrokenState | null>(null);
	let publishing = $state<PublishModState | null>(null);
	let focusStep = $state<number | null>(null);
	const workspaceId = $derived(workspace.id);
	/** The mod's setup and webhooks sections: made again for another mod. */
	const setup = $derived(new ModSetupState(workspaceId, modId, projectId));
	const webhooks = $derived(new ModWebhooksState(workspaceId, modId));
	const report = (target: ReportTarget) => (reporting = new ReportBrokenState(workspace.id, modId, target));

	const open = $derived(mod?.drafts.filter((d) => d.status === "open" || d.status === "refining") ?? []);
	const decided = $derived(mod?.drafts.filter((d) => d.status === "approved" || d.status === "rejected").slice(0, 10) ?? []);
	const files = $derived(mod ? Object.keys(mod.files).sort() : []);

	async function load(): Promise<void> {
		try {
			mod = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}", { params: { path: { ws: workspace.id, mod: modId }, query: projectId ? { project: projectId } : {} } }));
			// A mod still being made is only a draft: its editor is where it is.
			if (mod.pending) return void goto(`${base}/mods/${modId}/edit`, { replaceState: true });
			file ??= files.includes("mod.json") ? "mod.json" : (files[0] ?? null);
			error = null;
		} catch (err) {
			error = (err as Error).message || "This mod could not load.";
		}
	}

	async function act(key: string, run: () => Promise<unknown>, done: string): Promise<void> {
		busy = key;
		try {
			await run();
			toasts.show(done);
			await load();
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
		} finally {
			busy = null;
		}
	}

	const decide = (draft: ModDraftDto, decision: "approve" | "reject" | "refine", feedback?: string) =>
		act(
			`${draft.id}:${decision}`,
			() => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/drafts/{draft}/decision", { params: { path: { ws: workspace.id, mod: modId, draft: draft.id } }, body: { decision, ...(feedback ? { feedback } : {}) } })),
			decision === "approve" ? "Approved: the change is live." : decision === "refine" ? "Sent back with your note." : "Rejected.",
		).then(() => {
			refining = null;
			note = "";
		});

	const restore = (rev: number) => act(`rev:${rev}`, () => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/restore", { params: { path: { ws: workspace.id, mod: modId } }, body: { rev } })), `Version ${rev} is back, as a new version.`);
	const update = () => act("update", () => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/update", { params: { path: { ws: workspace.id, mod: modId } } })), "By Yard's newer version is a draft to review.");
	const turn = (scope: "workspace" | "user", enabled: boolean) => act(`on:${scope}`, () => unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/enabled", { params: { path: { ws: workspace.id, mod: modId } }, body: { scope, enabled } })), `${mod?.name ?? "The mod"} is ${enabled ? "on" : "off"} ${scope === "user" ? "for you" : "here"}.`);

	async function remove(): Promise<void> {
		if (!mod || !confirm(`Remove ${mod.name}? Its files, history, cache and webhooks go; the things it made stay.`)) return;
		busy = "remove";
		try {
			await unwrap(api.DELETE("/v1/workspaces/{ws}/mods/{mod}", { params: { path: { ws: workspace.id, mod: modId } } }));
			toasts.show(`${mod.name} is removed; .yard/mods.lock follows.`);
			await goto(`${base}/mods`);
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
		} finally {
			busy = null;
		}
	}

	const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

	$effect(() =>
		hub.subscribe(`ws:${workspace.id}`, (event) => {
			if (event.name === "mods.changed" && (event.payload as { modId?: string }).modId === modId) void load();
		}),
	);
	$effect(() => {
		void modId;
		void load();
	});
	$effect(() => void setup.load());
	$effect(() => void webhooks.load());
</script>

<svelte:head><title>{mod?.name ?? "Mod"} · Mods · {workspace.name} · Yard</title></svelte:head>

<div class="min-h-0 min-w-0 flex-1 overflow-y-auto" data-view="mod" data-scroll>
	<div class="mx-auto flex w-full max-w-[1064px] flex-col gap-6 px-6 pb-16 pt-8 max-sm:px-4 max-sm:pt-4">
		<a href={`${base}/mods`} class="flex items-center gap-1.5 text-small text-fg-muted no-underline hover:text-fg"><Icon name="arrow-left" size={16} />Mods</a>
		{#if error}
			<p class="m-0 text-body text-danger" role="alert">{error}</p>
		{:else if !mod}
			<p class="m-0 text-body text-fg-muted">Loading…</p>
		{:else}
			<header class="flex flex-wrap items-center gap-3">
				<h1 class="m-0 text-h1 font-bold max-sm:text-h2">{mod.name}</h1>
				<span class="text-body text-fg-muted">{mod.version} · rev {mod.rev}</span>
				<Tag>{mod.source === "byyard" ? "By Yard" : mod.copiedFrom ? `Copy of ${mod.copiedFrom.id} ${mod.copiedFrom.version}` : mod.home === "project" ? "Project" : mod.home === "user" ? "Yours" : mod.home === "org" ? "Org" : "Workspace"}</Tag>
				{#if mod.origin}<Tag>{mod.origin.repo}{mod.origin.path ? `/${mod.origin.path}` : ""} · {mod.origin.sha.slice(0, 7)}</Tag>{/if}
				<span class="flex-1"></span>
				<Button variant="ghost" size="sm" onclick={() => report({})}>Report broken</Button>
				{#if mod.canEdit && mod.home !== "project"}
					<Button variant="secondary" size="sm" href={`${base}/mods/${mod.id}/edit`} data-mod-edit><Icon name={mod.source === "byyard" ? "copy" : "pencil"} size={16} />{mod.source === "byyard" ? "Copy and change" : mod.pending ? "Open editor" : "Edit"}</Button>
				{/if}
				{#if mod.copiedFrom && mod.canEdit}<Button variant="secondary" size="sm" loading={busy === "update"} onclick={() => void update()}>Check for By Yard's update</Button>{/if}
				{#if mod.origin && mod.canEdit}<Button variant="secondary" size="sm" loading={busy === "update"} onclick={() => void update()}>Check for updates</Button>{/if}
				{#if mod.source !== "byyard" && mod.canEdit}<Button variant="secondary" size="sm" onclick={() => (publishing = new PublishModState(workspace.id, mod!))}><Icon name="github" size={16} />Publish</Button>{/if}
				{#if mod.origin && mod.canEdit}<Button variant="ghost" size="sm" loading={busy === "remove"} onclick={() => void remove()}>Remove</Button>{/if}
			</header>
			{#if mod.description}<p class="m-0 max-w-[68ch] text-body text-fg-muted">{mod.description}</p>{/if}
			{#if mod.problems.length}
				<Status variant="banner" tone="danger" label="This mod has problems, so it stays off until they are fixed.">
					<ul class="m-0 pl-4">{#each mod.problems as p (p.path + p.message)}<li><code>{p.path}</code>: {p.message}</li>{/each}</ul>
				</Status>
			{/if}

			<section class="flex flex-wrap gap-6 text-small" aria-label="Where it is on">
				<label class="flex items-center gap-2"><span class="text-fg-muted">On in this workspace</span><Toggle checked={mod.installs.find((i) => i.scope === "workspace")?.enabled ?? mod.on} label="On in this workspace" disabled={!session.canEdit || !!busy || mod.problems.length > 0} onchange={(on) => void turn("workspace", on)} /></label>
				<label class="flex items-center gap-2"><span class="text-fg-muted">On for me</span><Toggle checked={mod.on} label="On for me" disabled={!!busy || mod.problems.length > 0} onchange={(on) => void turn("user", on)} /></label>
				{#each mod.installs.filter((i) => i.scope === "project") as i (i.scopeId)}<Tag>{i.enabled ? "On" : "Off"} in project {i.scopeId}</Tag>{/each}
			</section>

			<ModSetup model={setup} canEdit={mod.canEdit} {focusStep} onwebhooks={() => void webhooks.load()} />
			<ModWebhooks model={webhooks} canEdit={mod.canEdit} onreport={(webhook) => report({ webhook })} />

			<section class="flex flex-col gap-3" aria-labelledby="mod-drafts" data-mod-drafts>
				<h2 id="mod-drafts" class="m-0 text-h3 font-semibold">Drafts {#if open.length}<span class="text-fg-muted">{open.length}</span>{/if}</h2>
				{#if !open.length}<p class="m-0 text-body text-fg-muted">No drafts waiting. Changes, also an agent's (<code>yard mod draft</code>), arrive here first.</p>{/if}
				{#each open as draft (draft.id)}
					<article class="flex flex-col gap-3 rounded-card border border-line p-4" data-draft={draft.id}>
						<div class="flex flex-wrap items-center gap-2">
							<span class="font-semibold">{draft.summary}</span>
							<span class="text-small text-fg-muted">by {draft.byName ?? draft.by ?? "someone"} · {when(draft.createdAt)}</span>
							{#if draft.status === "refining"}<Status tone="info" label="Sent back" />{/if}
						</div>
						{#if draft.feedback}<p class="m-0 text-small text-fg-muted">Note sent back: {draft.feedback}</p>{/if}
						{#if draft.newNeeds.length}<p class="m-0 text-small text-warn" data-draft-needs><Icon name="shield" size={16} /> Asks for new access: {draft.newNeeds.join(", ")}</p>{/if}
						{#each draft.problems as p (p.path + p.message)}<p class="m-0 text-small text-danger"><code>{p.path}</code>: {p.message}</p>{/each}
						<details class="text-small">
							<summary class="cursor-pointer text-fg-muted">{draft.changes.length} file{draft.changes.length === 1 ? "" : "s"} changed</summary>
							{#each draft.changes as change (change.path)}
								<div class="mt-2 flex flex-col gap-1">
									<code class="font-semibold">{change.path}{change.after === null ? " (removed)" : change.before === null ? " (new)" : ""}</code>
									{#if change.after !== null}<pre class="m-0 max-h-64 overflow-auto rounded-control bg-surface p-2 text-small">{change.after}</pre>{/if}
								</div>
							{/each}
						</details>
						{#if mod.canEdit}
							{#if refining === draft.id}
								<TextArea value={note} label="What should change?" rows={3} oninput={(v) => (note = v)} />
								<div class="flex flex-wrap gap-2">
									<Button size="sm" disabled={!note.trim()} loading={busy === `${draft.id}:refine`} onclick={() => void decide(draft, "refine", note.trim())}>Send back</Button>
									<Button size="sm" variant="ghost" onclick={() => (refining = null)}>Cancel</Button>
								</div>
							{:else}
								<div class="flex flex-wrap gap-2">
									<Button size="sm" variant="primary" disabled={draft.problems.length > 0} loading={busy === `${draft.id}:approve`} onclick={() => void decide(draft, "approve")}>Approve</Button>
									<Button size="sm" variant="secondary" onclick={() => (refining = draft.id)}>Refine</Button>
									<Button size="sm" variant="ghost" loading={busy === `${draft.id}:reject`} onclick={() => void decide(draft, "reject")}>Reject</Button>
								</div>
							{/if}
						{/if}
					</article>
				{/each}
				{#if decided.length}
					<details class="text-small"><summary class="cursor-pointer text-fg-muted">Decided drafts</summary>
						<ul class="m-0 mt-2 flex list-none flex-col gap-1 p-0">{#each decided as d (d.id)}<li>{d.status === "approved" ? "Approved" : "Rejected"}: {d.summary} · {d.decidedAt ? when(d.decidedAt) : ""}</li>{/each}</ul>
					</details>
				{/if}
			</section>

			<section class="flex flex-col gap-3" aria-labelledby="mod-files">
				<h2 id="mod-files" class="m-0 text-h3 font-semibold">Files</h2>
				<div class="flex gap-4 max-sm:flex-col">
					<ul class="m-0 flex w-56 flex-none list-none flex-col gap-0.5 p-0 max-sm:w-full">
						{#each files as path (path)}<li><button type="button" class={["w-full truncate rounded-control px-2 py-1 text-left text-small", file === path ? "bg-surface font-semibold text-fg" : "text-fg-muted hover:bg-surface"]} onclick={() => (file = path)}>{path}</button></li>{/each}
					</ul>
					{#if file}<pre class="m-0 min-w-0 flex-1 overflow-auto rounded-control border border-line bg-surface p-3 text-small">{mod.files[file]}</pre>{/if}
				</div>
			</section>

			{#if mod.history.length}
				<section class="flex flex-col gap-3" aria-labelledby="mod-history" data-mod-history>
					<h2 id="mod-history" class="m-0 text-h3 font-semibold">History</h2>
					<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-card border border-line p-0">
						{#each mod.history as h (h.rev)}
							<li class="flex flex-wrap items-center gap-3 px-4 py-2 text-small">
								<span class="font-semibold">rev {h.rev}</span><span class="min-w-0 flex-1 truncate">{h.message}</span><span class="text-fg-muted">{when(h.createdAt)}</span>
								{#if mod.canEdit && h.rev !== mod.rev}<Button size="xs" variant="ghost" loading={busy === `rev:${h.rev}`} onclick={() => void restore(h.rev)}>Put back</Button>{/if}
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		{/if}
	</div>
</div>

{#if reporting}<ReportBroken model={reporting} onclose={() => (reporting = null)} onstep={(n) => (focusStep = n)} />{/if}
{#if publishing && mod}<PublishMod model={publishing} onclose={() => (publishing = null)} ondone={() => void load()} />{/if}
