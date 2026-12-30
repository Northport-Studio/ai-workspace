<script lang="ts">
	/*
	 * "Make official": an instance admin submits this org or personal runner to become an official runner, with what
	 * its hosting becomes and which domains go back. Any instance admin, the submitter too, confirms in Admin → Runners.
	 */
	import { Banner, Button, Segmented, SettingRow, SettingsSection, TextArea, Toggle } from "@yard/shared/ui";
	import { HOSTING_CHOICES, type PromotionForm } from "../promotion.svelte.ts";

	interface Props {
		form: PromotionForm;
		runnerName: string;
		/** Who gets a released domain back: the org's name, or "you" for a personal runner. */
		owner: string;
		/** Its hosting is on: the hosting choice matters. */
		hostingOn: boolean;
		/** The runner's hosting domains, to keep for Yard or give back. */
		domains: string[];
		/** The open request, when there is one. */
		open: { requestedBy: string; since: string } | null;
		onsubmit: () => void;
		onwithdraw: () => void;
		/** Admin → Runners, where requests are confirmed. */
		adminHref: string;
	}

	let { form, runnerName, owner, hostingOn, domains, open, onsubmit, onwithdraw, adminHref }: Props = $props();
	const hint = $derived(HOSTING_CHOICES.find((c) => c.value === form.hosting)?.hint ?? "");
</script>

<SettingsSection title="Make official" description="Offer this computer to every organization on this instance, as an official computer. The machine keeps its token and its workspaces: nothing to set up again.">
	{#if open}
		<div class="flex flex-col gap-[10px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-promotion-open>
			<span class="text-(length:--text-md)/(--lh) font-medium">Waiting for confirmation in Admin → Computers</span>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{open.requestedBy} submitted it {open.since}. Any instance admin can confirm or decline it, you too.</span>
			<div class="flex flex-wrap gap-[8px]">
				<span data-promotion-admin-link><Button variant="secondary" size="sm" href={adminHref}>Open the request</Button></span>
				<Button variant="ghost" size="sm" loading={form.busy === "withdraw"} disabled={form.busy !== null} onclick={onwithdraw}>Withdraw</Button>
			</div>
		</div>
	{:else}
		<SettingRow label="Tier" description="A label for the computer: standard or pro. Both are offered to every organization.">
			<Segmented items={[{ value: "standard", label: "Standard" }, { value: "pro", label: "Pro" }]} value={form.tier} onchange={(v) => (form.tier = v as "standard" | "pro")} label="Tier" />
		</SettingRow>
		{#if hostingOn}
			<div class="flex flex-col gap-[8px]" data-promotion-hosting={form.hosting}>
				<span class="text-(length:--text-md)/(--lh) font-medium">Its hosting</span>
				<div class="max-w-full overflow-x-auto"><Segmented items={HOSTING_CHOICES.map((c) => ({ value: c.value, label: c.label }))} value={form.hosting} onchange={(v) => (form.hosting = v as typeof form.hosting)} label="What its hosting becomes" /></div>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{hint}</span>
			</div>
			{#if domains.length && form.hosting !== "off"}
				<div class="flex flex-col gap-[8px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-promotion-domains>
					<span class="text-(length:--text-md)/(--lh) font-medium">Domains</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">A kept domain serves every organization's apps on this computer. One given back is removed here, and {owner} can add it to another computer.</span>
					{#each domains as domain (domain)}
						<div class="flex flex-wrap items-center gap-[10px] border-t border-line pt-[8px]" data-promotion-domain={domain}>
							<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-fg">{domain}</span>
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{form.released.includes(domain) ? `Back to ${owner}` : "Keep for Yard"}</span>
							<Toggle checked={form.released.includes(domain)} label="Give {domain} back to {owner}" disabled={form.busy !== null} onchange={(v) => form.toggleDomain(domain, v)} />
						</div>
					{/each}
				</div>
			{/if}
		{/if}
		<TextArea label="Note for the confirming admin" placeholder="Why this computer, what it is good for" rows={2} value={form.note} oninput={(v) => (form.note = v)} />
		{#if form.error}<Banner tone="red">{form.error}</Banner>{/if}
		<div class="flex justify-end">
			<Button variant="primary" size="sm" loading={form.busy === "submit"} disabled={form.busy !== null} onclick={onsubmit}>Submit {runnerName} for confirmation</Button>
		</div>
	{/if}
</SettingsSection>
