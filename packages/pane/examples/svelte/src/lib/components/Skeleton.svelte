<script lang="ts">
  interface Props {
    width?: string;
    height?: string;
    shape?: 'text' | 'title' | 'circle';
  }

  let { width = '100%', height, shape }: Props = $props();
</script>

<span class={['p-skel', shape]} style:width style:height aria-hidden="true"></span>
