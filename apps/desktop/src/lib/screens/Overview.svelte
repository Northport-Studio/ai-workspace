<script lang="ts">
	/**
	 * Overview: this computer at a glance. Who it is connected as, what needs the person (a problem, a request, an
	 * update), then its two jobs side by side: the terminal (`yard` commands act as the person) and the computer (who may
	 * run workspaces here, or the offer to start doing so), what runs now, what the computer has and the agent sessions on it, and the server at the foot.
	 */
	import { compareVersions, timeAgo, VERSION_RE } from "@yard/shared";
	import { Banner, Button, Icon, PageHeader, Status } from "@yard/shared/ui";
	import { serverName } from "../desktop.svelte.ts";
	import type { DesktopState, RunMode, ServerKind } from "@yard/shared/desktop";
	import ModeCard from "./ModeCard.svelte";
	import ProblemBanner from "./ProblemBanner.svelte";
	import ServerRow from "./ServerRow.svelte";

	interface Props {
		desk: DesktopState;
		tested: { ok: boolean; lines: { ok: boolean; text: string }[] } | null;
		testing: boolean;
		copied: boolean;
		switching: boolean;
		onfix: (fix: string) => void;
		onpause: () => void;
		onresume: () => void;
		onopen: (path?: string) => void;
		oncontrol: () => void;
		onworkspaces: () => void;
		onsettings: () => void;
		onupdate: () => void;
		onmode: (mode: RunMode) => void;
		onstart: () => void;
		onstop: () => void;
		ontest: () => void;
		/** "Run workspaces on this computer": `yard connect` again, choosing to run workspaces this time. */
		onconnect: () => void;
		onadopt: (dataDir: string) => void;
		oncopy: (text: string) => void;
		onserver: (kind: ServerKind, apiUrl?: string) => void;
	}
	let { desk, tested, testing, copied, switching, onfix, onpause, onresume, onopen, oncontrol, onworkspaces, onsettings, onupdate, onmode, onstart, onstop, ontest, onconnect, onadopt, oncopy, onserver }: Props = $props();

	const COMMAND = "yard workspace list";
	const r = $derived(desk.runner);
	const busy = $derived(!!desk.task?.running);
	const serviceBusy = $derived(desk.task?.kind === "service" && desk.task.running);
	const serviceFailed = $derived(desk.task?.kind === "service" && !desk.task.running && desk.task.ok === false ? desk.task : null);
	const serviceReason = $derived(serviceFailed ? ([...serviceFailed.events].reverse().find((e) => e.type === "detail") as { text: string } | undefined)?.text : undefined);
	const engineProblem = $derived(desk.mode === "docker" && !!desk.problem && /^YRD-(DOCKER|WSL|VIRT)-/.test(desk.problem.code));
	const pending = $derived(desk.control?.pending.length ?? 0);
	const platform = $derived(desk.platform === "win32" ? "Windows" : desk.platform === "darwin" ? "macOS" : "Linux");
	const cpus = $derived(r?.machine.cpus ?? desk.spec?.cpus ?? null);
	const mem = $derived(r?.machine.memTotalBytes ?? desk.spec?.memBytes ?? null);
	const spec = $derived([platform, cpus ? `${cpus} CPU` : null, mem ? `${Math.round(mem / 1e9)} GB` : null, `yard ${desk.version}`].filter(Boolean).join(" · "));
	const wsName = (id: string) => desk.workspaceNames?.[id] ?? id;
	const orgName = (id: string) => desk.account?.orgs.find((o) => o.id === id || o.slug === id)?.name ?? (id === "default" ? (desk.account?.orgs[0]?.name ?? "") : id);

	/** A runner of this app is here (set up, running, or its setup under way). */
	const hasRunner = $derived(desk.setUp || !!r);
	const orgs = $derived(desk.connections.filter((c) => c.scope === "org").map((c) => c.orgName ?? c.name));
	const personal = $derived(desk.connections.some((c) => c.scope === "personal"));
	const runnerFor = $derived(orgs.length ? orgs.join(", ") : "you");
	const whoCanUse = $derived(orgs.length ? `${personal ? "You and everyone" : "Everyone"} in ${orgs.join(", ")} can use it.` : "Only you can use it.");
	const runnerStatus = $derived(!r ? { label: "Not running", tone: "neutral" as const } : r.control.paused ? { label: "Paused", tone: "warn" as const } : r.connected ? { label: "Online", tone: "ok" as const } : { label: "Offline", tone: "danger" as const });
	const connectTask = $derived(desk.task?.kind === "connect" ? desk.task : null);
	const running = $derived(r?.workspaces.filter((w) => w.busy.length > 0) ?? []);
	const firstName = $derived(desk.account?.user.name ?? "");
	/** The organization slug in Yard's addresses for a runner namespace (`default` or an extra organization's). */
	const orgSlugOf = (local: string) => desk.connections.find((c) => c.local === local && c.orgSlug)?.orgSlug ?? desk.account?.orgs.find((o) => o.id === local || o.slug === local)?.slug ?? desk.account?.orgs[0]?.slug ?? null;
	const homeOrg = $derived(orgSlugOf("default"));
	/** Workspaces here that Yard has told the slug of, each with a link to its Mods. */
	const modLinks = $derived((r?.workspaces ?? []).flatMap((w) => {
		const slug = desk.workspaceSlugs?.[w.id];
		const org = orgSlugOf(w.org);
		return slug && org ? [{ id: w.id, name: wsName(w.id), path: `/${org}/w/${slug}/mods` }] : [];
	}));
	const caps = $derived(r?.capabilities ?? null);
	const capLines = $derived(caps ? [
		{ label: "System", value: `${caps.os} ${caps.arch}` },
		{ label: "Docker", value: caps.docker ? `${caps.docker}${caps.sandboxedDocker ? " (sandboxed)" : ""}` : "Not installed" },
		{ label: "Graphics", value: caps.gpu.length ? caps.gpu.join(", ") : "No GPU found" },
		{ label: "Screen", value: caps.display ? "Has a display" : "No display" },
		{ label: "Git", value: caps.git ?? "Not installed" },
		{ label: "Agents", value: caps.agents.length ? caps.agents.join(", ") : "None installed" },
	] : []);
	const sessions = $derived(r?.sessions ?? []);
	/** The runner here is an older build than this app's (the window offers to update it when it does not run). */
	const runnerBehind = $derived(!!desk.runnerVersion && VERSION_RE.test(desk.runnerVersion) && VERSION_RE.test(desk.version) && compareVersions(desk.runnerVersion, desk.version) < 0);

	const lead = $derived(!hasRunner ? "The yard command works as you. No workspaces run on this computer." : !r ? "Yard does not run on this computer right now: start it to take work." : r.control.paused ? "Paused: nothing new starts on this computer." : r.connected ? `Online. It runs work for ${runnerFor === "you" ? "you" : runnerFor} and waits for agents' commands.` : "This computer is not connected to the server.");
