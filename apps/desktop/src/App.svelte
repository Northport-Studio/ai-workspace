<script lang="ts">
	/**
	 * Yard for desktop's window, in Pane: a title bar (the mark, who this computer runs for, the runner's state), a
	 * sidebar of pages and the page. Above every page, what needs the person: a problem, an update of the runner that
	 * waits for a yes, the warning that workspaces run without containers. Keys: ⌘, settings · ⌘R run the last project
	 * here again · ⌘Q quit (workspaces keep running).
	 */
	import { onMount } from "svelte";
	import { Banner, Button, Icon, type IconName, Logo, Status } from "@yard/shared/ui";
	import { checksPass, Desktop, type Page, recentProjects, serverName, stage } from "#lib/desktop.svelte.ts";
	import Activity from "#lib/screens/Activity.svelte";
	import Control from "#lib/screens/Control.svelte";
	import Logs from "#lib/screens/Logs.svelte";
	import Overview from "#lib/screens/Overview.svelte";
	import ProblemBanner from "#lib/screens/ProblemBanner.svelte";
	import Run from "#lib/screens/Run.svelte";
	import Settings from "#lib/screens/Settings.svelte";
	import Workspaces from "#lib/screens/Workspaces.svelte";
	import Setup from "#lib/screens/Setup.svelte";
	import TraceLog from "#lib/screens/TraceLog.svelte";
	import Welcome from "#lib/screens/Welcome.svelte";
	import type { RunMode } from "@yard/shared/desktop";

	const app = new Desktop();
	/** An error as one line, with where it was thrown (the stack's first frames). */
	const describe = (err: unknown) => (err instanceof Error ? `${err.message}${err.stack ? ` · ${err.stack.split("\n").slice(1, 4).map((l) => l.trim()).join(" · ")}` : ""}` : String(err));
	onMount(() => app.start());

	const s = $derived(app.state);
	const at = $derived(stage(s));
	const pending = $derived(s?.control?.pending.length ?? 0);
	const live = $derived(app.runs.filter((r) => r.state === "starting" || r.state === "running").length);
	// The sidebar: what this computer is, what runs on it, who may use it, and what it did.
	const GROUPS: { label: string; pages: { id: Page; label: string; icon: IconName }[] }[] = [
		{
			label: "This computer",
			pages: [
				{ id: "computer", label: "Overview", icon: "monitor" },
				{ id: "run", label: "Run", icon: "play" },
				{ id: "workspaces", label: "Projects on this machine", icon: "layers" },
			],
		},
		{
			label: "Control",
			pages: [
				{ id: "control", label: "Privacy & control", icon: "shield" },
				{ id: "activity", label: "Activity", icon: "history" },
				{ id: "logs", label: "Logs", icon: "file-text" },
				{ id: "settings", label: "Settings", icon: "settings" },
			],
		},
	];
	const pill = $derived(!s?.runner ? { label: "Not running", tone: "neutral" as const } : s.problem || pending ? { label: "Needs you", tone: "danger" as const } : s.runner.control.paused ? { label: "Paused", tone: "warn" as const } : s.runner.connected ? { label: "Online", tone: "ok" as const } : { label: "Offline", tone: "danger" as const });
	/** The runner here has a newer version waiting (it installs once no agent works): updating now stops their work. */
	const updateWaiting = $derived(!!s?.runner?.updatePending);
	const working = $derived(s?.runner?.agents.working ?? 0);
	// ui-state: the update banner's second step ("Agents are working: update anyway?").
	let confirmUpdate = $state(false);

	function go(page: Page) {
		app.page = page;
		if (page === "activity") void app.loadActivity();
		if (page === "logs") void app.loadLogs();
	}

	function quit() {
		const tauri = (globalThis as { __TAURI__?: { core?: { invoke?: (cmd: string, args: unknown) => Promise<unknown> } } }).__TAURI__;
		void tauri?.core?.invoke?.("quit", {}).catch(() => {});
	}

	function onkey(e: KeyboardEvent) {
		if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || at !== "computer") return;
		if (e.key === ",") go("settings");
		else if (e.key === "r" || e.key === "R") app.runLast();
		else if (e.key === "q" || e.key === "Q") quit();
		else return;
		e.preventDefault();
	}

	/** The Logs page follows the runner: read again every 2 seconds while it is open and Follow is on. */
	// ui-state: the Logs page's Follow switch.
	let follow = $state(true);
	$effect(() => {
		if (app.page !== "logs" || !follow) return;
		const timer = setInterval(() => void app.loadLogs(), 2000);
		return () => clearInterval(timer);
	});
