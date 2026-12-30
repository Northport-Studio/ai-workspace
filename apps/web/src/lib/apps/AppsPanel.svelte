<script lang="ts">
	/*
	 * The Apps tab of a project: the apps of its repositories on the runner that hosts them, with Start / Stop / Reset for
	 * all of them, a row per app, and a drawer at the bottom for one app's logs, a database's data, or the env.
	 */
	import type { ResolvedApp } from "@yard/shared/contract";
	import { DB_ENGINES } from "@yard/shared/protocol";
	import { AppRow, Banner, Button, Checkbox, ConfirmDialog, DbTableView, DeviceLinkDialog, EmptyState, EnvEditor, LogView, PaperPane, Segmented, Spinner, Status, Tag, type AppRowUrl } from "@yard/shared/ui";
	import type { AppsView } from "./apps.svelte.ts";
	import ConfigDialog from "./ConfigDialog.svelte";
	import { hasDeviceLinks } from "./device-links.svelte.ts";

	interface Props {
		view: AppsView;
		/** The project's repositories (slugs), for a new app and the env scope. */
		repos: string[];
		/** A viewer: everything can be read, nothing started or changed. */
		readOnly: boolean;
	}

	let { view, repos, readOnly }: Props = $props();

	$effect(() => view.start());

	// The app whose logs or data opened stays in sight above the drawer.
	let list = $state<HTMLElement | null>(null); // ui-state: the list's element
	$effect(() => {
		const open = drawer && drawer.kind !== "env" ? `${drawer.repo}/${drawer.name}` : null;
		if (!open || !list) return;
		requestAnimationFrame(() => list?.querySelector(`[data-app-row="${CSS.escape(open)}"]`)?.scrollIntoView({ block: "nearest" }));
	});

	const data = $derived(view.data);
	const runsOn = $derived(data?.runsOn ?? null);
	const drawer = $derived(view.drawer);
	const drawerApp = $derived(drawer && drawer.kind !== "env" ? view.find(drawer) : undefined);
	const appRefs = $derived(view.apps.map((app) => ({ repo: app.repo, name: app.name })));

	function detail(app: ResolvedApp): string {
		const spec = app.spec;
		const ports = spec.ports.map((port) => `:${port.port}`).join(" ");
		if (spec.kind === "database" && spec.engine) return [`${spec.engine} ${spec.version ?? DB_ENGINES[spec.engine].version}`, ports].filter(Boolean).join(", ");
		const what = spec.kind === "static" ? (spec.publishDir ? `publishes ${spec.publishDir}` : spec.build) : spec.kind === "dockerfile" ? (spec.file ?? "Dockerfile") : spec.start;
		return [spec.workdir ? `${spec.workdir}/` : null, what, ports].filter(Boolean).join(", ");
	}

	/** A team app is opened through Yard, which signs the visitor in to its host first. Each address says which it is. */
	function urls(app: ResolvedApp): AppRowUrl[] {
		const list = app.instance?.urls ?? [];
		const several = new Set(list.map((link) => link.kind)).size > 1 || list.some((link) => link.kind === "edge");
		return list.map((link) => ({
			...link,
			href: link.visibility === "team" ? `/open-app?url=${encodeURIComponent(link.url)}` : link.url,
			where: several ? (link.kind === "edge" ? (runsOn?.edgeDomain ?? new URL(link.url).hostname.split(".").slice(1).join(".")) : "own domain") : undefined,
		}));
	}
</script>

