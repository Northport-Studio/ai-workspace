<script lang="ts">
  import { yardMark } from '../icons';

  interface Props {
    size?: number;
  }

  let { size = 28 }: Props = $props();

  const px = $derived(Math.max(16, Math.min(64, size)));
</script>

<img src={yardMark} alt="Yard" width={px} height={px} style:display="block" />
