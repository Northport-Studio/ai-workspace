<script lang="ts">
	import { onMount } from "svelte";
	import { Banner, Button, Icon, type IconName, Logo, Status } from "@yard/shared/ui";
	import { checksPass, Desktop, type Page, serverName, stage } from "#lib/desktop.svelte.ts";
	import Activity from "#lib/screens/Activity.svelte";
	import Control from "#lib/screens/Control.svelte";
	import Logs from "#lib/screens/Logs.svelte";
	import Overview from "#lib/screens/Overview.svelte";
	import Settings from "#lib/screens/Settings.svelte";
	import Workspaces from "#lib/screens/Workspaces.svelte";
	import Setup from "#lib/screens/Setup.svelte";
	import TraceLog from "#lib/screens/TraceLog.svelte";
	import Welcome from "#lib/screens/Welcome.svelte";
	import Rail from "#lib/screens/Rail.svelte";
	import ConfirmConnect from "#lib/screens/ConfirmConnect.svelte";
	import { apiOrigin, inShell, invoke, isScreen, webOrigin } from "#lib/shell.ts";
	import type { RunMode } from "@yard/shared/desktop";

	const app = new Desktop();
	/** An error as one line, with where it was thrown (the stack's first frames). */
	const describe = (err: unknown) => (err instanceof Error ? `${err.message}${err.stack ? ` · ${err.stack.split("\n").slice(1, 4).map((l) => l.trim()).join(" · ")}` : ""}` : String(err));
	onMount(() => app.start());

	const s = $derived(app.state);
	const at = $derived(stage(s));
	// As the app's sidebar: an icon and a word, the page in use filled.
	const PAGES: { id: Page; label: string; icon: IconName }[] = [
		{ id: "computer", label: "Overview", icon: "home" },
		{ id: "workspaces", label: "Workspaces", icon: "layers" },
		{ id: "control", label: "Privacy & control", icon: "shield" },
		{ id: "activity", label: "Activity", icon: "history" },
		{ id: "logs", label: "Logs", icon: "file-text" },
		{ id: "settings", label: "Settings", icon: "gear" },
	];
	const pending = $derived(s?.control?.pending.length ?? 0);
	const pill = $derived(!s?.runner ? { label: "Not running", tone: "neutral" as const } : s.problem || pending ? { label: "Needs you", tone: "danger" as const } : s.runner.control.paused ? { label: "Paused", tone: "warn" as const } : s.runner.connected ? { label: "Online", tone: "ok" as const } : { label: "Offline", tone: "danger" as const });

	function go(page: Page) {
		app.page = page;
		if (page === "activity") void app.loadActivity();
		if (page === "logs") void app.loadLogs();
	}

	/**
	 * The web app in the window: in the shell, the rail switches between "Yard" (the web app of the server in use, in its
	 * own webview the shell places over `webArea`) and "This computer" (Welcome, setup, or the pages below). Outside the
	 * shell, or with a server whose web app is unknown, the window is as before: the runner pages only.
	 *
	 * First run: Welcome's Get started opens the web app on `/setup` (which signs the person in or up first). Its Computer
	 * step asks the shell to connect this computer (`connect_start`), which comes here as `yard:connect-start`; once
	 * approved there, the person's yes is asked on this side (`confirming`). Once connected, the window shows Yard.
	 */
	const web = $derived(inShell() ? webOrigin(s) : null);
	let view = $state<"yard" | "computer">("computer");
	const showWeb = $derived(at !== "loading" && !!web && view === "yard" && !s?.confirming);
	let webArea = $state<HTMLElement | null>(null);
	/** The page the web app opens on next (Get started: `/setup`); read once by the next `web_show`. */
	let nextPath: string | null = null;
	// Arriving at the computer (at start, or once the first run connected it), the window shows Yard.
	let lastStage: string = "loading";
	$effect(() => {
		if (at === "computer" && lastStage !== "computer") view = "yard";
		lastStage = at;
	});
	// A connection the web app approved waits for the person's yes on this side.
	$effect(() => {
		if (s?.confirming) view = "computer";
	});
	let answering = $state(false);
	async function answerConnect(yes: boolean) {
		answering = true;
		await app.confirmConnect(yes);
		answering = false;
		if (!yes) view = "yard";
	}
	function getStarted() {
		nextPath = "/setup";
		view = "yard";
	}
	$effect(() => {
		if (!showWeb || !webArea || !web) {
			void invoke("web_hide");
			return;
		}
		const area = webArea;
		const api = apiOrigin(s);
		const place = () => {
			const r = area.getBoundingClientRect();
			const path = nextPath;
			nextPath = null;
			void invoke("web_show", { origin: web, apiOrigin: api, path, x: r.left, y: r.top, width: r.width, height: r.height });
		};
		const watch = new ResizeObserver(place);
		watch.observe(area);
		addEventListener("resize", place);
		place();
		return () => {
			watch.disconnect();
			removeEventListener("resize", place);
		};
	});
	// The tray ("Open Yard", "This computer") and the web app (`open_runner_screen`) switch the window through the shell.
	onMount(() => {
		const onScreen = (e: Event) => {
			const screen = (e as CustomEvent).detail;
			if (!isScreen(screen)) return;
			if (screen === "yard") view = "yard";
			else {
				view = "computer";
				go(screen);
			}
		};
		const onConnect = () => void app.connectFromWeb();
		addEventListener("yard:screen", onScreen);
		addEventListener("yard:connect-start", onConnect);
		return () => {
			removeEventListener("yard:screen", onScreen);
			removeEventListener("yard:connect-start", onConnect);
		};
	});

	/** The Logs page follows the runner: read again every 2 seconds while it is open and Follow is on. */
	let follow = $state(true);
	$effect(() => {
		if (app.page !== "logs" || !follow) return;
		const timer = setInterval(() => void app.loadLogs(), 2000);
		return () => clearInterval(timer);
	});
