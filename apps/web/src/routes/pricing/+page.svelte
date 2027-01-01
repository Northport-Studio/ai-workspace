<script lang="ts">
	/* The pricing page (O42), prerendered, from lib/marketing/pricing.ts: Monthly / Yearly, the three plans, the backup
	   add-on, the compare table (Export CSV writes the same rows), the agent card, the sizes of a server of your own and
	   the questions. No checkout: the buttons go to sign-up or to contact. */
	import { onMount } from "svelte";
	import { RECOMMENDED, SIZES, SIZING_DOCS, SIZING_NOTE } from "@yard/shared";
	import { Icon, Segmented, SizingTable } from "@yard/shared/ui";
	import { askHref } from "#lib/docs/search.svelte.ts";
	import { SITE } from "#lib/marketing/content.ts";
	import { BACKUP, BILLING_ON, cellText, COMPARE, compareCsv, FAQ, FOOTNOTE, formatPrice, type Period, PERIODS, planCta, PLANS, priceNote, YEARLY_NOTE } from "#lib/marketing/pricing.ts";
	import Seo from "#lib/marketing/Seo.svelte";
	import { PAGES } from "#lib/marketing/seo.ts";
	import { SiteSession } from "#lib/site/site-session.svelte.ts";
	import SitePage from "#lib/site/SitePage.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";

	const site = new SiteSession();
	onMount(() => site.start());

	let period = $state<Period>("yearly"); // ui-state: the prices shown, monthly or yearly
	let question = $state(""); // ui-state: the question typed in "Still deciding?" before Ask

	// Ask goes the way the docs' Ask does: to the app with the question, through sign-in when signed out.
	function askPlan(event?: SubmitEvent) {
		event?.preventDefault();
		const text = question.trim();
		if (!text) return;
		window.location.assign(askHref(`About Yard's plans (${SITE.url}/pricing): ${text}`, site.signedIn));
	}
	function askKey(event: KeyboardEvent) {
		if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			askPlan();
		}
	}

	const sizes = SIZES.map((s) => ({ id: s.id, label: s.id === "minimum" ? "Minimum, 1 agent at a time" : `${s.label}, ${s.agentsAtOnce} agents`, cpus: s.cpus, memoryGb: s.memoryGb, diskGb: s.diskGb, strong: s.id === RECOMMENDED.id }));

	const schema = [
		{
			"@context": "https://schema.org",
			"@type": "SoftwareApplication",
			name: SITE.name,
			description: PAGES.pricing.description,
			applicationCategory: "DeveloperApplication",
			offers: PLANS.map((plan) => ({ "@type": "Offer", name: plan.name, price: String(plan.price.yearly), priceCurrency: "EUR" })),
		},
		{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })) },
	];

	function exportCsv() {
		const url = URL.createObjectURL(new Blob([compareCsv()], { type: "text/csv" }));
		const a = document.createElement("a");
		a.href = url;
		a.download = "yard-plans.csv";
		a.click();
		URL.revokeObjectURL(url);
	}
</script>

<Seo title={PAGES.pricing.title} description={PAGES.pricing.description} path={PAGES.pricing.path} {schema} />

