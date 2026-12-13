// VKS On-Call: pure game rules. Shared by the browser UI and the headless checks.
// No DOM access here, so node can import it.

export const TYPE_LABEL = {
  mc: 'Multiple choice', ms: 'Multiple selection', order: 'Build list', match: 'Matching',
  dnd: 'Drag and drop', hot: 'Hot area', point: 'Point and click',
};
export const SECTION_NAME = {
  1: 'IT Architectures, Technologies, Standards',
  2: 'VCF Products and Solutions',
  3: 'Plan and Design',
  4: 'Deploy, Configure, and Operate',
  5: 'Troubleshoot and Optimize',
};
export const SHIFT_NAME = {
  1: 'Architecture Review Board',
  2: 'Supervisor Bring-up',
  3: 'Design Authority',
  4: 'Day-2 Operations',
  5: 'Sev-1 War Room',
};
export const BOSS_NAME = {
  1: 'The Monolith Migration',
  2: 'Supervisor Stuck in Configuring',
  3: 'The Undersized Load Balancer',
  4: 'The Failed Rolling Upgrade',
  5: 'Total Fleet Outage',
};
export const OBJ_TEXT = {
  '1.1': 'Differentiate between VMs and containers to select the appropriate compute model',
  '1.2': 'Use Kubernetes architecture, networking, storage, service mesh, and Helm',
  '1.3': 'Determine the reference architecture (NSX, VDS, Zones) for a VKS deployment',
  '2.1': 'Configure vSphere Supervisor capabilities, services, and architecture topologies',
  '2.2': 'Configure Supervisor cluster networking with VDS, NSX Segments, or VPCs and apply appropriate load balancing solutions',
  '2.3': 'Configure Supervisor storage policies and persistent volume integration across zones',
  '2.4': 'Configure VKS identity and access using external providers and Kubernetes admin credentials',
  '2.5': 'Manage Kubernetes releases and content libraries (subscribed, local, and air-gapped) for VKS clusters',
  '2.6': 'Configure CNIs, NSX networking objects, and TLS certificates and secure VKS clusters',
  '3.1': 'Evaluate the implication for Load Balancer size on Supervisor functionality',
  '3.2': 'Evaluate the implication for Namespace Network options',
  '3.3': 'Evaluate the architecture of vSphere namespaces with ingress and egress options',
  '3.4': 'Create the process of enabling a Supervisor cluster',
  '3.5': 'Create an implementation of service mesh',
  '4.1': 'Create Supervisor clusters with NSX VPC, NSX Segment, vDS, and Avi load balancer options',
  '4.2': 'Configure and manage vSphere Namespaces and Zones',
  '4.3': 'Create workloads as Supervisor Pods or via VM Service',
  '4.4': 'Install, uninstall, and manage Supervisor add-on services (e.g., Harbor, external-dns)',
  '4.5': 'Provision, delete, monitor and scale VKS clusters using kubectl and VCF CLI tools',
  '4.6': 'Update VKS clusters through rolling updates and configuration changes',
  '4.7': 'Create, configure, and upgrade autoscalers',
  '4.8': 'Manage package repositories, standard packages, registry secrets, and private registries',
  '4.9': 'Create and manage snapshots in VKS clusters',
  '4.10': 'Upgrade the Supervisor Service within a given situation',
  '4.11': 'Create storage strategies using dynamic and static persistent volumes with support for expansion',
  '4.12': 'Create workload deployment models, including pods, VMs, ingress controllers, and private registries',
  '4.13': 'Implement backup and restore strategies using Velero with external object storage',
  '4.14': 'Edit YAML code to modify VKS deployment',
  '5.1': 'Diagnose and resolve Supervisor and VKS cluster provisioning, connectivity, or namespace errors',
  '5.2': 'Troubleshoot VM class, cluster plans, content library, storage, and networking errors',
  '5.3': 'Troubleshoot container deployment, registry, and trusted CA errors',
  '5.4': 'Restart or recover failed VKS upgrades',
  '5.5': 'Optimize cluster performance using monitoring and scaling features',
};
export const objLabel = (o) => 'Objective ' + o + ' - ' + (OBJ_TEXT[o] || '');
export const objShort = (o, n) => { const s = objLabel(o); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

// Rules that decide outcomes (also documented in design/knowledge.json).
export const RULES = {
  maxHealth: 100,
  damage: { standard: { incident: 20, boss: 30 }, gentle: { incident: 10, boss: 15 } },
  points: { incident: 100, boss: 200 },
  maxMultiplier: 4,          // multiplier = min(4, 1 + floor(streak / 3))
  streakHealEvery: 5,        // every 5 correct in a row restores health
  streakHeal: 10,
  bossClearHeal: 25,         // defeating a boss (every boss incident right) restores health
  bossClearBonus: 500,
  hintsPerRun: 3,            // "Run diagnostics" tokens; a hinted correct answer scores half
  campaignPerShift: { 1: 5, 2: 11, 3: 9, 4: 26, 5: 9 }, // a campaign is shaped like the 60-item exam
  bossIncidents: 3,
};
export const BOSS_TYPES = ['order', 'match', 'dnd', 'ms', 'hot'];

export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- grading (exactly the bank's answer keys) ----------
// Response shapes: mc -> option index; ms -> option indices; order -> item indices in chosen order;
// match -> resp[i] = index of the pair whose right text was placed on left i; dnd -> resp[i] = category for item i;
// hot -> line indices; point -> label string.
const sameSet = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && new Set(a).size === a.length && b.every((x) => a.includes(x));
export function grade(q, resp) {
  if (resp === undefined || resp === null) return false;
  switch (q.type) {
    case 'mc': return resp === q.answer;
    case 'ms': return sameSet(resp, q.answer);
    case 'order': return Array.isArray(resp) && resp.length === q.items.length && resp.every((ix, k) => q.items[ix] === q.items[k]);
    case 'match': return Array.isArray(resp) && resp.length === q.pairs.length && resp.every((ix, i) => ix !== null && ix !== undefined && q.pairs[ix] && q.pairs[ix][1] === q.pairs[i][1]);
    case 'dnd': return Array.isArray(resp) && resp.length === q.items.length && resp.every((c, i) => c === q.items[i][1]);
    case 'hot': return sameSet(resp, q.answer);
    case 'point': return resp === q.answer;
    default: return false;
  }
}
export function answerKey(q) {
  switch (q.type) {
    case 'mc': return q.answer;
    case 'ms': return q.answer.slice();
    case 'order': return q.items.map((_, i) => i);
    case 'match': return q.pairs.map((_, i) => i);
    case 'dnd': return q.items.map((it) => it[1]);
    case 'hot': return q.answer.slice();
    case 'point': return q.answer;
  }
}
export function isComplete(q, resp) {
  if (resp === undefined || resp === null) return false;
  switch (q.type) {
    case 'mc': return typeof resp === 'number';
    case 'ms': case 'hot': return Array.isArray(resp) && resp.length > 0;
    case 'order': return Array.isArray(resp) && resp.length === q.items.length;
    case 'match': return Array.isArray(resp) && resp.length === q.pairs.length && resp.every((x) => x !== null && x !== undefined);
    case 'dnd': return Array.isArray(resp) && resp.length === q.items.length && resp.every((x) => !!x);
    case 'point': return typeof resp === 'string';
  }
  return false;
}
export function describe(q, resp) {
  if (resp === undefined || resp === null) return ['(no answer)'];
  const L = (i) => String.fromCharCode(65 + i);
  switch (q.type) {
    case 'mc': return [q.options[resp]];
    case 'ms': return resp.slice().sort((a, b) => a - b).map((i) => q.options[i]);
    case 'order': return resp.map((i, k) => (k + 1) + '. ' + q.items[i]);
    case 'match': return q.pairs.map((p, i) => p[0] + ' → ' + (resp[i] == null ? '(empty)' : q.pairs[resp[i]][1]));
    case 'dnd': return q.items.map((it, i) => it[0] + ' → ' + (resp[i] || '(unplaced)'));
    case 'hot': return resp.slice().sort((a, b) => a - b).map((i) => 'Line ' + (i + 1) + ': ' + q.lines[i]);
    case 'point': return [resp];
  }
  return [String(L(0))];
}

// ---------- run building ----------
// progress: { q: { [id]: { seen, right, last } } }
export function tierOf(id, progress) {
  const p = progress && progress.q && progress.q[id];
  if (!p || !p.seen) return 0;          // never seen
  if (p.last === false) return 1;       // last answer was wrong
  return 2;                             // answered correctly last time
}
export function filterPool(bank, { section = 'all', obj = 'all', type = 'all' } = {}) {
  return bank.filter((q) => (section === 'all' || q.section === String(section)) && (obj === 'all' || q.obj === obj) && (type === 'all' || q.type === type));
}
export function missedIds(progress) {
  return Object.entries((progress && progress.q) || {}).filter(([, p]) => p.last === false).map(([id]) => id);
}
export function buildQueue(bank, opts) {
  const { mode = 'campaign', seed = 1, progress = null, ids = null } = opts;
  const rand = rng(seed);
  let pool = ids ? bank.filter((q) => ids.includes(q.id)) : filterPool(bank, opts);
  if (mode === 'postmortem' && !ids) { const m = new Set(missedIds(progress)); pool = pool.filter((q) => m.has(q.id)); }
  const queue = [];
  for (const s of ['1', '2', '3', '4', '5']) {
    const inSec = pool.filter((q) => q.section === s);
    if (!inSec.length) continue;
    // Priority: unseen, then missed, then the rest; shuffled inside each tier by the run seed.
    const ranked = shuffle(inSec, rand).sort((a, b) => tierOf(a.id, progress) - tierOf(b.id, progress));
    let chosen = mode === 'campaign' ? ranked.slice(0, RULES.campaignPerShift[s]) : ranked;
    const nBoss = chosen.length >= 6 ? RULES.bossIncidents : chosen.length >= 4 ? 2 : 0;
    // Boss incidents prefer multi-step item types, drawn from the chosen set.
    const bossPick = [];
    for (const q of chosen) if (bossPick.length < nBoss && BOSS_TYPES.includes(q.type)) bossPick.push(q);
    for (const q of chosen.slice().reverse()) if (bossPick.length < nBoss && !bossPick.includes(q)) bossPick.push(q);
    const regular = shuffle(chosen.filter((q) => !bossPick.includes(q)), rand);
    regular.forEach((q, k) => queue.push({ id: q.id, section: s, boss: false, k }));
    bossPick.forEach((q, k) => queue.push({ id: q.id, section: s, boss: true, k }));
  }
  return queue;
}

// ---------- run state ----------
export function newRun(bank, opts = {}) {
  const queue = buildQueue(bank, opts);
  const shifts = [...new Set(queue.map((e) => e.section))];
  return {
    phase: queue.length ? 'incident' : 'empty', mode: opts.mode || 'campaign', gentle: !!opts.gentle, seed: opts.seed || 1,
    queue, i: 0, shifts, health: RULES.maxHealth, score: 0, streak: 0, bestStreak: 0, mult: 1,
    hints: RULES.hintsPerRun, hinted: false, bossHits: 0, bossMisses: 0, bossesDefeated: 0, bossesFaced: 0,
    log: [], lastOutcome: null, outcome: null,
  };
}
export const current = (st) => st.queue[st.i];
export function shiftInfo(st) {
  const e = current(st) || st.queue[st.queue.length - 1];
  if (!e) return null;
  const inShift = st.queue.filter((x) => x.section === e.section);
  const bossTotal = inShift.filter((x) => x.boss).length;
  return { section: e.section, n: st.shifts.indexOf(e.section) + 1, of: st.shifts.length, pos: inShift.indexOf(e) + 1, total: inShift.length, boss: e.boss, bossTotal };
}
export function useHint(st) {
  if (st.phase !== 'incident' || st.hints <= 0 || st.hinted) return false;
  st.hints -= 1; st.hinted = true; return true;
}
// Applies the player's answer to the current incident. Returns the outcome.
export function submit(st, q, resp) {
  if (st.phase !== 'incident') return null;
  const e = current(st);
  const correct = grade(q, resp);
  const dmgTable = RULES.damage[st.gentle ? 'gentle' : 'standard'];
  const out = { id: q.id, correct, boss: e.boss, damage: 0, heal: 0, points: 0, bossDefeated: false, hinted: st.hinted, resp };
  if (correct) {
    st.streak += 1; st.bestStreak = Math.max(st.bestStreak, st.streak);
    st.mult = Math.min(RULES.maxMultiplier, 1 + Math.floor(st.streak / 3));
    let pts = (e.boss ? RULES.points.boss : RULES.points.incident) * st.mult;
    if (st.hinted) pts = Math.floor(pts / 2);
    out.points = pts;
    if (st.streak % RULES.streakHealEvery === 0) out.heal += RULES.streakHeal;
    if (e.boss) st.bossHits += 1;
  } else {
    st.streak = 0; st.mult = 1;
    out.damage = e.boss ? dmgTable.boss : dmgTable.incident;
    if (e.boss) st.bossMisses += 1;
  }
  const next = st.queue[st.i + 1];
  const lastOfBoss = e.boss && (!next || next.section !== e.section);
  if (lastOfBoss) {
    st.bossesFaced += 1;
    if (st.bossMisses === 0) { out.bossDefeated = true; st.bossesDefeated += 1; out.points += RULES.bossClearBonus; out.heal += RULES.bossClearHeal; }
    st.bossHits = 0; st.bossMisses = 0;
  }
  st.score += out.points;
  st.health = Math.max(0, Math.min(RULES.maxHealth, st.health - out.damage + (st.health - out.damage > 0 ? out.heal : 0)));
  out.shiftEnd = !next || next.section !== e.section;
  st.log.push({ id: q.id, section: e.section, correct, boss: e.boss });
  st.lastOutcome = out;
  st.phase = 'feedback';
  if (st.health <= 0) st.outcome = 'outage';
  else if (!next) st.outcome = 'stable';
  return out;
}
export function advance(st) {
  if (st.phase !== 'feedback') return;
  if (st.outcome) { st.phase = 'over'; return; }
  st.i += 1; st.hinted = false; st.phase = 'incident';
}

// Hint effects: which choices to strike out, or which piece to pre-place.
export function hintFor(q, seed) {
  const rand = rng(seed);
  switch (q.type) {
    case 'mc': { const wrong = q.options.map((_, i) => i).filter((i) => i !== q.answer); return { strike: shuffle(wrong, rand).slice(0, Math.max(1, wrong.length - 1)) }; }
    case 'ms': { const wrong = q.options.map((_, i) => i).filter((i) => !q.answer.includes(i)); return { strike: shuffle(wrong, rand).slice(0, Math.max(1, Math.ceil(wrong.length / 2))) }; }
    case 'hot': { const wrong = q.lines.map((_, i) => i).filter((i) => !q.answer.includes(i)); return { strike: shuffle(wrong, rand).slice(0, Math.max(1, Math.floor(wrong.length / 2))) }; }
    case 'point': { const labs = q.screen.rows.flat().filter((l) => l !== q.answer); return { strikeLabels: shuffle(labs, rand).slice(0, Math.max(1, Math.floor(labs.length / 2))) }; }
    case 'order': return { place: { kind: 'first', index: 0 } };
    case 'match': { const i = Math.floor(rand() * q.pairs.length); return { place: { kind: 'pair', index: i } }; }
    case 'dnd': { const i = Math.floor(rand() * q.items.length); return { place: { kind: 'item', index: i } }; }
  }
  return {};
}
