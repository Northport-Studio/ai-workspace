<script lang="ts">
	import type { Snippet } from "svelte";
	import { YARD_MARK } from "#lib/site/mark.ts";

	interface Props {
		/** Where the mark goes. */
		homeHref?: string;
		/** A line under the card, above the footer links ("Signed in as …"). */
		note?: Snippet;
		children: Snippet;
	}

	let { homeHref = "/", note, children }: Props = $props();
</script>

<!-- The auth pages (O46), CLI login and open-app (O48): Pane's `.p-site` page with one narrow column, the Yard mark,
     a card with the form, and the footer links. On a phone the column is the full width and controls are 48px. -->
<div class="p-site auth-frame" data-auth-frame>
	<div class="auth-col">
		<a class="p-site-brand" href={homeHref} aria-label="Yard home"><span class="p-appmark"><img src={YARD_MARK} alt="" width="24" height="24" /></span>Yard</a>
		<div class="p-card auth-card">
			<div class="p-card-body auth-body">{@render children()}</div>
		</div>
		{#if note}<div class="auth-note p-c3">{@render note()}</div>{/if}
		<nav aria-label="Legal" class="auth-links">
			<a href="/privacy">Privacy</a>
			<a href="/terms">Terms</a>
			<a href="/docs">Docs</a>
		</nav>
	</div>
</div>

<style>
	.auth-frame {
		display: flex;
		min-height: 100dvh;
		justify-content: center;
		background: var(--panel);
	}
	.auth-col {
		display: flex;
		width: 100%;
		max-width: 432px;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--s5, 24px);
		padding: 40px 16px;
	}
	.auth-card {
		width: 100%;
	}
	.auth-body {
		display: flex;
		flex-direction: column;
		gap: var(--s4, 16px);
		padding: 28px;
		font-size: var(--text-md);
		line-height: var(--lh);
	}
	/* What the pages share inside the card: the heading, its lead, an error line, the small links. */
	.auth-body :global(h1) {
		margin: 0;
		font-size: var(--text-xl);
		font-weight: 600;
		line-height: var(--lh-tight);
		text-wrap: balance;
	}
	.auth-body :global(.auth-lead) {
		margin: 0;
		color: var(--text-2);
	}
	.auth-body :global(.auth-lead b),
	.auth-body :global(.auth-lead strong) {
		color: var(--text);
		font-weight: 500;
	}
	.auth-body :global(.auth-error) {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--danger-text);
	}
	.auth-body :global(.auth-small) {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.auth-body :global(.auth-or) {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: var(--text-sm);
		color: var(--text-3);
	}
	.auth-body :global(.auth-or)::before,
	.auth-body :global(.auth-or)::after {
		content: "";
		height: 1px;
		flex: 1;
		background: var(--line);
	}
	.auth-body :global(.auth-linkbtn) {
		min-height: 24px;
		border: none;
		background: transparent;
		padding: 0;
		font: inherit;
		font-size: var(--text-sm);
		color: var(--accent-text);
		cursor: pointer;
	}
	.auth-body :global(.auth-linkbtn:hover) {
		text-decoration: underline;
	}
	.auth-body :global(.auth-linkbtn:disabled) {
		opacity: 0.6;
		cursor: default;
	}
	.auth-note {
		font-size: var(--text-sm);
		text-align: center;
	}
	.auth-links {
		display: flex;
		gap: 20px;
		font-size: var(--text-sm);
	}
	.auth-links a {
		color: var(--text-3);
	}
	.auth-links a:hover {
		color: var(--text);
	}
	@media (max-width: 639.98px) {
		.auth-frame {
			background: var(--bg);
		}
		.auth-col {
			justify-content: flex-start;
			padding-top: 24px;
		}
		.auth-card {
			box-shadow: none;
			background: transparent;
		}
		.auth-body {
			padding: 4px 0;
		}
		/* Phone: 48px controls. */
		.auth-body :global(:is(.p-btn, .p-input, input:not([type="checkbox"]))) {
			min-height: 48px;
		}
	}
</style>
