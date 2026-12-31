<script lang="ts">
	/*
	 * The Playtest flow (plan O, O53; it replaces Shed): a link testers open. When the project's app is live it is that
	 * link, to copy; when it is not, start it on the org's box (it stays up while this computer sleeps), or build a
	 * playtest (a hosted app deploy) from the project's files. Stateless: the page runs and copies.
	 */
	import type { ProjectHomeApp } from "@yard/shared/contract";
	import { Alert, Badge, Button, DialogFooter, DialogHeader, Icon, Modal } from "@yard/shared/ui";
	import { appState, type RunMenuItem } from "./project-home.ts";

	interface Props {
		name: string;
		app: ProjectHomeApp | null;
		/** `#m-run`'s "Run on box" row: its label and why it cannot run now. */
		box: RunMenuItem | undefined;
		busy: boolean;
		error: string | null;
		/** The link was copied a moment ago. */
		copied: boolean;
		deployHref: string;
		onrunbox: () => void;
		oncopy: (url: string) => void;
		onclose: () => void;
	}

	let { name, app, box, busy, error, copied, deployHref, onrunbox, oncopy, onclose }: Props = $props();

	const live = $derived(app?.status === "live" && !!app.url);
	const state = $derived(app ? appState(app) : null);
</script>

<Modal label={`Playtest ${name}`} width={520} sheet {onclose} data-playtest-sheet="">
	<DialogHeader title={`Playtest ${name}`} description="Testers open a link: no Yard account, nothing to install." />
	<div class="body">
		{#if app}
			<div class="p-card app">
				<span class="p-kind k-app"><Icon name="app-window" class="p-i" /></span>
				<div class="what">
					<span class="p-row-title">{app.title}</span>
					<span class="p-c3 p-mono p-ell">{app.url ?? `${app.subdomain} · no address yet`}</span>
				</div>
				{#if state}<Badge tone={state.tone}>{state.label}</Badge>{/if}
			</div>
			{#if live && app.url}
				<p class="p-c2 p-sm">Send this link to testers. It runs on {app.runsOn?.name ?? "the host"}{app.runsOn?.online === false ? ", which is offline" : ""}.</p>
			{:else}
				<p class="p-c2 p-sm">The app is not running. Start it on {box?.label.replace(/^Run on /, "") ?? "the org's box"} so the link works while this computer sleeps.</p>
				{#if box?.disabled && box.reason}<p class="p-c3 p-sm" data-playtest-why>{box.reason}</p>{/if}
			{/if}
		{:else}
			<Alert tone="info" title="Nothing to playtest yet">Build a playtest: Yard deploys the project's app and gives it a link.</Alert>
		{/if}
		{#if error}<Alert tone="danger" title="It did not start">{error}</Alert>{/if}
	</div>
	<DialogFooter justify="between">
		<Button variant="ghost" icon="gamepad-2" href={deployHref}>Build for playtest</Button>
		{#if live && app?.url}
			<span class="flex gap-(--s2)">
				<Button variant="secondary" icon="external-link" href={app.url} external data-playtest-open>Open app</Button>
				<Button variant="primary" icon={copied ? "check" : "copy"} onclick={() => app?.url && oncopy(app.url)} data-playtest-copy>{copied ? "Copied" : "Copy link"}</Button>
			</span>
		{:else if app}
			<Button variant="primary" icon="server" disabled={!!box?.disabled} loading={busy} onclick={onrunbox} data-playtest-box>{box?.label ?? "Run on box"}</Button>
		{:else}
			<Button variant="primary" onclick={onclose}>Done</Button>
		{/if}
	</DialogFooter>
</Modal>

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding: 0 var(--s5) var(--s4);
	}
	.what {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.app {
		display: flex;
		align-items: center;
		gap: var(--s3);
		padding: var(--s3);
	}
</style>
