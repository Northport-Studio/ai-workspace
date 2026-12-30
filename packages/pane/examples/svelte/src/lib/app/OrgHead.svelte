<script lang="ts">
  import { Avatar, Button, Icon } from '../components';
  import { org } from '../data';

  interface Props {
    action?: { icon: string; label: string; onpress?: () => void };
  }

  let { action }: Props = $props();
</script>

<div class="p-side-head">
  <button type="button" class="p-ws"
    ><span class="p-orgmark" style:display="contents"><Avatar initials={org.initials} hue={org.hue} size="sm" /></span>{org.name}<Icon
      name="chevrons-up-down"
    /></button
  >
  {#if action}<Button variant="ghost" size="sm" iconOnly icon={action.icon} label={action.label} onpress={action.onpress} />{/if}
</div>
