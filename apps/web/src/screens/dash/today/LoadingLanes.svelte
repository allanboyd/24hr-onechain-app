<script lang="ts">
  // V3-40/41: "Loading, order by order": in line to load (amber), loading now (blue), loaded (green), from the PO pipeline.
  import Lanes from './Lanes.svelte';
  type PoItem = { id: string; ref: string; href: string; cases: number; pair: string; date: string };
  let { stages }: { stages: { label: string; items?: PoItem[] }[] } = $props();
  const LANES = [
    { key: 'line', label: 'In line to load', tone: 'warning', stages: ['Created', 'Sent to supplier'] },
    { key: 'now', label: 'Loading now', tone: 'info', stages: ['Loading'] },
    { key: 'done', label: 'Loaded', tone: 'success', stages: ['On the road'] },
  ] as const;
  const itemsOf = (names: readonly string[]) => stages.filter((x) => names.includes(x.label)).flatMap((x) => x.items ?? []).sort((a, b) => (a.date < b.date ? 1 : -1));
  const count = (n: number) => Math.round(n).toLocaleString('en-US');
  const lanes = $derived(LANES.map((l) => ({ key: l.key, label: l.label, tone: l.tone, more: '#/pos', items: itemsOf(l.stages).map((x) => ({ id: x.id, title: x.ref, sub: `${x.pair.split('–').at(-1)?.trim()} · ${count(x.cases)} cases`, href: x.href })) })));
</script>

<Lanes title="Loading, order by order" link={{ label: 'Open shipments', href: '#/shipments' }} {lanes} />
