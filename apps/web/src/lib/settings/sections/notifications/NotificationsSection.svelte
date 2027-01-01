<script lang="ts">
	/* You → Notifications (O11). Stateless: the system is `./notifications.svelte.ts`. */
	import { onMount } from "svelte";
	import { Alert, Button, Checkbox, Select, Skeleton } from "@yard/shared/ui";
	import { DIGESTS, type NotificationsSystem } from "./notifications.svelte.ts";

	interface Props {
		system: NotificationsSystem;
	}

	let { system }: Props = $props();

	onMount(system.mount);
</script>

<div class="p-settings" data-you-section="notifications">
	<section class="p-setgroup" aria-labelledby="notif-events">
		<div class="p-setgroup-head"><h2 id="notif-events">What you hear about</h2><span class="p-c3">The Inbox is in Yard; email goes to your address</span></div>
		<div class="p-setgroup-body">
			{#if system.error}
				<div class="p-setting wide"><Alert tone="danger" title="Notifications did not load">{system.error}</Alert></div>
			{:else if !system.loaded}
				<div class="p-setting wide" aria-busy="true"><Skeleton width={240} /></div>
			{:else}
				<div class="p-setting notif-head" aria-hidden="true">
					<div class="p-setting-text"><span class="p-c3">Event</span></div>
					<div class="p-setting-ctl notif-cols"><span class="p-c3">Inbox</span><span class="p-c3">Email</span></div>
				</div>
				{#each system.events as row (row.event)}
					<div class="p-setting" data-notif-event={row.event}>
						<div class="p-setting-text"><span class="p-setting-label">{row.label}</span></div>
						<div class="p-setting-ctl notif-cols">
							{#each ["inbox", "email"] as const as channel (channel)}
								<span class="notif-cell">
									{#if row[channel] === null}
										<span class="p-c3" title="Not offered for this event">—</span>
									{:else}
										<Checkbox label={`${row.label}: ${channel === "inbox" ? "Inbox" : "email"}`} checked={row[channel] === true} disabled={system.busy === `${row.event}:${channel}`} onchange={(on) => system.set(row.event, channel, on)} />
									{/if}
								</span>
							{/each}
						</div>
					</div>
				{/each}
			{/if}
		</div>
	</section>

	<section class="p-setgroup" aria-labelledby="notif-email">
		<div class="p-setgroup-head"><h2 id="notif-email">Email</h2></div>
		<div class="p-setgroup-body">
			<div class="p-setting">
				<div class="p-setting-text"><span class="p-setting-label">Digest</span><div class="p-setting-desc">One email that rounds up what you missed</div></div>
				<div class="p-setting-ctl"><Select size="sm" label="Digest" hideLabel value={system.digest} options={DIGESTS} disabled={!system.loaded || system.busy === "digest"} onchange={system.setDigest} /></div>
			</div>
			<div class="p-setting">
				<div class="p-setting-text"><span class="p-setting-label">Unsubscribe from all email</span><div class="p-setting-desc">Security notices still arrive; the Inbox keeps everything</div></div>
				<div class="p-setting-ctl"><Button size="sm" variant="danger-ghost" loading={system.busy === "all"} disabled={!system.loaded || (!system.anyEmail && system.digest === "off")} onclick={system.unsubscribeAll}>Unsubscribe</Button></div>
			</div>
		</div>
	</section>
</div>

<style>
	.notif-cols {
		display: grid;
		grid-template-columns: 64px 64px;
		justify-items: center;
		align-items: center;
	}
	.notif-cell {
		display: inline-flex;
		justify-content: center;
	}
</style>
