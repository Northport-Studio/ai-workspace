<script lang="ts">
	/**
	 * Settings: what one sets up once, laid out as the app's settings are (a heading and its line on the left, the
	 * control on the right): how workspaces run, whether they are kept out of your files, who this computer runs for,
	 * the server, About (the version, where updates come from, Check for updates), and help.
	 */
	import { Button, PageHeader, SettingsSection, Status, Toggle } from "@yard/shared/ui";
	import { type Connection, type DesktopState, type RunMode, type ServerKind, type UpdateCheck, updateFeed } from "@yard/shared/desktop";
	import ModeCard from "./ModeCard.svelte";
	import ServerRow from "./ServerRow.svelte";

	interface Props {
		desk: DesktopState;
		copied: boolean;
		switching: boolean;
		onmode: (mode: RunMode) => void;
		onisolation: (on: boolean) => void;
		onmore: () => void;
		onaddorgs: () => void;
		onremoveorg: (local: string) => void;
		onserver: (kind: ServerKind, apiUrl?: string) => void;
		onauto: (on: boolean) => void;
		onupdate: () => void;
		oncopy: () => void;
		oncheck: () => void;
		/** "Open Yard in a window": the web app opens in a window of this app instead of the browser. */
		webWindow?: boolean;
		onwebwindow?: (on: boolean) => void;
		/** The app's last look for a newer build of itself; null before the first. */
		lastCheck?: UpdateCheck | null;
		checkingUpdates?: boolean;
		/** "Check for updates"; absent outside the app's shell, where there is no updater. */
		oncheckupdates?: () => void;
	}
	let { desk, copied, switching, onmode, onisolation, onmore, onaddorgs, onremoveorg, onserver, onauto, onupdate, oncopy, oncheck, webWindow = false, onwebwindow, lastCheck = null, checkingUpdates = false, oncheckupdates }: Props = $props();

	const feed = $derived(updateFeed(desk.server, desk.updates.auto));
	const feedHost = $derived(feed ? new URL(feed).host : null);
	const checkLine = $derived.by(() => {
		if (checkingUpdates) return "Checking…";
		if (!lastCheck) return "Not checked yet since the app started.";
		const when = new Date(lastCheck.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
		if (lastCheck.result === "available") return `Checked ${when}: Yard ${lastCheck.version} is available.`;
		if (lastCheck.result === "up_to_date") return `Checked ${when}: this is the newest version.`;
		return `Checked ${when}: it did not work (${lastCheck.error ?? "no answer"}).`;
	});

	const busy = $derived(!!desk.task?.running);
	const iso = $derived(desk.isolation);
	const isoBusy = $derived(desk.task?.kind === "isolation" && desk.task.running);
	const isoFailed = $derived(desk.task?.kind === "isolation" && desk.task.ok === false ? (([...desk.task.events].reverse().find((e) => e.type === "detail") as { text: string } | undefined)?.text ?? "it did not work") : null);
	const who = (c: Connection) => (c.scope === "personal" ? "Just you" : (c.orgName ?? c.name));
	const whoNote = (c: Connection) => (c.scope === "personal" ? "Your workspaces, in every organization you are in" : `Everyone in ${c.orgName ?? "the organization"} can put workspaces here`);
	let confirming = $state(false);
</script>

<section class="flex flex-col gap-6" data-screen="settings">
	<PageHeader title="Settings" description="How this computer runs workspaces, and for whom." />

	<div class="flex flex-col gap-5 rounded-xl border border-line bg-(--panel) p-5">
		<SettingsSection layout="field" title="How workspaces run" description="In a container each, or as programs on this computer, with its GPU and your screen.">
			<ModeCard mode={desk.mode} platform={desk.platform} task={desk.task} engineProblem={false} {onmode} plain />
		</SettingsSection>

		{#if iso}
			<SettingsSection layout="field" title="Your files" description="Without containers, each workspace can run as a hidden account of its own, which Windows keeps out of your files and other workspaces'." data-isolation={iso.on ? "on" : "off"}>
				<div class="flex flex-wrap items-center gap-3">
					{#if isoBusy}
						<Status label={desk.task!.label} tone="info" spin />
					{:else if iso.on}
						<Status label="Kept out of your files" tone="ok" />
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{iso.inUse} of {iso.accounts} workspace accounts in use</span>
					{:else}
						<Status label="Workspaces can reach all your files" tone="warn" />
					{/if}
				</div>
				{#if !iso.on && !isoBusy}
					{#if confirming}
						<p class="m-0 text-(length:--text-sm)/(--lh)">Yard makes a few hidden Windows accounts, one per workspace. They never appear on the sign-in screen and their passwords stay with Yard. Windows asks for administrator rights once, then Yard restarts. Programs still open on your screen, with your GPU. You then choose on the Workspaces page which folders each workspace may use.</p>
						<div class="flex gap-2">
							<Button size="sm" variant="primary" onclick={() => ((confirming = false), onisolation(true))}>Continue</Button>
							<Button size="sm" variant="ghost" onclick={() => (confirming = false)}>Cancel</Button>
						</div>
					{:else}
						<div><Button size="sm" variant="primary" onclick={() => (confirming = true)}>Keep workspaces out of my files</Button></div>
					{/if}
				{:else if iso.on && !isoBusy}
					<div class="flex flex-wrap gap-2">
						{#if iso.inUse >= iso.accounts}<Button size="sm" onclick={onmore}>Make more accounts</Button>{/if}
						<Button size="sm" variant="ghost" onclick={() => onisolation(false)}>Let workspaces run as me again</Button>
					</div>
				{/if}
				{#if isoFailed}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" data-isolation-failed>Not changed: {isoFailed}</p>{/if}
			</SettingsSection>
		{/if}

		<SettingsSection layout="field" title="Who this computer runs for" description="Each connected through your browser: no tokens.">
			{#each desk.connections as c, i (i)}
				<div class="flex flex-wrap items-center gap-3" data-connection={c.local}>
					<div class="min-w-0 flex-1">
						<p class="m-0 font-semibold">{who(c)}</p>
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{whoNote(c)} · shown in Yard as {c.name}</p>
					</div>
					{#if c.local !== "default"}<Button variant="ghost" size="sm" disabled={busy} onclick={() => onremoveorg(c.local)}>Remove</Button>{/if}
				</div>
			{:else}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Connected before this list existed: it serves the organizations it was set up for.</p>
			{/each}
			<div><Button size="sm" onclick={onaddorgs} disabled={busy} loading={desk.task?.kind === "orgs" && desk.task.running}>Add an organization</Button></div>
		</SettingsSection>

		<SettingsSection layout="field" title="Server" description="Which Yard this computer works with.">
			<ServerRow server={desk.server} runnerSetUp={desk.setUp} busy={switching} onuse={onserver} />
		</SettingsSection>

		<SettingsSection layout="field" title="Opening Yard" description="Open Yard, the menu bar and the tray open the web app in your browser. Or in a window of this app, with its own menu bar." data-web-window={webWindow ? "on" : "off"}>
			<div class="flex items-center gap-3">
				<span class="flex-1 text-(length:--text-sm)/(--lh)">{webWindow ? "Yard opens in a window of this app." : "Yard opens in your browser."}</span>
				<Toggle checked={webWindow} label="Open Yard in a window" disabled={!onwebwindow} onchange={(on: boolean) => onwebwindow?.(on)} />
			</div>
		</SettingsSection>

		<SettingsSection layout="field" title="About" description={`Yard ${desk.version}. ${feedHost ? `Updates come from ${feedHost}.` : "Online update checks are off. Use an HTTPS server, or enable online updates for This computer."} Only versions signed by Yard are installed, never while an agent works.`} data-updates="">
			<div class="flex flex-wrap items-center gap-3" data-update-check={lastCheck?.result ?? "none"}>
				<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) {lastCheck?.result === 'failed' ? 'text-danger-text' : ''}">{checkLine}</span>
				<Button size="sm" onclick={oncheckupdates} disabled={!oncheckupdates || checkingUpdates} loading={checkingUpdates}>Check for updates</Button>
			</div>
			<div class="flex items-center gap-3" data-auto-update>
				<span class="flex-1 text-(length:--text-sm)/(--lh)">{desk.server?.kind === "local" ? "Allow online update checks and automatic signed updates from useyard.app." : desk.updates.auto ? "New versions install by themselves." : "New versions wait for Update now."}</span>
				<Toggle checked={desk.updates.auto} label="Automatic updates" onchange={onauto} />
			</div>
			{#if !desk.updates.auto}
				<div class="flex flex-wrap items-center gap-3" data-update-now>
					<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh)">{desk.updates.available ? `Yard ${desk.updates.available} is available.` : feed ? "No newer version found yet; Yard checks every 6 hours." : "No online checks while updates are disabled."}</span>
					<Button size="sm" variant={desk.updates.available ? "primary" : "ghost"} onclick={onupdate}>Update now</Button>
				</div>
			{/if}
			{#each [...desk.updates.entries].reverse().slice(0, 5) as u, i (i)}
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{new Date(u.at).toLocaleDateString()} · {u.from} → {u.to}: {u.outcome === "installed" ? "installed" : u.outcome === "rolled_back" ? `put back to ${u.from} (${u.reason ?? "did not start"})` : u.outcome}</p>
			{/each}
		</SettingsSection>

		<SettingsSection layout="field" title="Help" description="Every problem has an error code and a guide. The details for support leave out keys and tokens.">
			<div class="flex flex-wrap gap-2">
				<Button size="sm" onclick={oncopy}>{copied ? "Copied" : "Copy details for support"}</Button>
				<Button size="sm" variant="ghost" onclick={oncheck}>Check this computer again</Button>
				<Button size="sm" variant="ghost" href="https://useyard.app/docs/install/desktop" external>Guide</Button>
			</div>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Data in <span class="font-mono">{desk.dataDir}</span></p>
		</SettingsSection>
	</div>
</section>
