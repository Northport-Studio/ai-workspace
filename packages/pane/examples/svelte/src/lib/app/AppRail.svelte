<script lang="ts">
  import { Avatar, Count, Icon, Tooltip, YardMark } from '../components';
  import { me } from '../data';
  import { route, type Page } from './route.svelte';

  const links: { page: Page; label: string; icon: string; count?: number }[] = [
    { page: 'gallery', label: 'Gallery', icon: 'palette' },
    { page: 'inbox', label: 'Inbox', icon: 'inbox', count: 4 },
    { page: 'board', label: 'Board', icon: 'square-kanban' },
  ];
</script>

{#snippet link(page: Page, label: string, icon: string, count?: number)}
  <Tooltip {label}>
    <a class="p-rail-btn" href="#{page}" aria-label={label} aria-current={route.page === page ? 'page' : undefined}
      ><Icon name={icon} />{#if count}<Count value={count} />{/if}</a
    >
  </Tooltip>
{/snippet}

<nav class="p-rail" aria-label="Apps">
  <a class="p-appmark" href="#gallery" aria-label="Yard"><YardMark size={28} /></a>
  {#each links as l (l.page)}{@render link(l.page, l.label, l.icon, l.count)}{/each}
  <div class="p-rail-foot">
    {@render link('settings', 'Settings', 'settings')}
    <Avatar initials={me.initials} hue={me.hue} title={me.name} />
  </div>
</nav>
