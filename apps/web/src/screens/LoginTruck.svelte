<script lang="ts">
  // V3-29: the sign-in page's scene: one truck, its side open so the goods show, driving an export route: loading point,
  // border, warehouse. The scenery moves, the truck stays; the truck card's progress line (Login.svelte) runs on the same
  // clock (--trip). Drawn here, no image to load. Still when the device asks for less motion.
  let { logo = null }: { logo?: string | null } = $props();
  // pallets of cases seen through the open side: rows from the floor up, a little uneven, as a real load is
  const PALLETS = [4, 4, 3, 4].map((rows, i) => ({ x: 222 + i * 43, rows, tone: ['a', 'b', 'c', 'a'][i] }));
  const ROW = 19, COL = 13;
</script>

{#snippet sign(x: number, y: number, text: string, w: number)}<g transform="translate({x} {y})"><rect class="sign" x={-w / 2} y="-15" width={w} height="24" rx="6" /><text class="st" y="2">{text}</text></g>{/snippet}
<svg class="scene" viewBox="0 0 640 310" preserveAspectRatio="xMidYMax slice" role="img" aria-label="A truck carrying cases of goods from the loading point, across the border, to the warehouse">
  <defs>
    <linearGradient id="lt-beam" x1="0" x2="1"><stop offset="0" stop-color="white" stop-opacity=".5" /><stop offset="1" stop-color="white" stop-opacity="0" /></linearGradient>
    <clipPath id="lt-open"><rect x="216" y="122" width="178" height="94" /></clipPath>

    <!-- loading point: plant with silos, a stack of cases on the dock -->
    <g id="lt-load">
      <rect class="bld" x="-88" y="112" width="112" height="140" /><path class="roof" d="M-88 112 l28 -22 v22 l28 -22 v22 l28 -22 v22 l28 -22 v22z" />
      <rect class="bld2" x="30" y="60" width="26" height="192" rx="13" /><rect class="bld2" x="60" y="60" width="26" height="192" rx="13" />
      <g class="win"><rect x="-76" y="128" width="20" height="12" /><rect x="-48" y="128" width="20" height="12" /><rect x="-20" y="128" width="20" height="12" /></g>
    </g>
    <!-- border: gantry over the road, booth, barrier up -->
    <g id="lt-border">
      <rect class="post" x="-74" y="58" width="8" height="194" /><rect class="post" x="66" y="58" width="8" height="194" />
      <rect class="gantry" x="-92" y="50" width="184" height="15" rx="4" />
      <rect class="bld2" x="246" y="176" width="38" height="76" rx="3" /><rect class="glass" x="252" y="186" width="26" height="22" rx="2" />
      <g transform="translate(242 222) rotate(-78)"><rect class="arm" x="0" y="-4" width="126" height="8" rx="4" /><g class="stripe"><rect x="18" y="-4" width="16" height="8" /><rect x="52" y="-4" width="16" height="8" /><rect x="86" y="-4" width="16" height="8" /></g></g>
    </g>
    <!-- warehouse: wide shed with dock doors -->
    <g id="lt-ware">
      <path class="roof" d="M-124 108 L0 70 L124 108z" /><rect class="bld" x="-118" y="108" width="236" height="144" />
      <g class="door"><rect x="-100" y="150" width="54" height="102" rx="2" /><rect x="-27" y="150" width="54" height="102" rx="2" /><rect x="46" y="150" width="54" height="102" rx="2" /></g>
    </g>
  </defs>

  <path class="hill far" d="M0 190 C 60 150 110 140 160 160 S 260 90 330 120 S 430 180 490 150 S 590 110 640 140 V262 H0z" />
  <path class="hill" d="M0 222 C 90 180 170 200 250 190 S 420 160 500 196 S 600 190 640 182 V262 H0z" />

  <g class="pass">
    <use href="#lt-load" x="290" /><use href="#lt-border" x="770" /><use href="#lt-ware" x="1250" /><use href="#lt-load" x="1690" />
    {@render sign(262, 72, 'Loading point', 118)}{@render sign(770, 36, 'Border', 68)}{@render sign(1250, 56, 'Warehouse', 92)}{@render sign(1662, 72, 'Loading point', 118)}
  </g>

  <rect class="road" x="0" y="250" width="640" height="60" /><rect class="kerb" x="0" y="250" width="640" height="3" />
  <g class="dashes">{#each Array(13) as _, i}<rect x={i * 64} y="281" width="34" height="4" rx="2" />{/each}</g>

  <g class="truck">
    <ellipse class="shade" cx="290" cy="254" rx="236" ry="7" />
    <path class="beam" d="M508 206 L640 188 V250 L508 222z" fill="url(#lt-beam)" />
    <!-- trailer: closed curtain with the mark at the back, open side at the front -->
    <rect class="chassis" x="62" y="218" width="344" height="10" rx="3" />
    <rect class="inside" x="212" y="116" width="188" height="104" />
    <g clip-path="url(#lt-open)">
      {#each PALLETS as p, i (i)}
        <rect class="pallet" x={p.x} y="209" width="40" height="5" />
        {#each Array(p.rows) as _, r}{#each Array(3) as _, c}
          <g class="case {p.tone}" transform="translate({p.x + c * COL + .5} {190 - r * ROW})"><rect class="box" width="12" height="18" rx="1.5" /><rect class="cap" x="2" y="2.5" width="2" height="4" /><rect class="cap" x="5" y="2.5" width="2" height="4" /><rect class="cap" x="8" y="2.5" width="2" height="4" /><rect class="band" y="10" width="12" height="3" /></g>
        {/each}{/each}
      {/each}
    </g>
    <rect class="curtain" x="62" y="114" width="152" height="106" rx="3" />
    <g class="folds">{#each [78, 198, 206] as x}<rect {x} y="120" width="1.5" height="94" />{/each}</g>
    {#if logo}<image href={logo} x="90" y="138" width="98" height="54" preserveAspectRatio="xMidYMid meet" />{/if}
    <g class="rolled"><rect x="212" y="116" width="8" height="104" rx="4" /></g>
    <rect class="frame" x="62" y="108" width="342" height="10" rx="4" /><rect class="frame" x="394" y="112" width="10" height="110" rx="3" /><rect class="stripe2" x="62" y="214" width="342" height="5" />
    <rect class="tail" x="58" y="196" width="5" height="14" rx="2" />
    <g class="guard"><rect x="222" y="226" width="92" height="3" /><rect x="222" y="234" width="92" height="3" /><rect x="236" y="226" width="3" height="14" /><rect x="296" y="226" width="3" height="14" /></g>
    <!-- tractor -->
    <rect class="chassis" x="330" y="222" width="170" height="9" rx="3" /><rect class="tank" x="420" y="216" width="38" height="17" rx="6" />
    <path class="cab" d="M412 222 V146 Q412 120 436 118 L466 118 Q480 119 486 132 L506 178 Q511 186 511 196 V222z" />
    <path class="cabtop" d="M414 136 Q416 106 440 104 L470 118 Q480 120 486 132 L420 140z" />
    <path class="glass" d="M462 138 H479 Q483 138 485 143 L497 172 Q498 176 494 176 H462 Q459 176 459 173 V141 Q459 138 462 138z" />
    <path class="line" d="M452 134 V214 M452 184 H504" /><rect class="line2" x="458" y="190" width="10" height="3" rx="1.5" />
    <rect class="mirror" x="499" y="150" width="6" height="18" rx="2" /><rect class="lamp" x="502" y="200" width="9" height="11" rx="3" /><rect class="bumper" x="468" y="218" width="46" height="11" rx="4" />
    <rect class="pipe" x="405" y="98" width="6" height="88" rx="3" />
    {#each [108, 150, 192, 352, 394, 480] as x (x)}
      <g transform="translate({x} 233)"><circle class="tyre" r="19" /><g class="rim"><circle class="hub" r="10.5" /><path class="spoke" d="M-9 0 H9 M0 -9 V9 M-6.4 -6.4 L6.4 6.4 M-6.4 6.4 L6.4 -6.4" /><circle class="nut" r="3" /></g></g>
    {/each}
  </g>
</svg>

<style>
  .scene { position: absolute; left: 0; right: 0; bottom: 0; width: 100%; height: 100%; z-index: 0; overflow: hidden; }
  .hill { fill: rgb(255 255 255 / .07); } .hill.far { fill: rgb(255 255 255 / .05); }
  .bld { fill: color-mix(in srgb, var(--panel) 62%, white); } .bld2 { fill: color-mix(in srgb, var(--panel) 50%, white); } .roof { fill: color-mix(in srgb, var(--panel) 42%, white); }
  .win rect { fill: color-mix(in srgb, var(--accent) 60%, white); } .door rect { fill: color-mix(in srgb, var(--panel) 84%, white); }
  .post { fill: color-mix(in srgb, var(--panel) 45%, white); } .gantry { fill: color-mix(in srgb, var(--panel) 30%, white); }
  .arm { fill: white; } .stripe rect { fill: var(--accent); }
  .sign { fill: white; } .st { fill: var(--panel); font: 700 13px var(--ff-body); text-anchor: middle; }
  .road { fill: color-mix(in srgb, var(--panel) 70%, black); } .kerb { fill: rgb(255 255 255 / .22); } .dashes rect { fill: rgb(255 255 255 / .6); }
  .shade { fill: rgb(0 0 0 / .38); }
  .chassis { fill: color-mix(in srgb, var(--panel) 40%, black); } .tank, .pipe { fill: color-mix(in srgb, var(--panel) 18%, white); }
  .inside { fill: color-mix(in srgb, var(--panel) 78%, black); } .pallet { fill: color-mix(in srgb, var(--accent) 45%, black); }
  .case .box { fill: var(--accent); } .case.b .box { fill: color-mix(in srgb, var(--accent) 45%, white); } .case.c .box { fill: white; }
  .case .cap { fill: color-mix(in srgb, var(--panel) 70%, transparent); } .case .band { fill: white; } .case.b .band, .case.c .band { fill: var(--accent); }
  .curtain { fill: white; } .folds rect { fill: rgb(0 0 0 / .09); } .rolled rect { fill: color-mix(in srgb, white 86%, var(--panel)); }
  .frame { fill: color-mix(in srgb, white 80%, var(--panel)); } .stripe2 { fill: var(--accent); } .tail { fill: var(--danger); }
  .guard rect { fill: color-mix(in srgb, white 55%, var(--panel)); }
  .cab { fill: var(--accent); } .cabtop { fill: color-mix(in srgb, var(--accent) 82%, black); } .glass { fill: color-mix(in srgb, var(--panel) 35%, white); }
  .line { fill: none; stroke: rgb(0 0 0 / .2); stroke-width: 1.5; } .line2 { fill: rgb(0 0 0 / .3); } .mirror, .bumper { fill: color-mix(in srgb, var(--panel) 70%, black); } .lamp { fill: white; }
  .tyre { fill: color-mix(in srgb, var(--panel) 22%, black); } .hub { fill: color-mix(in srgb, white 82%, var(--panel)); } .spoke { stroke: color-mix(in srgb, var(--panel) 55%, white); stroke-width: 1.6; } .nut { fill: var(--panel); }
  /* one clock for the whole trip; without motion the truck stands at the border */
  .pass { transform: translateX(-480px); }
  .rim { transform-box: fill-box; transform-origin: center; }
  @media (prefers-reduced-motion: no-preference) {
    .pass { animation: pass var(--trip, 28s) linear infinite; }
    .dashes { animation: dash .64s linear infinite; }
    .rim { animation: roll .95s linear infinite; }
    .truck { animation: ride 1.3s ease-in-out infinite; }
  }
  @keyframes pass { from { transform: translateX(0); } to { transform: translateX(-1400px); } }
  @keyframes dash { to { transform: translateX(-64px); } }
  @keyframes roll { to { transform: rotate(360deg); } }
  @keyframes ride { 50% { transform: translateY(-1.2px); } }
</style>
