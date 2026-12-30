<script lang="ts">
	let { children } = $props();
</script>

<!-- Public status pages: no app chrome, the page's own title on top, readable at any width. -->
<div class="p-site status-site">
	<main class="status-col">
		{@render children()}
		<footer class="status-foot">Status page powered by <a href="/">Yard</a></footer>
	</main>
</div>

<style>
	.status-site {
		background: var(--panel);
	}
	.status-col {
		box-sizing: content-box;
		max-width: 760px;
		margin: 0 auto;
		padding: 40px 16px 64px;
		font-size: var(--text-md);
		line-height: var(--lh);
	}
	.status-foot {
		margin-top: 48px;
		font-size: var(--text-sm);
		color: var(--text-3);
	}
	.status-foot a {
		color: inherit;
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	/* What the status pages share: the page title, its lead, a section heading. */
	.status-col :global(.status-h1) {
		margin: 0;
		font-size: var(--text-2xl);
		font-weight: 600;
		line-height: var(--lh-tight);
		text-wrap: balance;
	}
	.status-col :global(.status-lead) {
		margin: 0;
		color: var(--text-2);
	}
	.status-col :global(.status-h2) {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 600;
		line-height: var(--lh-tight);
	}
	.status-col :global(.status-small) {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--text-3);
	}
	.status-col :global(.status-panel) {
		border-radius: var(--r-3);
		background: var(--raised);
		box-shadow: var(--shadow-1), 0 0 0 1px var(--line);
	}
	@media (min-width: 640px) {
		.status-col :global(.status-h1) {
			font-size: var(--text-3xl);
		}
	}
</style>