<SitePage current="/pricing" heroDownload signedIn={site.signedIn} status={site.status.line} theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} page="pricing">
	<section class="p-site-hero" aria-labelledby="pricing" style:padding-bottom="40px">
		<div class="p-site-wrap">
			{#if !BILLING_ON}<span class="p-site-pill"><span class="p-badge accent">Beta</span>Every plan is free while Yard is in beta</span>{/if}
			<h1 class="p-site-display" id="pricing">Free on your own machine. <span class="soft">Pay when you share it.</span></h1>
			<p class="p-site-lede">Every app is free for solo work. Studio and Agency add a shared org, remote boxes and client projects.</p>
			<div class="p-site-actions">
				<Segmented items={PERIODS.map((p) => ({ value: p.value, label: p.value === "yearly" ? `${p.label} · ${YEARLY_NOTE}` : p.label }))} value={period} onchange={(value) => (period = value as Period)} label="Billing period" role="radio" />
			</div>
		</div>
	</section>

	<section class="p-site-section tight" aria-label="Plans">
		<div class="p-site-wrap">
			<div class="p-site-plans" data-plans>
				{#each PLANS as plan (plan.id)}
					{@const cta = planCta(plan)}
					<div class={["p-site-plan", plan.featured && "featured"]} id={plan.id} data-plan={plan.id}>
						<div class="p-site-plan-name">{plan.name}{#if plan.badge}<span class="p-badge accent">{plan.badge}</span>{/if}</div>
						<p class="p-site-plan-for">{plan.for}</p>
						<div class="p-site-price"><b>{formatPrice(plan.price[period])}</b><span>{priceNote(plan, period)}</span></div>
						<a class={["p-btn lg", plan.featured && "primary"]} style:justify-content="center" href={cta.href}>{cta.label}</a>
						{#if plan.trial && BILLING_ON}<span class="p-site-plan-for" style:margin="0">{plan.trial}, no card needed</span>{/if}
						<ul class="p-site-plan-list">
							{#if plan.head}<li class="head">{plan.head}</li>{/if}
							{#each plan.features as feature (feature)}<li><Icon name="check" class="p-i" />{feature}</li>{/each}
						</ul>
					</div>
				{/each}
			</div>
			<div class="site-addon" data-addon>
				<div>
					<b>{BACKUP.name}</b>
					<p>{BACKUP.body}</p>
					<p>{BACKUP.note}</p>
				</div>
				<span class="site-addon-price"><b>{BACKUP.price}</b> {BACKUP.unit}</span>
				<a class="p-btn" href={site.signedIn ? "/app" : "/signup"}><Icon name="plus" class="p-i" />Add to plan</a>
			</div>
			<p class="site-footnote">{FOOTNOTE}</p>
		</div>
	</section>

	<section class="p-site-section lined" aria-labelledby="compare">
		<div class="p-site-wrap">
			<div class="site-plans-head">
				<h2 class="p-site-h1" id="compare">Compare plans</h2>
				<button type="button" class="p-btn" onclick={exportCsv} data-export-csv><Icon name="download" class="p-i" />Export CSV</button>
			</div>
			<div class="site-compare-wrap" role="region" aria-label="Plans compared" tabindex="0">
				<table class="p-table p-site-compare" data-compare>
					<thead>
						<tr><th scope="col" style:width="40%">Feature</th>{#each PLANS as plan (plan.id)}<th scope="col" class={plan.featured ? "featured" : undefined}>{plan.name}</th>{/each}</tr>
					</thead>
					<tbody>
						{#each COMPARE as group (group.name)}
							<tr class="grp"><td colspan={PLANS.length + 1}>{group.name}</td></tr>
							{#each group.rows as row (row.feature)}
								<tr>
									<td>{row.feature}</td>
									{#each row.cells as cell, i (i)}
										<td class={PLANS[i]?.featured ? "featured" : undefined}>
											{#if cell === true}<Icon name="check" class="p-i yes" label="Yes" />{:else if cell === false}<Icon name="minus" class="p-i no" label="No" />{:else}{cellText(cell)}{/if}
										</td>
									{/each}
								</tr>
							{/each}
						{/each}
					</tbody>
				</table>
			</div>
		</div>
	</section>

	<section class="p-site-section tight" aria-labelledby="ask">
		<div class="p-site-wrap">
			<div class="site-ask">
				<div>
					<h2 class="p-site-h3" id="ask"><Icon name="bot" class="p-i" /> Still deciding?</h2>
					<p>Ask the agent which plan fits your team, or <a href="/docs">read how runs, boxes and seats are counted</a>.</p>
				</div>
				<form class="p-composer ask-composer" onsubmit={askPlan} data-pricing-ask>
					<textarea rows="2" placeholder="Ask about plans: a team of 5 with two clients…" aria-label="Ask about plans" value={question} oninput={(e) => (question = e.currentTarget.value)} onkeydown={askKey}></textarea>
					<div class="p-composer-bar">
						<span class="p-c3 ask-note">{site.signedIn ? "Opens in your workspace" : "Sign in to ask"}</span>
						<button type="submit" class="p-btn sm primary" disabled={!question.trim()}>Ask</button>
					</div>
				</form>
			</div>
		</div>
	</section>

	<section class="p-site-section lined" aria-labelledby="server">
		<div class="p-site-wrap">
			<div class="p-site-sechead">
				<div><span class="p-site-index">Your own machine</span><h2 class="p-site-h1" id="server">What a computer needs</h2></div>
				<p class="p-site-body">Every agent working at the same time needs about 1 CPU and 2 GB of memory, on top of what Yard itself uses. A laptop, a home server or any Linux server with Docker works.</p>
			</div>
			<SizingTable rows={sizes} />
			<p class="site-footnote">{SIZING_NOTE} <a href={SIZING_DOCS}>Sizes and example servers</a></p>
		</div>
	</section>

	<section class="p-site-section lined" aria-labelledby="questions">
		<div class="p-site-wrap">
			<h2 class="p-site-h1" id="questions" style:margin-bottom="24px">Questions</h2>
			<div class="p-site-faq">
				{#each FAQ as item, i (item.q)}
					<details open={i === 0}>
						<summary>{item.q}<Icon name="plus" class="p-i" /></summary>
						<div class="ans"><p>{item.a}</p></div>
					</details>
				{/each}
			</div>
		</div>
	</section>
</SitePage>
