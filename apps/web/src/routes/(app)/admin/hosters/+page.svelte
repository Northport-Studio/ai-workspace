<script lang="ts">
	import { onMount } from "svelte";
	import { runnerName } from "@yard/shared";
	import { Banner, Button, ConfirmDialog, DialogBody, DialogFooter, DialogHeader, EmptyState, HosterRow, Modal, SettingsHeading, Skeleton, TextField } from "@yard/shared/ui";
	import { admin, type AdminHoster } from "#lib/admin/admin.svelte.ts";
	import { copyText } from "#lib/state/nav.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadHosters());

	let registering = $state(false);
	let name = $state("");
	let domain = $state("");
	let shown = $state<{ name: string; command: string } | null>(null);
	let settings = $state<AdminHoster | null>(null);
	let removing = $state<AdminHoster | null>(null);

	async function register() {
		const created = await admin.registerHoster(runnerName(name), domain.trim().toLowerCase());
		if (created) shown = { name: created.hoster.name, command: created.command };
	}

	async function rotate(h: AdminHoster) {
		const rotated = await admin.rotateHoster(h.id);
		if (!rotated) return toasts.show(admin.error ?? "Could not rotate the token", "error");
		settings = null;
		shown = { name: rotated.hoster.name, command: rotated.command };
		registering = true;
	}

	async function reset(h: AdminHoster) {
		if (await admin.resetHoster(h.id)) (settings = null), toasts.show(`${h.name} will be pinned to the next machine`);
		else toasts.show(admin.error ?? "Could not reset the device", "error");
	}
</script>

<SettingsHeading first title="Hosters" description="Official hosters this instance offers to every organization, and each organization's own.">
	{#snippet aside()}<Button variant="secondary" size="sm" onclick={() => ((registering = true), (shown = null), (name = ""), (domain = ""))}>Register official hoster</Button>{/snippet}
</SettingsHeading>
{#if !admin.hosters}
	<Skeleton width={240} />
{:else if admin.hosters.length === 0}
	<EmptyState title="No hosters yet">Register an official hoster, or let organizations register their own.</EmptyState>
{:else}
	<div class="flex flex-col gap-[10px]" data-admin-hosters>
		{#each admin.hosters as h (h.id)}
			<HosterRow name={h.name} domain={h.domain} detail="{h.org ? h.org.name : 'official'}{h.version ? ` · v${h.version}` : ''}{h.hostname ? ` · ${h.hostname}` : ''}" online={h.online} lastSeen={h.lastSeenAt ? relativeTime(h.lastSeenAt) : undefined} device={h.device}>
				{#snippet trailing()}{#if h.kind === "official"}<Button variant="ghost" size="sm" onclick={() => (settings = h)}>Settings</Button>{/if}{/snippet}
			</HosterRow>
		{/each}
	</div>
{/if}

{#if registering}
	<Modal label="Register official hoster" width={600} onclose={() => (registering = false)}>
		{#if !shown}
			<DialogHeader title="Register official hoster" description="Offered to every organization on this instance. Point yard.<domain> at the machine and *.<domain> at yard.<domain> first. Use a domain that is not a parent of this app's own." />
			<DialogBody>
				<div class="flex flex-col gap-[12px]">
					<TextField label="Name" mono placeholder="official-01" value={name} autofocus oninput={(v) => (name = v)} />
					<TextField label="Domain" mono placeholder="preview.example.net" value={domain} oninput={(v) => (domain = v)} onenter={register} />
					{#if admin.error}<Banner tone="red">{admin.error}</Banner>{/if}
				</div>
			</DialogBody>
			<DialogFooter>
				<Button variant="ghost" size="sm" onclick={() => (registering = false)}>Cancel</Button>
				<Button variant="primary" size="sm" loading={admin.busy === "register-hoster"} disabled={!runnerName(name) || domain.trim().length < 3} onclick={register}>Register</Button>
			</DialogFooter>
		{:else}
			<DialogHeader title="Start {shown.name}" description="Run this on the machine. The token is shown only now." />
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
	<Modal label="Official hoster settings" width={520} onclose={() => (settings = null)}>
		<DialogHeader title={h.name} description={h.domain ? `Serves *.${h.domain} for every organization.` : "Has not connected yet."} />
		<DialogBody>
			<div class="flex flex-col gap-[10px] text-small text-fg-muted">
				<div class="flex items-center justify-between gap-[10px]">
					<span>{h.device === "pinned" ? `Pinned to ${h.hostname ?? "its machine"}. Reset it when you move the hoster to another machine.` : "Not pinned: the next machine that connects is."}</span>
					{#if h.device === "pinned"}<Button variant="secondary" size="sm" loading={admin.busy === `reset-hoster:${h.id}`} onclick={() => reset(h)}>Reset device</Button>{/if}
				</div>
				<div class="flex items-center justify-between gap-[10px]">
					<span>A new token; the old one stops working at once.</span>
					<Button variant="secondary" size="sm" loading={admin.busy === `rotate-hoster:${h.id}`} onclick={() => rotate(h)}>Rotate token</Button>
				</div>
				<div class="flex items-center justify-between gap-[10px]">
					<span>Removes it, frees its domain and disconnects the machine.</span>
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
		title={`Remove official hoster "${removing.name}"?`}
		body="It is disconnected and its token stops working. Every organization stops seeing it. Nothing on the machine is deleted."
		confirmLabel="Remove hoster"
		busy={admin.busy === `remove-hoster:${removing.id}`}
		onconfirm={async () => {
			if (!removing) return;
			if (await admin.removeHoster(removing.id)) (removing = null), toasts.show("Hoster removed");
			else toasts.show(admin.error ?? "Could not remove the hoster", "error");
		}}
		oncancel={() => (removing = null)}
	/>
{/if}
