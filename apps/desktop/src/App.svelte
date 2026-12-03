<script lang="ts">
	import { onMount } from "svelte";
	import { Banner, Button, Logo, Status } from "@yard/shared/ui";
	import { checksPass, Desktop, type Page, stage } from "#lib/desktop.svelte.ts";
	import Activity from "#lib/screens/Activity.svelte";
	import Computer from "#lib/screens/Computer.svelte";
	import Control from "#lib/screens/Control.svelte";
	import Help from "#lib/screens/Help.svelte";
	import Logs from "#lib/screens/Logs.svelte";
	import Setup from "#lib/screens/Setup.svelte";
	import SignIn from "#lib/screens/SignIn.svelte";
	import TraceLog from "#lib/screens/TraceLog.svelte";
	import type { RunMode } from "#lib/types.ts";

	const app = new Desktop();
	/** An error as one line, with where it was thrown (the stack's first frames). */
	const describe = (err: unknown) => (err instanceof Error ? `${err.message}${err.stack ? ` · ${err.stack.split("\n").slice(1, 4).map((l) => l.trim()).join(" · ")}` : ""}` : String(err));
	onMount(() => app.start());

	const s = $derived(app.state);
	const at = $derived(stage(s));
	const PAGES: { id: Page; label: string }[] = [
		{ id: "computer", label: "This computer" },
		{ id: "logs", label: "Logs" },
		{ id: "control", label: "Privacy & control" },
		{ id: "activity", label: "Activity" },
		{ id: "help", label: "Help & logs" },
	];
	const pending = $derived(s?.control?.pending.length ?? 0);
	const pill = $derived(!s?.runner ? { label: "Not running", tone: "neutral" as const } : s.problem || pending ? { label: "Needs you", tone: "danger" as const } : s.runner.control.paused ? { label: "Paused", tone: "warn" as const } : s.runner.connected ? { label: "Online", tone: "ok" as const } : { label: "Offline", tone: "danger" as const });

	function go(page: Page) {
		app.page = page;
		if (page === "activity") void app.loadActivity();
		if (page === "logs") void app.loadLogs();
	}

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
		{#if s?.account}<span class="text-small text-fg-muted">{s.account.user.name}</span>{/if}
		{#if at === "computer"}<Status label={pill.label} tone={pill.tone} />{/if}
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
	{:else if at === "sign-in"}
		<main class="flex-1 px-4"><SignIn signIn={s!.signIn} server={s!.server} switching={app.switching} onsignin={app.signIn} onserver={app.useServer} /></main>
	{:else if at === "setup"}
		<main class="flex-1 px-4">
			<Setup checks={s!.checks} task={s!.task} dataDir={s!.dataDir} platform={s!.platform} mode={s!.mode} existing={s!.existing} ready={checksPass(s!.checks)} connecting={s!.connecting} oninstall={app.install} oncheck={app.check} onmode={app.chooseMode} oncontinue={(dir: string, mode: RunMode) => app.setUp(dir, mode)} onadopt={app.adopt} />
		</main>
	{:else}
		<div class="flex flex-1 flex-col md:flex-row">
			<nav class="flex shrink-0 gap-1 overflow-x-auto border-line bg-bg-subtle p-3 md:w-56 md:flex-col md:border-r" aria-label="Pages">
				{#each PAGES as p (p.id)}
					<button
						type="button"
						class="rounded-lg px-3 py-2 text-left text-small whitespace-nowrap {app.page === p.id ? 'bg-surface-active font-semibold' : 'hover:bg-surface-hover'}"
						aria-current={app.page === p.id ? "page" : undefined}
						onclick={() => go(p.id)}
					>
						{p.id === "control" && pending ? `${p.label} (${pending})` : p.label}
					</button>
				{/each}
			</nav>
			<main class="min-w-0 flex-1 p-4 md:p-8">
				{#if app.page === "computer"}
					<Computer desk={s!} name={s!.account ? `${s!.account.user.name.split(" ")[0]}'s computer` : "This computer"} onfix={app.fix} onpause={app.pause} onresume={app.resume} onlevel={app.setLevel} onopen={(p?: string) => app.openYard(p)} oncreate={(org: string, name: string) => app.createWorkspace(org, name)} oncontrol={() => go("control")} onupdate={app.updateNow} onmode={app.setMode} onstart={app.startRunner} onstop={app.stopRunner} ontest={app.testConnection} tested={app.tested} testing={app.testing} onaddorgs={app.addOrgs} onremoveorg={app.removeOrg} onisolation={app.setIsolation} onfolder={app.shareFolder} />
				{:else if app.page === "logs"}
					<div class="flex flex-col gap-6">
						<Logs lines={app.logLines} {follow} copied={app.copied} onfollow={(on: boolean) => (follow = on)} onrefresh={() => void app.loadLogs()} oncopy={() => app.copySupport()} />
						<TraceLog lines={app.trace} />
					</div>
				{:else if app.page === "control"}
					<Control control={s!.control} onlevel={app.setLevel} onanswer={app.answer} onblock={app.block} onallow={app.allow} />
				{:else if app.page === "activity"}
					<Activity entries={app.activity} onfilter={(m: string) => app.loadActivity(m || undefined)} />
				{:else}
					<Help desk={s!} copied={app.copied} switching={app.switching} oncopy={() => app.copySupport()} oncheck={app.check} onauto={app.setAutoUpdate} onupdate={app.updateNow} onserver={app.useServer} />
				{/if}
			</main>
		</div>
	{/if}
	</svelte:boundary>
</div>
