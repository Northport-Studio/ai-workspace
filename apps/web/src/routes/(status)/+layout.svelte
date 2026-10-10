<script lang="ts">
	let { children } = $props();
</script>

<!-- Public status pages: no app chrome, the page's own title on top, readable at any width. -->
<div class="min-h-dvh bg-bg-subtle text-fg">
	<main class="mx-auto box-content max-w-[760px] px-4 pb-16 pt-10">
		{@render children()}
		<footer class="mt-12 text-small text-fg-muted">Status page powered by Yard</footer>
	</main>
</div>
