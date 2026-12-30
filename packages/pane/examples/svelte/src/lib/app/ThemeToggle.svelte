<script lang="ts">
  import { Button } from '../components';
  import { setDark, theme } from '../theme.svelte';
</script>

<Button
  variant="ghost"
  iconOnly
  icon="contrast"
  label={theme.dark ? 'Switch to light' : 'Switch to dark'}
  pressed={theme.dark}
  onpress={() => setDark(!theme.dark)}
/>