</script>

<svelte:window onkeydown={onkey} />

<!-- Pane's .p-titlebar names a grid area of the app shell ("title"); this window is a plain two-row grid, so it sits in
     the first row (a named area this grid lacks would add a column and put the bar bottom-right). -->
<div class="grid h-screen grid-cols-1 grid-rows-[auto_minmax(0,1fr)] bg-(--bg) text-(--text)" data-desktop>
	<header class="p-titlebar" data-titlebar>
		<Logo size={20} />
		<span class="flex-1"></span>
		{#if s?.account}<span class="p-c3 p-sm">{s.account.user.name} · {serverName(s.server)}</span>{/if}
		{#if at === "computer" && (s?.setUp || s?.runner)}<Status label={pill.label} tone={pill.tone} />{/if}
	</header>

	<!-- A screen that throws while it draws would otherwise freeze the whole window on what it showed last: here it says
	     what failed, with the log, and can be tried again. -->
	<svelte:boundary onerror={(err: unknown) => app.noteWindow(`This screen failed to draw: ${describe(err)}`)}>
	{#snippet failed(err: unknown, reset: () => void)}
		<main class="flex flex-col items-center gap-4 overflow-auto px-4 py-10" data-screen-failed>
			<div class="w-full max-w-3xl"><Banner tone="red">This screen failed to draw: {describe(err)}
				{#snippet action()}<Button size="sm" onclick={reset}>Try again</Button>{/snippet}</Banner></div>
			<div class="w-full max-w-3xl"><TraceLog lines={app.trace} /></div>
		</main>
	{/snippet}
	{#if at === "loading"}
		<main class="flex flex-col items-center gap-6 overflow-auto px-4 py-10">
			<Status label="Starting" tone="info" spin />
			<div class="w-full max-w-3xl"><TraceLog lines={app.trace} /></div>
		</main>
	{:else if at === "welcome" || at === "setup"}
		<main class="overflow-auto px-4">
			{#if app.error}<div class="mx-auto max-w-3xl pt-3"><Banner tone="red">{app.error}</Banner></div>{/if}
			{#if at === "welcome"}
				<Welcome server={s!.server} connecting={s!.connecting} task={s!.task} switching={app.switching} onconnect={app.connect} onserver={app.useServer} />
			{:else}
				<Setup checks={s!.checks} task={s!.task} dataDir={s!.dataDir} platform={s!.platform} mode={s!.mode} existing={s!.existing} ready={checksPass(s!.checks)} oninstall={app.install} oncheck={app.check} onmode={app.chooseMode} onfinish={(mode: RunMode) => app.finishSetup(mode)} onadopt={app.adopt} />
			{/if}
		</main>
	{:else}
		<div class="grid min-h-0 grid-cols-1 md:grid-cols-[232px_minmax(0,1fr)]">
			<aside class="p-sidebar max-md:hidden pt-2" aria-label="Pages">
				{#each GROUPS as g (g.label)}
					<div class="p-side-label" id="desk-nav-{g.label}">{g.label}</div>
					<nav class="p-nav" aria-labelledby="desk-nav-{g.label}">
						{#each g.pages as p (p.id)}
							{@const on = app.page === p.id}
							<button type="button" class={["p-nav-item", on && "is-current"]} aria-current={on ? "page" : undefined} data-page={p.id} onclick={() => go(p.id)}>
								<Icon name={p.icon} size="md" />
								<span class="p-nav-label">{p.label}</span>
								{#if p.id === "control" && pending}<span class="p-status danger p-ml-auto" role="img" aria-label="{pending} waiting for you"></span>
								{:else if p.id === "run" && live}<span class="p-nav-count">{live}</span>{/if}
							</button>
						{/each}
					</nav>
				{/each}
			</aside>
			<!-- Narrow windows: the same pages as a row of tabs. -->
			<main class="min-w-0 overflow-auto">
				<nav class="p-hstack overflow-x-auto border-b border-line px-3 py-2 md:hidden" aria-label="Pages">
					{#each GROUPS.flatMap((g) => g.pages) as p (p.id)}
						<Button size="sm" variant={app.page === p.id ? "secondary" : "ghost"} icon={p.icon} onclick={() => go(p.id)}>{p.label}</Button>
					{/each}
				</nav>
				<div class="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 md:p-8">
					{#if app.error}<Banner tone="red">{app.error}</Banner>{/if}
					{#if s!.problem && app.page !== "computer"}<ProblemBanner problem={s!.problem} busy={!!s!.task?.running} onfix={app.fix} />{/if}
					{#if updateWaiting}
						<Banner tone={confirmUpdate ? "amber" : "info"} data-runner-update="">
							{#if confirmUpdate}
								{working} agent{working === 1 ? " is" : "s are"} working here: updating now stops {working === 1 ? "it" : "them"}, and {working === 1 ? "it picks" : "they pick"} up again after.
							{:else}
								An update of Yard on this computer is waiting. It installs by itself once no agent is working.
							{/if}
							{#snippet action()}
								{#if confirmUpdate}
									<Button size="sm" variant="ghost" onclick={() => (confirmUpdate = false)}>Wait</Button>
									<Button size="sm" variant="primary" onclick={() => { confirmUpdate = false; void app.updateNow(); }}>Update anyway</Button>
								{:else}
									<Button size="sm" variant="primary" onclick={() => (working ? (confirmUpdate = true) : void app.updateNow())}>Update now</Button>
								{/if}
							{/snippet}
						</Banner>
					{/if}
					{#if s!.mode === "direct" && s!.setUp && app.page !== "settings"}
						<Banner tone="amber" strip data-direct-mode="">
							Workspaces run without containers here: agents work as your account.
							{#snippet action()}<Button size="sm" variant="ghost" onclick={() => go("settings")}>Settings</Button>{/snippet}
						</Banner>
					{/if}

					{#if app.page === "computer"}
						<Overview desk={s!} tested={app.tested} testing={app.testing} copied={app.commandCopied} switching={app.switching} onfix={app.fix} onpause={app.pause} onresume={app.resume} onopen={(p?: string) => app.openYard(p)} oncontrol={() => go("control")} onworkspaces={() => go("workspaces")} onsettings={() => go("settings")} onupdate={app.updateNow} onmode={app.setMode} onstart={app.startRunner} onstop={app.stopRunner} ontest={app.testConnection} onconnect={app.connect} onadopt={app.adopt} oncopy={app.copyCommand} onserver={app.useServer} />
					{:else if app.page === "run"}
						<Run runs={app.runs} projects={recentProjects(s)} offline={!s!.runner?.connected} onrun={(w: string, k: "run" | "playtest") => app.runLocal(w, k)} onstop={app.stopRun} onopen={(u: string) => app.openRun(u)} />
					{:else if app.page === "workspaces"}
						<Workspaces desk={s!} oncreate={(org: string, name: string) => app.createWorkspace(org, name)} onfolder={app.shareFolder} onsettings={() => go("settings")} />
					{:else if app.page === "settings"}
						<Settings desk={s!} copied={app.copied} switching={app.switching} onmode={app.setMode} onisolation={app.setIsolation} onmore={app.moreAccounts} onaddorgs={app.addOrgs} onremoveorg={app.removeOrg} onserver={app.useServer} onauto={app.setAutoUpdate} onupdate={app.updateNow} oncopy={() => app.copySupport()} oncheck={app.check} webWindow={app.webWindow} onwebwindow={app.setWebWindow} lastCheck={app.lastCheck} checkingUpdates={app.checkingUpdates} oncheckupdates={app.canCheckUpdates ? app.checkUpdates : undefined} />
					{:else if app.page === "logs"}
						<Logs lines={app.logLines} {follow} copied={app.copied} onfollow={(on: boolean) => (follow = on)} onrefresh={() => void app.loadLogs()} oncopy={() => app.copySupport()} />
						<TraceLog lines={app.trace} />
					{:else if app.page === "control"}
						<Control control={s!.control} onlevel={app.setLevel} onanswer={app.answer} onremote={app.answerRemote} onblock={app.block} onallow={app.allow} />
					{:else}
						<Activity entries={app.activity} onfilter={(m: string) => app.loadActivity(m || undefined)} />
					{/if}
				</div>
			</main>
		</div>
	{/if}
	</svelte:boundary>
</div>

<style>
	/* See the note above the window's grid: the bar takes the first row, not the shell's "title" area. */
	[data-desktop] > header {
		grid-area: auto;
	}
</style>
