<script lang="ts">
	import { FOOTER_LINKS } from "./content.ts";
</script>

<footer class="flex flex-wrap items-center gap-x-[16px] gap-y-[8px] border-t border-line-faint pb-[40px] pt-[28px] text-[12.5px] text-fg-5">
	<span>© 2026 Yard</span>
	<div class="flex-1"></div>
	<nav aria-label="Footer" class="flex flex-wrap gap-x-[16px] gap-y-[8px]">
		{#each FOOTER_LINKS as link (link.href)}
			<a href={link.href} class="text-fg-5 hover:text-fg-2">{link.label}</a>
		{/each}
	</nav>
</footer>