</script>

<div class="flex min-h-screen flex-col bg-bg text-fg">
	<header class="flex items-center gap-3 border-b border-line bg-bg-subtle px-4 py-2" data-titlebar>
		<Logo size={20} />
		<span class="flex-1"></span>
		{#if s?.account}<span class="text-small text-fg-muted">{s.account.user.name} · {serverName(s.server)}</span>{/if}
		{#if at === "computer" && (s?.setUp || s?.runner)}<Status label={pill.label} tone={pill.tone} />{/if}
	</header>

	{#if app.error}<div class="px-4 pt-3"><Banner tone="red">{app.error}</Banner></div>{/if}

	<!-- A screen that throws while it draws would otherwise freeze the whole window on what it showed last: here it says
	     what failed, with the log, and can be tried again. -->
	<svelte:boundary onerror={(err: unknown) => app.noteWindow(`This screen failed to draw: ${describe(err)}`)}>
	{#snippet failed(err: unknown, reset: () => void)}
		<main class="flex flex-1 flex-col items-center gap-4 px-4 py-10" data-screen-failed>
			<div class="w-full max-w-3xl"><Banner tone="red">This screen failed to draw: {describe(err)}
				{#snippet action()}<Button size="sm" onclick={reset}>Try again</Button>{/snippet}</Banner></div>
			<div class="w-full max-w-3xl"><TraceLog lines={app.trace} /></div>
		</main>
	{/snippet}
	{#if at === "loading"}
		<main class="flex flex-1 flex-col items-center gap-6 px-4 py-10">
			<Status label="Starting" tone="info" spin />
			<div class="w-full max-w-3xl"><TraceLog lines={app.trace} /></div>
		</main>
	{:else}
		<div class="flex flex-1">
		{#if web}<Rail {view} tone={pill.tone} onview={(v) => (view = v)} />{/if}
		{#if showWeb}
			<!-- The shell draws the web app over this area; what shows here is only seen while it loads. -->
			<main class="flex flex-1 items-center justify-center" bind:this={webArea} data-web-area>
				<Status label="Opening Yard" tone="info" spin />
			</main>
		{:else if s?.confirming}
			<main class="flex-1 px-4"><ConfirmConnect orgs={s.confirming.orgs} busy={answering} onanswer={answerConnect} /></main>
		{:else if at === "welcome"}
			<main class="flex-1 px-4"><Welcome server={s!.server} connecting={s!.connecting} task={s!.task} switching={app.switching} onconnect={app.connect} onserver={app.useServer} web={!!web} onstart={getStarted} /></main>
		{:else if at === "setup"}
			<main class="flex-1 px-4">
				<Setup checks={s!.checks} task={s!.task} dataDir={s!.dataDir} platform={s!.platform} mode={s!.mode} existing={s!.existing} ready={checksPass(s!.checks)} oninstall={app.install} oncheck={app.check} onmode={app.chooseMode} onfinish={(mode: RunMode) => app.finishSetup(mode)} onadopt={app.adopt} />
			</main>
		{:else}
		<div class="flex flex-1 flex-col md:flex-row">
			<nav class="flex shrink-0 gap-1 overflow-x-auto border-line bg-bg-subtle p-3 md:w-56 md:flex-col md:border-r" aria-label="Pages">
				{#each PAGES as p (p.id)}
					<button
						type="button"
						class="flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-small whitespace-nowrap {app.page === p.id ? 'bg-surface-active font-semibold text-fg' : 'text-fg-muted hover:bg-surface-hover hover:text-fg'}"
						aria-current={app.page === p.id ? "page" : undefined}
						onclick={() => go(p.id)}
					>
						<Icon name={p.icon} size={16} />
						<span class="flex-1">{p.label}</span>
						{#if p.id === "control" && pending}<span class="rounded-full bg-danger px-1.5 text-tiny font-semibold text-on-accent tabular-nums">{pending}</span>{/if}
					</button>
				{/each}
			</nav>
			<main class="mx-auto w-full max-w-4xl min-w-0 flex-1 p-4 md:p-8">
				{#if app.page === "computer"}
					<Overview desk={s!} tested={app.tested} testing={app.testing} copied={app.commandCopied} switching={app.switching} onfix={app.fix} onpause={app.pause} onresume={app.resume} onopen={(p?: string) => app.openYard(p)} oncontrol={() => go("control")} onworkspaces={() => go("workspaces")} onsettings={() => go("settings")} onupdate={app.updateNow} onmode={app.setMode} onstart={app.startRunner} onstop={app.stopRunner} ontest={app.testConnection} onconnect={app.connect} onadopt={app.adopt} oncopy={app.copyCommand} onserver={app.useServer} />
				{:else if app.page === "workspaces"}
					<Workspaces desk={s!} oncreate={(org: string, name: string) => app.createWorkspace(org, name)} onfolder={app.shareFolder} onsettings={() => go("settings")} />
				{:else if app.page === "settings"}
					<Settings desk={s!} copied={app.copied} switching={app.switching} onmode={app.setMode} onisolation={app.setIsolation} onmore={app.moreAccounts} onaddorgs={app.addOrgs} onremoveorg={app.removeOrg} onserver={app.useServer} onauto={app.setAutoUpdate} onupdate={app.updateNow} oncopy={() => app.copySupport()} oncheck={app.check} />
				{:else if app.page === "logs"}
					<div class="flex flex-col gap-6">
						<Logs lines={app.logLines} {follow} copied={app.copied} onfollow={(on: boolean) => (follow = on)} onrefresh={() => void app.loadLogs()} oncopy={() => app.copySupport()} />
						<TraceLog lines={app.trace} />
					</div>
				{:else if app.page === "control"}
					<Control control={s!.control} onlevel={app.setLevel} onanswer={app.answer} onblock={app.block} onallow={app.allow} />
				{:else}
					<Activity entries={app.activity} onfilter={(m: string) => app.loadActivity(m || undefined)} />
				{/if}
			</main>
		</div>
		{/if}
		</div>
	{/if}
	</svelte:boundary>
</div>
