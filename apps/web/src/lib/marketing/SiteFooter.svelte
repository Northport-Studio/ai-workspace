<script lang="ts">
	import { FOOTER_LINKS } from "./content.ts";
</script>

<footer class="flex flex-wrap items-center gap-x-[16px] gap-y-[8px] border-t border-line pb-[40px] pt-[28px] text-small text-fg-muted">
	<span>© 2026 Yard</span>
	<div class="flex-1"></div>
	<nav aria-label="Footer" class="flex flex-wrap gap-x-[16px] gap-y-[8px]">
		{#each FOOTER_LINKS as link (link.href)}
			<a href={link.href} class="text-fg-muted hover:text-fg">{link.label}</a>
		{/each}
	</nav>
</footer>
