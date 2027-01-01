<script lang="ts">
	/*
	 * Keys: each key the mod needs, whose it is (Org / Me / Each member), whether runs by you have one, and the setup
	 * step that asks for it; its value is never shown, only that it is sealed. Whose a key is is written in mod.json
	 * (`needs`), so the choice is shown, not changed, here. OAuth accounts follow. After a change asked each member for
	 * more, Needs more access leads with Re-authorise mine, and what it asks again says so.
	 */
	import type { ModReauthDto, ModSecretStatus, ModSetupDto } from "@yard/shared/contract";
	import { Button, EmptyState, Icon, Segmented, Status } from "@yard/shared/ui";
	import ReauthBanner from "../ReauthBanner.svelte";
	import Pane from "./Pane.svelte";
	import "./mod-page.css";

	interface Props {
		setup: ModSetupDto | null;
		/** A person's own mod: its keys are only theirs. */
		mine: boolean;
		onstep: (step: number | null) => void;
		/** What a change asks members to give again; null or empty when nothing waits. */
		reauth?: ModReauthDto | null;
		reauthBusy?: boolean;
		onreauth?: () => void;
	}
	let { setup, mine, onstep, reauth = null, reauthBusy = false, onreauth = () => {} }: Props = $props();
	const again = (name: string) => !!reauth?.mine.includes(name);
	const ITEMS = [
		{ value: "org", label: "Org" },
		{ value: "me", label: "Me" },
		{ value: "member", label: "Each member" },
	];
	const whose = (s: ModSecretStatus) => (s.scope === "org" ? "org" : mine ? "me" : "member");
</script>

<div class="mod-cols">
	<div class="mod-col">
		<ReauthBanner {reauth} busy={reauthBusy} {onreauth} />
		{#if setup && !setup.secrets.length && !setup.oauth.length}<EmptyState title="No keys" size="sm">This mod needs no keys or accounts.</EmptyState>{/if}
		{#each setup?.secrets ?? [] as s (s.name)}
			<Pane title={s.name} data-mod-key={s.name}>
				{#snippet badge()}<Status tone={s.ready && !again(s.name) ? "ok" : "warn"} label={again(s.name) ? "Asked again" : s.ready ? "Set" : "Not set"} />{/snippet}
				<div class="mod-line sealed" data-mod-key-value>
					<Icon name="lock" size="sm" class="p-i" />
					<span class="p-mono">{s.ready ? "••••••••" : "not set"}</span>
					<span class="dim">{s.ready ? "sealed · never shown" : "nothing sealed yet"}</span>
				</div>
				<div class="mod-line">
					<span class="dim">Whose</span>
					<Segmented items={ITEMS} value={whose(s)} onchange={() => {}} role="radio" size="sm" disabled label={`Whose ${s.name} is`} />
				</div>
				<p class="mod-p dim">
					{#if s.scope === "org"}One for the org, set by an admin.{s.forOrg ? " It is set." : ""}
					{:else if s.scope === "member-optional"}Each member may add their own; runs without one use the org's.{s.forMe ? " Yours is set." : s.forOrg ? " The org's is set." : ""}
					{:else}Each member adds their own, so the service shows who did what.{s.forMe ? " Yours is set." : ""}{/if}
				</p>
				<Button size="sm" variant="secondary" class="mod-fit" onclick={() => onstep(s.setupStep)}>{s.ready ? "Replace it" : "Set it"}</Button>
			</Pane>
		{/each}
		{#each setup?.oauth ?? [] as o (o.provider)}
			<Pane title={o.label} note="account">
				{#snippet badge()}<Status tone={o.connected && !again(o.provider) ? "ok" : "warn"} label={again(o.provider) ? "Asked again" : o.connected ? "Connected" : "Not connected"} />{/snippet}
				<p class="mod-p dim">{o.scope === "org" ? "One account for the org, connected by an admin." : "Each member connects their own."}</p>
				<Button size="sm" variant="secondary" class="mod-fit" onclick={() => onstep(null)}>Open setup</Button>
			</Pane>
		{/each}
	</div>
	<div class="mod-col">
		<Status variant="banner" tone="info" label="Whose a key is comes from mod.json.">The mod's <code>needs</code> says whether a key is the org's or each member's. To change it, edit the mod: the change is a draft to review.</Status>
		<Pane title="Never shown">
			<p class="mod-p">Values are sealed when you save them. Agents and run logs never see them; they show as [hidden].</p>
		</Pane>
	</div>
</div>

<style>
	.sealed {
		padding: var(--s1) var(--s2);
		border-radius: var(--r-2);
		background: var(--panel);
	}
</style>
