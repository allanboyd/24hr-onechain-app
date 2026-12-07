<script lang="ts">
  // V3-40/41: "Loading, order by order": in line to load (amber), loading now (blue), loaded (green), from the PO pipeline.
  import Lanes from './Lanes.svelte';
  import { pipelineCases } from '@btw/api/metrics';
  type PoItem = { id: string; ref: string; href: string; cases: number; loaded?: number | null; pair: string; date: string };
  let { stages }: { stages: { label: string; items?: PoItem[] }[] } = $props();
  const LANES = [
    { key: 'line', label: 'In line to load', tone: 'warning', stages: ['Created', 'Sent to supplier'] },
    { key: 'now', label: 'Loading now', tone: 'info', stages: ['Loading'] },
    { key: 'done', label: 'Loaded', tone: 'success', stages: ['On the road'] },
  ] as const;
  const itemsOf = (names: readonly string[]) => stages.filter((x) => names.includes(x.label)).flatMap((x) => x.items ?? []).sort((a, b) => (a.date < b.date ? 1 : -1));
  // V3-46 (PL-2): loaded lanes show what the trucks took (a revision at loading), not the ordered amount
  const lanes = $derived(LANES.map((l) => ({ key: l.key, label: l.label, tone: l.tone, more: '#/pos', items: itemsOf(l.stages).map((x) => ({ id: x.id, title: x.ref, sub: `${x.pair.split('–').at(-1)?.trim()} · ${pipelineCases(l.key, x)}`, href: x.href })) })));
</script>

<Lanes title="Loading, order by order" link={{ label: 'Open shipments', href: '#/shipments' }} {lanes} />