</script>

<section class="flex flex-col gap-6" data-screen="computer">
	<PageHeader title={desk.hostname ?? "This computer"} description={spec}>
		{#snippet action()}<Button onclick={() => onopen()}>Open Yard</Button>{/snippet}
	</PageHeader>

	<div class="flex items-start gap-3 rounded-(--r-3) bg-ok-bg px-4 py-3 text-ok-text" role="status" data-connected>
		<Icon name="circle-check" size={20} class="mt-0.5 flex-none" />
		<div class="flex min-w-0 flex-col">
			<strong class="text-(length:--text-md)/(--lh)">Connected to {serverName(desk.server)} as {firstName}</strong>
			<span class="text-(length:--text-sm)/(--lh)">{lead}</span>
		</div>
	</div>

	<!-- What needs the person, most pressing first; nothing when all is well. -->
	{#if serviceFailed || tested || desk.connecting || desk.problem || engineProblem || pending || desk.updates.available || desk.updates.notice}
		<div class="flex flex-col gap-3">
			{#if serviceFailed}
				<Banner tone="amber"><span data-service-failed>{serviceFailed.label.includes("tarting") ? "Yard did not start on this computer" : "Yard did not stop on this computer"}{serviceReason ? `: ${serviceReason.replace(/[.\s]+$/, "")}.` : "."} The Logs page shows what it said.</span></Banner>
			{/if}
			{#if desk.problem}<ProblemBanner problem={desk.problem} busy={busy} {onfix} />{/if}
			{#if engineProblem}<ModeCard mode={desk.mode} platform={desk.platform} task={desk.task} engineProblem {onmode} />{/if}
			{#if desk.connecting}
				<Banner tone="info">
					<span data-connect-code>Confirm in your browser: check that it shows the code <strong class="font-mono">{desk.connecting.code}</strong>. Nothing is shared until you confirm there.</span>
					{#snippet action()}<Button size="sm" href={desk.connecting!.verifyUrl} external>Open the page again</Button>{/snippet}
				</Banner>
			{/if}
			{#if pending}
				<Banner tone="amber">
					{pending} request{pending === 1 ? "" : "s"} wait{pending === 1 ? "s" : ""} for you.
					{#snippet action()}<Button size="sm" variant="primary" onclick={oncontrol}>Review</Button>{/snippet}
				</Banner>
			{/if}
			{#if desk.updates.available}
				<Banner tone="info">
					Yard {desk.updates.available} is available. Automatic updates are off.
					{#snippet action()}<Button size="sm" variant="primary" onclick={onupdate}>Update now</Button>{/snippet}
				</Banner>
			{:else if desk.updates.notice}
				<Banner tone="info">Updated to {desk.updates.notice.to}.</Banner>
			{/if}
			{#if tested}
				<Banner tone={tested.ok ? "info" : "amber"}>
					<span class="flex flex-col gap-1" data-connection-test={tested.ok ? "ok" : "problem"}>
						{#each tested.lines as l, i (i)}<span>{l.ok ? "✓" : "✗"} {l.text}</span>{/each}
					</span>
				</Banner>
			{/if}
		</div>
	{/if}

	<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
		<section class="flex flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-4" data-terminal>
			<div class="flex items-center gap-2">
				<Icon name="square-terminal" size={16} class="text-(--text-2)" />
				<h2 class="m-0 flex-1 text-(length:--text-sm)/(--lh) font-semibold">Terminal</h2>
				<Status label="Ready" tone="ok" variant="plain" />
			</div>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">yard commands act as you.</p>
			<div class="flex items-center gap-2 rounded-(--r-2) border border-line bg-bg-subtle py-1.5 pr-1.5 pl-3">
				<code class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh)">{COMMAND}</code>
				<Button size="sm" variant="ghost" onclick={() => oncopy(COMMAND)} data-copy-command>
					<Icon name={copied ? "check" : "copy"} size={14} />{copied ? "Copied" : "Copy"}
				</Button>
			</div>
		</section>

		<section class="flex flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-4" data-runner={hasRunner ? "on" : "off"}>
			<div class="flex items-center gap-2">
				<Icon name="server" size={16} class="text-(--text-2)" />
				<h2 class="m-0 flex-1 text-(length:--text-sm)/(--lh) font-semibold">{hasRunner ? `Computer for ${runnerFor}` : "Computer"}</h2>
				{#if hasRunner}<Status label={runnerStatus.label} tone={runnerStatus.tone} variant="plain" />{:else}<Status label="Off" tone="neutral" variant="plain" />{/if}
			</div>
			{#if hasRunner}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{whoCanUse}</p>
				{#if desk.runnerVersion}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-runner-version>
						Version {desk.runnerVersion}{#if runnerBehind}<span class="text-danger-text"> · older than this app ({desk.version})</span>{/if}
					</p>
				{/if}
				<div class="flex flex-wrap items-center gap-2">
					<Button size="sm" onclick={onsettings}>Change</Button>
					{#if r}
						{#if r.control.paused}<Button size="sm" variant="ghost" onclick={onresume}><Icon name="play" size={14} />Resume</Button>{:else}<Button size="sm" variant="ghost" onclick={onpause}><Icon name="pause" size={14} />Pause</Button>{/if}
						<Button size="sm" variant="ghost" onclick={onstop} loading={serviceBusy} disabled={busy} data-runner-stop>Stop</Button>
					{:else}
						<Button size="sm" variant="primary" onclick={onstart} loading={serviceBusy} disabled={busy} data-runner-start>{desk.serviceInstalled === false ? "Install and start" : "Start"}</Button>
					{/if}
					<Button size="sm" variant="ghost" onclick={ontest} loading={testing} disabled={testing}>Test connection</Button>
				</div>
			{:else if desk.existing.length}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Yard already runs workspaces on this computer, set up from the terminal (in <span class="font-mono">{desk.existing[0]!.dataDir}</span>).</p>
				<div><Button size="sm" variant="primary" onclick={() => onadopt(desk.existing[0]!.dataDir)}>Manage it here</Button></div>
			{:else}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Workspaces don't run here. Turn it on to let agents work on this computer; you choose who may use it in the browser.</p>
				<div>
					<Button size="sm" variant="primary" onclick={onconnect} loading={!!connectTask?.running} disabled={busy} data-run-workspaces>Run workspaces on this computer</Button>
				</div>
				{#if connectTask && !connectTask.running && connectTask.ok === false}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text">{connectTask.error?.title ?? "Not connected."}</p>{/if}
			{/if}
		</section>
	</div>

	{#if hasRunner}
		<section class="flex flex-col gap-2" data-workspaces>
			<div class="flex items-center gap-3">
				<h2 class="m-0 flex-1 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Running now</h2>
				<Button variant="ghost" size="sm" onclick={onworkspaces}>All projects</Button>
			</div>
			{#if running.length}
				<div class="rounded-(--r-3) border border-line bg-(--panel)">
					{#each running.slice(0, 5) as w, i (w.id)}
						<div class="flex items-center gap-3 px-4 py-2.5 {i ? 'border-t border-line' : ''}">
							<span class="grid size-8 flex-none place-items-center rounded-(--r-2) border border-line bg-bg-subtle text-(--text-2)"><Icon name="play" size={14} /></span>
							<p class="m-0 min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh)"><strong>{wsName(w.id)}</strong> · {orgName(w.org)}</p>
							{#if r?.control.paused}<Status label="Paused" tone="warn" />{:else if w.busy.includes("turn")}<Status label="Agent working" tone="info" />{:else}<Status label={w.busy.join(", ")} tone="info" />{/if}
						</div>
					{/each}
				</div>
			{:else}
				<p class="m-0 rounded-(--r-3) border border-dashed border-line px-4 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">{r ? "Nothing runs right now." : "Start Yard on this computer to see what runs here."}</p>
			{/if}
		</section>
	{/if}

	{#if r && (caps || sessions.length || modLinks.length || homeOrg)}
		<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
			<section class="flex flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-4" data-capabilities>
				<div class="flex items-center gap-2">
					<Icon name="monitor" size={16} class="text-(--text-2)" />
					<h2 class="m-0 flex-1 text-(length:--text-sm)/(--lh) font-semibold">What this computer has</h2>
					{#if homeOrg}<Button size="sm" variant="ghost" onclick={() => onopen(`/${homeOrg}?runners`)} data-open-computers>Computers in Yard</Button>{/if}
				</div>
				{#if caps}
					<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-(length:--text-sm)/(--lh)">
						{#each capLines as l (l.label)}
							<dt class="text-(--text-2)">{l.label}</dt>
							<dd class="m-0 min-w-0 break-words">{l.value}</dd>
						{/each}
					</dl>
				{:else}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Shown once this computer has connected to Yard.</p>
				{/if}
				{#if modLinks.length}
					<div class="flex flex-wrap items-center gap-2 border-t border-line pt-2" data-mod-links>
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Mods for</span>
						{#each modLinks.slice(0, 4) as m (m.id)}
							<Button size="sm" variant="ghost" onclick={() => onopen(m.path)}>{m.name}</Button>
						{/each}
					</div>
				{/if}
			</section>

			<section class="flex flex-col gap-2 rounded-(--r-3) border border-line bg-(--panel) p-4" data-sessions>
				<div class="flex items-center gap-2">
					<Icon name="folder" size={16} class="text-(--text-2)" />
					<h2 class="m-0 flex-1 text-(length:--text-sm)/(--lh) font-semibold">Agent sessions here</h2>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{sessions.length}</span>
				</div>
				{#if sessions.length}
					<div class="flex flex-col">
						{#each sessions.slice(0, 5) as s, i (s.id)}
							<div class="flex items-center gap-3 py-1.5 {i ? 'border-t border-line' : ''}" data-session={s.id}>
								<div class="min-w-0 flex-1">
									<p class="m-0 truncate font-mono text-(length:--text-sm)/(--lh)">{s.id}</p>
									<p class="m-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{s.repos.length ? s.repos.join(", ") : "No repositories"} · {timeAgo(s.usedAt, { units: "spaced" })}</p>
								</div>
								{#if s.running}<Status label="Working" tone="ok" variant="plain" />{:else}<Status label="Idle" tone="neutral" variant="plain" />{/if}
							</div>
						{/each}
					</div>
				{:else}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No project's agent has worked on this computer yet.</p>
				{/if}
			</section>
		</div>
	{/if}

	<ServerRow server={desk.server} runnerSetUp={desk.setUp} busy={switching} onuse={onserver} note={desk.updates.auto ? "Updates install by themselves" : "Updates wait for Update now"} />
</section>
