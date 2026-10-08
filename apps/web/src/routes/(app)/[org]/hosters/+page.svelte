<script lang="ts">
	import { Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, HosterRow, Modal, PageHeader, Spinner, TextField } from "@yard/shared/ui";
	import { runnerName } from "@yard/shared";
	import { type CreatedHoster, type Hoster, HostersState } from "#lib/state/hosters.svelte.ts";
	import { copyText } from "#lib/state/nav.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const org = getOrgState();
	const hosters = new HostersState(() => org.org?.id);
	$effect(() => {
		if (!org.org?.id) return;
		void hosters.load();
		const timer = setInterval(() => void hosters.load(), 10_000);
		return () => clearInterval(timer);
	});

	let registering = $state(false);
	let name = $state("");
	let shown = $state<CreatedHoster | null>(null);
	let removing = $state<Hoster | null>(null);
	let settings = $state<Hoster | null>(null);

	async function register() {
		const created = await hosters.register(runnerName(name));
		if (created) shown = created;
	}

	const detail = (h: Hoster) => [h.kind === "official" ? "official" : null, h.tls ? `tls ${h.tls}` : null, h.version ? `v${h.version}` : null, h.hostname].filter(Boolean).join(" · ") || "registered";
</script>

<svelte:head><title>Hosters · {org.org?.name ?? "Yard"}</title></svelte:head>

<div class="contents" data-page="hosters">
	<PageHeader
		title="Hosters"
		description="Hosters serve builds and preview environments under a domain of their own, separate from the runners that hold workspace files. This first version proves the domain, TLS and routing; previews of projects come next. Official hosters are offered by this instance to every organization."
	>
		{#snippet action()}
			{#if org.isAdmin}<Button variant="secondary" class="font-semibold" onclick={() => ((registering = true), (name = ""), (shown = null))}>+ Register hoster</Button>{/if}
		{/snippet}
	</PageHeader>
	{#if hosters.error}<Banner tone="red">{hosters.error}</Banner>{/if}
	{#if !hosters.loaded}
		<div class="flex justify-center py-[40px]"><Spinner size={16} /></div>
	{:else if hosters.hosters.length === 0}
		<EmptyState title="No hosters yet">A hoster is a machine with a public address and a wildcard domain: yard.example.com and *.example.com both pointing at it.</EmptyState>
	{:else}
		<div class="flex flex-col gap-[10px]" data-hoster-list>
			{#each hosters.hosters as h (h.id)}
				<HosterRow name={h.name} domain={h.domain} detail={detail(h)} online={h.online} lastSeen={h.lastSeenAt ? relativeTime(h.lastSeenAt) : undefined} device={h.device}>
					{#snippet trailing()}{#if org.isAdmin && h.kind === "org"}<Button variant="ghost" size="sm" onclick={() => (settings = h)}>Settings</Button>{/if}{/snippet}
				</HosterRow>
			{/each}
		</div>
	{/if}
</div>

{#if registering}
	<Modal label="Register hoster" width={600} onclose={() => (registering = false)}>
		{#if !shown}
			<DialogHeader title="Register hoster" description="Point yard.<domain> at the machine and *.<domain> at yard.<domain> first. Use a domain that is not a parent of this app's own, so apps can never read its cookies." />
			<DialogBody>
				<TextField label="Name" mono placeholder="preview-01" value={name} autofocus oninput={(v) => (name = v)} onenter={register} />
				{#if hosters.error}<p class="m-0 mt-[8px] text-small text-danger-text">{hosters.error}</p>{/if}
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={() => (registering = false)}>Cancel</Button>
				<Button variant="primary" size="sm" loading={hosters.busy === "register"} disabled={!runnerName(name)} onclick={register}>Create hoster</Button>
			</DialogFooter>
		{:else}
			<DialogHeader title="Start {shown.hoster.name}" description="Run this on the machine, with your domain. The token is shown only now." />
			<DialogBody>
				<code class="block select-all whitespace-pre-wrap break-all rounded-panel border border-line bg-bg p-[12px] font-mono text-small text-fg" data-hoster-command>{shown.command}</code>
				<p class="m-0 mt-[10px] text-small text-fg-muted">Add <span class="font-mono">--tls manual --cert … --key …</span> with a wildcard certificate, or keep <span class="font-mono">--tls off</span> behind your own https proxy. <span class="font-mono">yard hoster doctor</span> checks the DNS.</p>
			</DialogBody>
			<DialogFooter>
				<Button variant="secondary" size="sm" onclick={async () => shown && (await copyText(shown.command)) && toasts.show("Command copied")}>Copy command</Button>
				<Button variant="primary" size="sm" onclick={() => (registering = false)}>Done</Button>
			</DialogFooter>
		{/if}
	</Modal>
{/if}

{#if settings}
	{@const h = settings}
	<Modal label="Hoster settings" width={520} onclose={() => (settings = null)}>
		<DialogHeader title={h.name} description={h.domain ? `Serves *.${h.domain}.` : "Has not connected yet."} />
		<DialogBody>
			<div class="flex flex-col gap-[10px] text-small text-fg-muted">
				<div class="flex items-center justify-between gap-[10px]">
					<span>{h.device === "pinned" ? `Pinned to ${h.hostname ?? "its machine"}. Reset it when you move the hoster to another machine.` : "Not pinned: the next machine that connects is."}</span>
					{#if h.device === "pinned"}<Button variant="secondary" size="sm" loading={hosters.busy === `reset:${h.id}`} onclick={async () => (await hosters.resetDevice(h.id)) && ((settings = null), toasts.show(`${h.name} will be pinned to the next machine`))}>Reset device</Button>{/if}
				</div>
				<div class="flex items-center justify-between gap-[10px]">
					<span>A new token; the old one stops working at once.</span>
					<Button variant="secondary" size="sm" loading={hosters.busy === `rotate:${h.id}`} onclick={async () => { const r = await hosters.rotate(h.id); if (r) { settings = null; shown = r; registering = true; } }}>Rotate token</Button>
				</div>
				<div class="flex items-center justify-between gap-[10px]">
					<span>Removes it and disconnects the machine.</span>
					<Button variant="ghost" size="sm" class="text-danger-text" onclick={() => ((removing = h), (settings = null))}>Remove</Button>
				</div>
			</div>
		</DialogBody>
		<DialogFooter><Button variant="primary" size="sm" onclick={() => (settings = null)}>Done</Button></DialogFooter>
	</Modal>
{/if}

{#if removing}
	<ConfirmDialog
		tone="danger"
		title={`Remove hoster "${removing.name}"?`}
		body="It is disconnected and its token stops working. Nothing on the machine is deleted."
		confirmLabel="Remove hoster"
		busy={hosters.busy === `remove:${removing.id}`}
		onconfirm={async () => removing && (await hosters.remove(removing.id)) && ((removing = null), toasts.show("Hoster removed"))}
		oncancel={() => (removing = null)}
	/>
{/if}
