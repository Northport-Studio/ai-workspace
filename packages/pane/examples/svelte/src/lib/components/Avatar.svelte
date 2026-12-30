<script lang="ts">
  import type { Hue, Size } from '../types';

  interface Props {
    initials: string;
    hue: Hue;
    size?: Size | 'xl';
    title?: string;
  }

  let { initials, hue, size = 'md', title }: Props = $props();
</script>

<span class={['p-avatar', size !== 'md' && size, `p-hue${hue}`]} {title}>{initials}</span>
