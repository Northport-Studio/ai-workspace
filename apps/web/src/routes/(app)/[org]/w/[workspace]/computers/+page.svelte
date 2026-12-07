<script lang="ts">
	/*
	 * Computers (plan 12): each machine Yard runs on, whose it is, what it offers, what it may do and who may use it,
	 * and what runs on it now. Settings open over the page (`?runner=<id>`); Connect a computer opens `?connect`.
	 * "Runner" stays in code and the CLI (`yard computers` is `yard remote runners`); people read "computer".
	 */
	import type { components } from "@yard/shared/client";
	import { Button, Icon, Status, Tag } from "@yard/shared/ui";
	import { page } from "$app/state";
	import { api, unwrap } from "#lib/api.ts";
	import { computerRows, type ComputerRow } from "#lib/computers/computers.ts";
	import { busyRows } from "#lib/format/runners.ts";
	import { connectUrl, runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import { WorkspaceRunnersState } from "#lib/runners/workspace-runners.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { RunnersState } from "#lib/state/runners.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	type RunnerBusy = components["schemas"]["RunnerBusy"];

	const session = useSession();
	const org = getOrgState();
	const workspace = $derived(session.workspace!);
	const runners = new RunnersState(() => session.workspace?.orgId);
	const here = new WorkspaceRunnersState(() => session.workspace?.id);
	const rows = $derived(computerRows(runners.runners, here.data, { admin: org.isAdmin }));
	/** What runs on each computer the viewer manages, read when the page opens and every half minute. */
	let busy = $state<Record<string, RunnerBusy>>({});
	/** The computer a ⌘K result or a link pointed at (`?computer=<id>`). */
	const wanted = $derived(page.url.searchParams.get("computer"));

	async function readBusy(row: ComputerRow): Promise<void> {
		if (!row.manages || !row.online) return;
		try {
			const read = row.kind === "personal" ? await unwrap(api.GET("/v1/me/runners/{id}/busy", { params: { path: { id: row.id } } })) : await unwrap(api.GET("/v1/orgs/{org}/runners/{id}/busy", { params: { path: { org: workspace.orgId, id: row.id } } }));
			busy = { ...busy, [row.id]: read };
		} catch {
			// Unknown is shown as "not listed", as for an older computer.
		}
	}

	$effect(() => {
		void workspace.id;
		void runners.load().then(() => Promise.all(rows.map(readBusy)));
		void here.load();
		const stop = runners.watch(15_000);
		const timer = setInterval(() => void Promise.all(rows.map(readBusy)), 30_000);
		return () => {
			stop();
			clearInterval(timer);
		};
	});
	$effect(() => {
		if (!wanted) return;
		document.querySelector(`[data-computer="${CSS.escape(wanted)}"]`)?.scrollIntoView({ block: "center" });
	});
</script>

<svelte:head><title>Computers · {workspace.name} · Yard</title></svelte:head>

<div class="min-h-0 min-w-0 flex-1 overflow-y-auto" data-view="computers" data-scroll>
	<div class="mx-auto flex w-full max-w-[1064px] flex-col gap-6 px-6 pb-16 pt-8 max-sm:px-4 max-sm:pt-4">
		<div class="flex flex-wrap items-center gap-3">
			<h1 class="m-0 text-h1 font-bold max-sm:text-h2">Computers</h1>
			<span class="text-body text-fg-muted">{rows.length}</span>
			<span class="flex-1"></span>
			<Button variant="ghost" size="sm" href="/docs/install/runner">How computers work</Button>
			<Button variant="primary" size="sm" href={connectUrl(page.url.href, true, workspace.id)}>Connect a computer</Button>
		</div>
		<p class="m-0 max-w-[68ch] text-body text-fg-muted">The machines your workspaces, projects and agents run on: the organization's servers, Yard's, and your own laptop. A person's computer runs only their work unless they share it.</p>

		{#if !runners.loaded}
			<p class="m-0 text-body text-fg-muted">Loading computers…</p>
		{:else if runners.error}
			<p class="m-0 text-body text-danger" role="alert">{runners.error}</p>
		{:else if !rows.length}
			<p class="m-0 text-body text-fg-muted">No computer yet. Connect one to run workspaces and agents on it.</p>
		{:else}
			<ul class="m-0 flex list-none flex-col gap-3 p-0" data-computers-list>
				{#each rows as row (row.id)}
					{@const work = busy[row.id]}
					<li class={["flex flex-col gap-3 rounded-card border p-4", wanted === row.id ? "border-accent" : "border-line"]} data-computer={row.id}>
						<div class="flex flex-wrap items-center gap-2">
							<span class="flex size-8 flex-none items-center justify-center rounded-control bg-surface text-fg-muted"><Icon name="monitor" size={16} /></span>
							<span class="font-semibold">{row.name}</span>
							<Status variant="chip" tone={row.online ? "ok" : "neutral"} label={row.online ? "Online" : "Offline"} />
							<Tag>{row.owner}</Tag>
							{#if row.home}<Tag>This workspace runs here</Tag>{/if}
							<span class="flex-1"></span>
							{#if row.manages}<Button variant="ghost" size="sm" href={runnerSettingsUrl(page.url.href, row.id)}>Settings</Button>{/if}
						</div>
						<p class="m-0 text-small text-fg-muted" data-computer-spec>{row.spec}{#each row.extras as extra (extra)} · {extra}{/each}</p>
						<dl class="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-small max-sm:grid-cols-1">
							<dt class="text-fg-muted">May do</dt>
							<dd class="m-0">{row.may.length ? row.may.join(" · ") : "Nothing yet"}</dd>
							<dt class="text-fg-muted">Who may use it</dt>
							<dd class="m-0">{row.who}</dd>
							<dt class="text-fg-muted">Runs now</dt>
							<dd class="m-0" data-computer-work>
								{row.workspaces} workspace{row.workspaces === 1 ? "" : "s"}
								{#if work}
									{#if work.work.length || work.hidden}
										<ul class="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
											{#each busyRows(work, Date.now(), page.params.org) as item, i (i)}
												<li>{item.what}: {#if item.href}<a href={item.href}>{item.title}</a>{:else}{item.title}{/if} <span class="text-fg-muted">{item.since}</span></li>
											{/each}
											{#if work.hidden}<li class="text-fg-muted">and {work.hidden} more in workspaces you cannot open</li>{/if}
										</ul>
									{:else if work.listed}
										<span class="text-fg-muted"> · nothing else running</span>
									{/if}
								{:else if !row.manages && row.online}
									<span class="text-fg-muted"> · its owner sees what runs on it</span>
								{/if}
							</dd>
						</dl>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</div>
