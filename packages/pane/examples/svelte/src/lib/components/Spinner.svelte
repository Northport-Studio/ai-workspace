<script lang="ts">
  import type { Size } from '../types';

  interface Props {
    size?: Size;
    label?: string;
  }

  let { size = 'md', label = 'Loading' }: Props = $props();
</script>

<span class={['p-spinner', size !== 'md' && size]} role="status" aria-label={label}></span>