<PaperPane flush class="flex-1">
	<div class="flex min-h-0 flex-1 flex-col" data-apps-view data-apps-count={view.apps.length} data-apps-loaded={view.loaded}>
		<!-- Header: the runner the apps run on, and what applies to every app. -->
		<div class="flex flex-none flex-wrap items-center gap-x-[12px] gap-y-[8px] border-b border-line px-[16px] py-[10px]">
			<div class="flex min-w-0 flex-[1_1_220px] flex-wrap items-center gap-[8px]" data-apps-runs-on={runsOn?.name ?? ""}>
				{#if runsOn}
					<span class="flex-none text-(length:--text-sm) text-(--text-2)">Runs on</span>
					<span class="flex-none text-(length:--text-sm) font-semibold text-fg">{runsOn.name}</span>
					{#if runsOn.domain}<span class="min-w-0 truncate font-mono text-(length:--text-sm) text-(--text-2)">*.{runsOn.domain}</span>{/if}
					{#if runsOn.edgeDomain}<Tag>{runsOn.edgeDomain}</Tag>{/if}
					{#if runsOn.kind === "personal"}<Tag>Personal</Tag>{:else if runsOn.kind === "official"}<Tag>Official</Tag>{/if}
					<Status variant="plain" label={runsOn.online ? "Online" : "Offline"} tone={runsOn.online ? "ok" : "danger"} title={runsOn.online ? "Computer online" : "Computer offline"} />
				{:else if view.loaded}
					<span class="text-(length:--text-sm) text-(--text-2)">No computer with hosting</span>
				{/if}
			</div>
			{#if !readOnly && view.apps.length}
				<div class="flex flex-wrap items-center gap-[6px]">
					<Button variant="primary" size="sm" loading={view.allBusy === "start"} disabled={!!view.allBusy || !view.anyStartable} onclick={() => void view.startAll()}>Start all</Button>
					<Button variant="secondary" size="sm" loading={view.allBusy === "stop"} disabled={!!view.allBusy || !view.anyRunning} onclick={() => void view.stopAll()}>Stop all</Button>
					<Button variant="secondary" size="sm" disabled={!!view.allBusy} onclick={() => view.askReset("all")}>Reset…</Button>
				</div>
			{/if}
			<div class="flex items-center gap-[6px]">
				<Button variant={drawer?.kind === "env" ? "secondary" : "ghost"} size="sm" onclick={() => view.toggleEnv()}>Env</Button>
				{#if !readOnly && repos.length}<Button variant="ghost" size="sm" onclick={() => view.add(repos)}>Add app</Button>{/if}
			</div>
		</div>

		<div bind:this={list} class="flex min-h-0 flex-1 flex-col gap-[14px] overflow-auto px-[16px] py-[14px]">
			{#if view.projectOnly.length}
				{@const only = view.projectOnly}
				{@const errors = only.flatMap((app) => (view.promoteErrors[`${app.repo}/${app.name}`] ? [`${app.name}: ${view.promoteErrors[`${app.repo}/${app.name}`]}`] : []))}
				<div data-apps-project-only={only.length}>
					<Banner tone="info">
						<span class="font-semibold">{only.length === 1 ? "1 app only in this project" : `${only.length} apps only in this project`}</span> · other projects of the workspace don't see {only.length === 1 ? "it" : "them"}.
						{#if errors.length}<span class="mt-1 block text-(length:--text-sm) text-danger-text" data-apps-promote-errors>{errors.join(" · ")}</span>{/if}
						{#snippet action()}
							{#if !readOnly}<Button variant="secondary" size="sm" loading={view.promotingAll} onclick={() => void view.promoteAll()}>Promote to workspace</Button>{/if}
						{/snippet}
					</Banner>
				</div>
			{/if}
			{#if view.blocked}
				<div data-apps-blocked><Banner tone="amber">{view.blocked}</Banner></div>
			{/if}
			{#if view.error && !data}
				<Banner tone="red">
					{view.error}
					{#snippet action()}<Button variant="secondary" size="sm" onclick={() => void view.load()}>Try again</Button>{/snippet}
				</Banner>
			{:else if !view.loaded}
				<div class="flex items-center gap-[8px] text-(length:--text-sm) text-(--text-2)"><Spinner />Reading the apps…</div>
			{:else if view.apps.length === 0}
				<div class="flex flex-1 items-start justify-center pt-[24px]" data-apps-empty>
					<EmptyState size="page" title="No apps yet" class="max-w-[440px]">
						Apps run this project's repositories on a computer with Hosting on: a web front end, an API, a worker, a database. The agent looks at the code in a workspace chat of its own and proposes the apps; you check each one and save it to this project or the whole workspace.
						{#snippet action()}
							{#if !readOnly}
								<div class="flex flex-wrap gap-[8px]">
									<Button variant="primary" size="sm" loading={view.asking} onclick={() => void view.setUpWithAgent()}>Set up apps</Button>
									{#if repos.length}<Button variant="ghost" size="sm" onclick={() => view.add(repos)}>Write one yourself</Button>{/if}
								</div>
							{/if}
						{/snippet}
					</EmptyState>
				</div>
			{:else}
				{#each view.groups as group (group.repo)}
					<section class="flex flex-col gap-[8px]" data-apps-repo={group.repo}>
						<span class="font-mono text-(length:--text-sm) font-medium text-(--text-2)">{group.repo}</span>
						{#each group.apps as app (`${app.repo}/${app.name}`)}
							{@const ref = { repo: app.repo, name: app.name }}
							<AppRow
								name={app.name}
								repo={app.repo}
								kind={app.spec.kind}
								detail={detail(app)}
								state={app.instance?.state ?? null}
								error={app.instance?.error}
								urls={urls(app)}
								source={app.source}
								overrides={app.overrides}
								missing={app.missing}
								noWorktree={app.noWorktree}
								envIssues={app.envIssues}
								onenv={() => view.edit(app, "env")}
								blocked={!!view.blocked}
								{readOnly}
								busy={view.busy.get(`${app.repo}/${app.name}`) ?? null}
								active={view.isOpen(ref, "logs") ? "logs" : view.isOpen(ref, "data") ? "data" : null}
								onstart={() => void view.startApp(ref)}
								onstop={() => void view.stopApp(ref)}
								onrestart={() => void view.restartApp(ref)}
								hostRename={app.hostRename}
								onrename={() => void view.renameApp(ref)}
								onrotatelink={() => void view.rotateLink(ref)}
								ondevice={hasDeviceLinks(app) ? () => view.devices.show(ref) : undefined}
								linkWarning={app.linkWarning}
								onlogs={() => view.toggleLogs(ref)}
								onbrowse={() => view.toggleData(ref)}
								onreset={() => view.askReset(ref)}
								onedit={() => view.edit(app)}
								onpromote={() => void view.promote(ref)}
							/>
						{/each}
					</section>
				{/each}
				{#if data?.hidden.length}
					<div class="flex flex-wrap items-center gap-[6px] text-(length:--text-sm) text-(--text-2)" data-apps-hidden>
						<span>Hidden:</span>
						{#each data.hidden as hidden (`${hidden.repo}/${hidden.name}`)}
							<span class="font-mono text-(--text-2)">{hidden.repo}/{hidden.name}</span>
							{#if !readOnly && hidden.by !== "org"}<Button variant="ghost" size="sm" onclick={() => void view.unhide(hidden)}>Show again</Button>{/if}
						{/each}
					</div>
				{/if}
			{/if}
		</div>

		{#if drawer}
			<!-- One app's logs or data, or the env: under the list, a bit over half of it. -->
			<div class="flex h-[48%] min-h-[240px] flex-none flex-col border-t border-line-strong max-sm:h-[68%]" data-apps-drawer={drawer.kind}>
				{#if drawer.kind === "logs"}
					<LogView
						class="min-h-0 flex-1"
						title="{drawer.repo}/{drawer.name}"
						lines={view.logLines}
						loading={view.logsLoading}
						error={view.logsError}
						live={!!drawerApp?.instance && drawerApp.instance.state !== "stopped" && drawerApp.instance.state !== "error"}
						oncopy={() => void view.copyLogs()}
						onclear={() => view.clearLogs()}
						onclose={() => view.close()}
					/>
				{:else if drawer.kind === "data"}
					<div class="flex flex-none items-center gap-[8px] border-b border-line bg-(--panel) px-[12px] py-[6px]">
						<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm) font-semibold">{drawer.repo}/{drawer.name}</span>
						<Button variant="ghost" size="sm" onclick={() => view.close()}>Close</Button>
					</div>
					<DbTableView
						class="min-h-0 flex-1"
						tables={view.tables}
						selected={view.table}
						rows={view.rows}
						offset={view.offset}
						limit={view.limit}
						loading={view.dbLoading}
						error={view.dbError}
						query={view.query}
						running={view.queryRunning}
						onselect={(table) => void view.selectTable(table)}
						onpage={(offset) => void view.page(offset)}
						onquerychange={(sql) => (view.query = sql)}
						onrun={() => void view.runQuery()}
					/>
				{:else}
					{@const layer = view.envTab === "project" ? view.projectEnv : view.workspaceEnv}
					<div class="flex flex-none flex-wrap items-center gap-[10px] border-b border-line bg-(--panel) px-[12px] py-[6px]">
						<span class="text-(length:--text-sm) font-semibold">Env</span>
						<Segmented
							label="Env layer"
							items={[
								{ value: "project", label: "Project" },
								{ value: "workspace", label: "Workspace" },
							]}
							value={view.envTab}
							onchange={(value) => (view.envTab = value as "project" | "workspace")}
						/>
						<span class="min-w-0 flex-[1_1_160px] text-(length:--text-sm) text-(--text-2)">{view.envTab === "project" ? "This project only; wins over the workspace." : "Every project in the workspace."}</span>
						<Button variant="ghost" size="sm" onclick={() => view.close()}>Close</Button>
					</div>
					<div class="min-h-0 flex-1 overflow-auto bg-(--panel) px-[12px] py-[10px]" data-env-layer={view.envTab}>
						{#if !layer.loaded && layer.loading}
							<div class="flex items-center gap-[8px] text-(length:--text-sm) text-(--text-2)"><Spinner />Reading…</div>
						{:else if !layer.loaded && layer.error}
							<Banner tone="red">{layer.error}</Banner>
						{:else}
							<EnvEditor entries={layer.entries} {repos} apps={appRefs} {readOnly} dirty={layer.dirty} saving={layer.saving} error={layer.error} onchange={(entries) => layer.change(entries)} onsave={() => void layer.save()} onopenapp={(repo, name) => view.openEnv(repo, name)} />
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</div>
</PaperPane>

{#if view.devices.open}
	{@const device = view.devices.view(view.apps)}
	{#if device}
		<DeviceLinkDialog name={device.name} links={device.links} pending={device.pending} selected={view.devices.selected} onselect={(i) => view.devices.select(i)} copied={view.devices.copied} oncopy={(url) => void view.devices.copy(url)} onclose={() => view.devices.close()} />
	{/if}
{/if}

{#if view.resetting}
	{@const target = view.resetting}
	<ConfirmDialog
		title={target === "all" ? "Reset all apps?" : `Reset ${target.name}?`}
		body="Removes the containers, images and logs on the computer. Databases lose their data and credentials, unless you keep them, and free subdomains are given up. The config stays."
		confirmLabel="Reset"
		tone="danger"
		busy={view.allBusy === "reset" || (target !== "all" && view.busy.get(`${target.repo}/${target.name}`) === "reset")}
		onconfirm={() => void view.confirmReset()}
		oncancel={() => (view.resetting = null)}
		data-dialog="apps-reset"
	>
		<div class="flex items-center gap-[9px] text-(length:--text-md) text-fg" data-keep-data>
			<Checkbox checked={view.keepData} label="Keep data" onchange={(checked) => (view.keepData = checked)} />
			<button type="button" class="min-h-6 border-none bg-transparent p-0 text-left text-inherit" onclick={() => (view.keepData = !view.keepData)}>Keep data (database volumes and credentials)</button>
		</div>
	</ConfirmDialog>
{/if}

{#if view.editor}
	<ConfigDialog editor={view.editor} onclose={() => (view.editor = null)} />
{/if}
