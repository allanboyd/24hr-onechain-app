<script lang="ts">
  // V3-41: /pos/new and /pos/:id/edit open the purchase order form in its modal, over the list or the order.
  // ?part=details|lines opens one part of an update. Closing goes back to where the form was opened from.
  import type { User } from '@btw/api';
  import { router } from '@btw/ui';
  import PoFormModal from '../components/PoFormModal.svelte';
  import POs from './POs.svelte';
  import POView from './POView.svelte';
  let { params, user }: { params?: { id?: string }; user: User } = $props();
  const part = router.query.get('part');
  const mode = part === 'details' || part === 'lines' ? part : 'all';
  let open = $state(true);
</script>

{#if params?.id}<POView params={{ id: params.id }} {user} />{:else}<POs {user} />{/if}
<PoFormModal bind:open poId={params?.id} {mode} {user} onclosed={() => { if (location.hash.startsWith('#/pos/new') || location.hash.includes('/edit')) router.go(params?.id ? `/pos/${params.id}` : '/pos'); }} />
