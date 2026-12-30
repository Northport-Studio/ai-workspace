<script lang="ts">
  import Icon from './Icon.svelte';

  interface Props {
    icon: string;
    label: string;
    tone?: 'ok' | 'warn' | 'err';
    onpress?: () => void;
  }

  let { icon, label, tone, onpress }: Props = $props();
</script>

{#if onpress}
  <button type="button" class={['p-status-item', tone]} onclick={onpress}><Icon name={icon} />{label}</button>
{:else}
  <span class={['p-status-item', tone]}><Icon name={icon} />{label}</span>
{/if}
