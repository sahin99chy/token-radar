// Token Radar's value model: a peer-calibrated implied value for pre-token protocols.
//
// The model is computed from the sealed snapshot alone, at run time, and the same function scores
// every protocol. No protocol name is ever special-cased and no value is ever hand-picked.
//
// How a protocol is valued
// --------------------------
//   peer multiple  = what live tokens in the same category trade at, per dollar of TVL
//   base           = tvl_usd x peer multiple
//   growth         = clamp(change_7d, -60, 120) per cent
//   growthMult     = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity       = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age unknown: 365 days)
//   implied        = max(1, round(base x growthMult x maturity))
//
// The peer multiple is the calibration. A live token's market cap per dollar of TVL is what the
// market already pays for a protocol of that kind, so a pre-token protocol in the same category is
// valued at the median of its live peers. A category only speaks for itself when it has at least
// five live peers with a market cap and at least $10M of TVL; below that the market-wide median
// speaks instead, so one loud outlier never sets a whole category. The multiple is clamped to a
// sane band so a thin sample can never imply a value the market has never paid.
//
// What the multiple uses is the snapshot's circulating market cap, the value the snapshot records.
// A launch's fully-diluted value would typically be higher, so this reads conservative by design.
//
// radar-peer-2 adds four analysis signals per row, computed from the same snapshot: chain_count
// (how many chains the protocol runs on), category_share (its TVL as a share of its category's
// total TVL), category_tvl_rank (its TVL rank inside its category) and category_count (how many
// protocols share the category). They do NOT enter the formula: they help a reader judge a row,
// they never change its implied value. The formula is unchanged from radar-peer-1.
//
// radar-peer-3 adds the coverage the leaders show and the validation they run. The board now
// ranks every rankable pre-token protocol, including the 20 child products at or above the floor
// that the watchlist leaves out because DefiLlama records them as a product of a parent; each is
// marked CHILD with its parent named. A coverage reconciliation accounts for all 758 protocols in
// the snapshot, and a held-out test (fit on one half of the peers, test on the other, both ways)
// decides which category multiples the model may use: a category term is kept only when it beats
// the market median out of sample in every direction where it can be tested. A farm verdict costs
// each row's farm in gas and time. The formula is unchanged from radar-peer-1.
//
// The board covers every protocol the snapshot's watchlist names, plus every other rankable
// pre-token protocol below the watchlist floor, strongest implied value first. Live-token
// protocols are kept apart and shown with the market's own market cap, never mixed into the
// ranking, because a token that already trades needs no model.

import { PARENT_NAMES } from './parents.ts';

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants: the shape of the formula, stated in the dashboard and fixed here. */
export interface ModelConstants {
  peer_min_count: number;
  peer_min_tvl_usd: number;
  peer_multiple_floor: number;
  peer_multiple_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  peer_min_count: 5,
  peer_min_tvl_usd: 10_000_000,
  peer_multiple_floor: 0.05,
  peer_multiple_cap: 1.5,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-peer-3';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 48;

/** One category's peer calibration: the multiple the model applies to it. */
export interface PeerCalibration {
  category: string;
  multiple: number;
  peers: number;
  source: 'category' | 'global';
  /** What the held-out test said about this category's own median. */
  held_out: 'kept' | 'dropped' | 'untestable';
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A farm's cost verdict: what the farm costs in money and time, and what it does not promise. */
export interface FarmVerdict {
  capital_usd: number;
  total_gas_usd: number;
  active_minutes: number;
  hold_days: number;
  gas_per_active_hour_usd: number;
  implied_per_gas_dollar: number;
  verdict: string;
}

/** One direction of the held-out test for a category. */
export interface HeldOutDirection {
  fit_half: 'A' | 'B';
  test_n: number;
  category_error: number;
  global_error: number;
}

/** A category's held-out verdict: whether its own median beats the market median out of sample. */
export interface HeldOutResult {
  category: string;
  peers: number;
  kept: boolean;
  directions: HeldOutDirection[];
}

/** One bucket of the coverage reconciliation: every protocol in the snapshot, in exactly one. */
export interface CoverageBucket {
  bucket: 'ranked' | 'live-token' | 'set-aside';
  label: string;
  count: number;
  tvl_usd: number;
}

/** The coverage reconciliation: all 758 protocols accounted for, with their TVL summing. */
export interface Coverage {
  total: number;
  total_tvl_usd: number;
  buckets: CoverageBucket[];
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  /** New in radar-peer-2: analysis signals, computed from the snapshot, not formula inputs. */
  chain_count: number;
  category_share: number;
  category_tvl_rank: number;
  category_count: number;
  model: {
    peer_multiple: number;
    peer_peers: number;
    peer_source: 'category' | 'global';
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
  /** New in radar-peer-3: a child product's parent, from the fresh DefiLlama fetch (annotation only). */
  child: boolean;
  parent_name: string | null;
  /** New in radar-peer-3: the farm's cost verdict, computed from this row's own numbers. */
  farm_verdict: FarmVerdict;
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  peer_multiple: number;
  peer_peers: number;
  peer_source: 'category' | 'global';
  growth_multiplier: number;
  maturity_multiplier: number;
  /** New in radar-peer-2: analysis signals, computed from the snapshot, not formula inputs. */
  chain_count: number;
  category_share: number;
  category_tvl_rank: number;
  category_count: number;
  /** New in radar-peer-3: a child product's parent, and the farm's cost verdict. */
  child: boolean;
  parent_name: string | null;
  farm_verdict: FarmVerdict;
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the calibration and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist: string[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  child_size: number;
  live_size: number;
  global_multiple: number;
  peer_table: PeerCalibration[];
  /** New in radar-peer-3: the coverage reconciliation and the held-out verdicts. */
  coverage: Coverage;
  held_out: HeldOutResult[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a list of numbers, or null when the list is empty. Deterministic. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A number rounded to four decimals, for the values the dashboard and the board carry. */
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A number rounded to two decimals, for the farm verdict's cost ratios. */
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A name carrying a whole word that marks a wrapped or staked product. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Exchange names a protocol's name must not begin with. */
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked or
 * bridged product of a token that already trades. This is the watchlist's own rule, applied
 * without its TVL floor: a wrapped or staked product is not a token that does not exist yet,
 * so WBTC, a staked-ETH product or a bridge is never ranked as a launch.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  for (const exchange of EXCHANGE_NAMES) {
    if (p.name.startsWith(exchange)) return false;
  }
  return true;
}

/** The live-token protocols the model calibrates against: they already trade. */
function peerList(snapshot: Snapshot, model: ModelConstants): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= model.peer_min_tvl_usd,
  );
}

/**
 * The held-out validation of the category multiples.
 *
 * The peers are split deterministically by sorted slug, alternating into Half A and Half B.
 * For each direction the category median (at least 3 peers in the fit half) and the global
 * median are computed on the fit half only, each test protocol's market cap is predicted as
 * TVL times the multiple, and the median absolute log error of the category multiple is
 * compared with the global median's on the same test protocols (at least 2 in the category).
 * A category term is KEPT only when its error beats the global median in every direction
 * where it is testable, and it is testable in at least one direction. A category that never
 * validates is not used: with only a handful of peers, a median that cannot prove itself
 * out of sample does not set a whole category's value.
 */
export function heldOutValidation(snapshot: Snapshot, model: ModelConstants = MODEL): HeldOutResult[] {
  const peers = peerList(snapshot, model);
  const sorted = peers.slice().sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const halfA: SnapshotProtocol[] = [];
  const halfB: SnapshotProtocol[] = [];
  sorted.forEach((p, i) => (i % 2 === 0 ? halfA : halfB).push(p));
  const clampMult = (n: number): number => Math.min(model.peer_multiple_cap, Math.max(model.peer_multiple_floor, n));
  const fullCounts = new Map<string, number>();
  for (const p of peers) {
    const key = p.category ?? 'Other';
    fullCounts.set(key, (fullCounts.get(key) ?? 0) + 1);
  }
  const categories = [...fullCounts.entries()].filter(([, n]) => n >= model.peer_min_count).map(([c]) => c).sort();
  const results: HeldOutResult[] = [];
  for (const category of categories) {
    const directions: HeldOutDirection[] = [];
    const halves: [SnapshotProtocol[], SnapshotProtocol[], 'A' | 'B'][] = [[halfA, halfB, 'A'], [halfB, halfA, 'B']];
    for (const [fit, test, label] of halves) {
      const fitCat = fit.filter((p) => (p.category ?? 'Other') === category);
      const testCat = test.filter((p) => (p.category ?? 'Other') === category);
      if (fitCat.length < 3 || testCat.length < 2) continue;
      const fitGlobal = clampMult(median(fit.map((p) => (p.mcap_usd as number) / p.tvl_usd)) ?? 0.2);
      const fitCatMed = clampMult(median(fitCat.map((p) => (p.mcap_usd as number) / p.tvl_usd)) ?? fitGlobal);
      const catErrs = testCat.map((p) => Math.abs(Math.log((p.mcap_usd as number) / (p.tvl_usd * fitCatMed))));
      const globErrs = testCat.map((p) => Math.abs(Math.log((p.mcap_usd as number) / (p.tvl_usd * fitGlobal))));
      directions.push({
        fit_half: label,
        test_n: testCat.length,
        category_error: round4(median(catErrs) ?? 0),
        global_error: round4(median(globErrs) ?? 0),
      });
    }
    const kept = directions.length >= 1 && directions.every((d) => d.category_error < d.global_error);
    results.push({ category, peers: fullCounts.get(category) ?? 0, kept, directions });
  }
  return results;
}

/**
 * The peer calibration, computed from the snapshot's live-token protocols at run time.
 *
 * Peers are protocols that already trade (a market cap recorded) with at least
 * `peer_min_tvl_usd` of TVL, so a tiny pool with a loud token cannot set a multiple. For each
 * category with at least `peer_min_count` such peers, the multiple is the median of their
 * market-cap-per-TVL — but only when the held-out test keeps that category's term; a term
 * that cannot beat the market median out of sample falls back to the market median, so the
 * model never pays for a category effect it cannot prove. Every other category takes the
 * market-wide median. Each multiple is clamped to the model's band. The table is returned
 * sorted by category for a stable read.
 */
export function calibratePeers(snapshot: Snapshot, model: ModelConstants = MODEL): { global: number; table: PeerCalibration[]; heldOut: HeldOutResult[] } {
  const peers = peerList(snapshot, model);
  const globalMedian = median(peers.map((p) => (p.mcap_usd as number) / p.tvl_usd)) ?? 0.2;
  const global = Math.min(model.peer_multiple_cap, Math.max(model.peer_multiple_floor, globalMedian));
  const heldOut = heldOutValidation(snapshot, model);
  const verdict = new Map(heldOut.map((r) => [r.category, r]));

  const byCategory = new Map<string, number[]>();
  for (const p of peers) {
    const key = p.category ?? 'Other';
    const list = byCategory.get(key);
    if (list) list.push((p.mcap_usd as number) / p.tvl_usd);
    else byCategory.set(key, [(p.mcap_usd as number) / p.tvl_usd]);
  }

  const categories = new Set<string>();
  for (const p of snapshot.protocols) categories.add(p.category ?? 'Other');
  const table: PeerCalibration[] = [];
  for (const category of [...categories].sort()) {
    const list = byCategory.get(category) ?? [];
    const v = verdict.get(category);
    if (list.length >= model.peer_min_count && v !== undefined && v.kept) {
      const m = median(list) ?? global;
      table.push({
        category,
        multiple: Math.min(model.peer_multiple_cap, Math.max(model.peer_multiple_floor, m)),
        peers: list.length,
        source: 'category',
        held_out: 'kept',
      });
    } else if (list.length >= model.peer_min_count && v !== undefined) {
      // Testable and lost, or never testable: the market median speaks instead.
      table.push({ category, multiple: global, peers: list.length, source: 'global', held_out: v.directions.length > 0 ? 'dropped' : 'untestable' });
    } else {
      table.push({ category, multiple: global, peers: list.length, source: 'global', held_out: 'untestable' });
    }
  }
  return { global, table, heldOut };
}

/** The peer multiple one category is valued at, from the calibration table. */
export function peerMultipleFor(category: string | null, table: PeerCalibration[], global: number): { multiple: number; peers: number; source: 'category' | 'global' } {
  const row = table.find((t) => t.category === (category ?? 'Other'));
  if (row) return { multiple: row.multiple, peers: row.peers, source: row.source };
  return { multiple: global, peers: 0, source: 'global' };
}

/** The multipliers and the implied value one protocol gets under the model. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  calibration: { global: number; table: PeerCalibration[] },
  model: ModelConstants = MODEL,
): { implied: number; peerMultiple: number; peerPeers: number; peerSource: 'category' | 'global'; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const peer = peerMultipleFor(protocol.category, calibration.table, calibration.global);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const base = protocol.tvl_usd * peer.multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult));
  return { implied, peerMultiple: peer.multiple, peerPeers: peer.peers, peerSource: peer.source, growthPct, growthMult, maturityMult, age };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const calibration = calibratePeers(snapshot, model);
  const index = bySlug(snapshot.protocols);
  // Category context for the radar-peer-2 signals: every protocol's TVL counts toward its
  // category's total, and the TVL order inside a category gives each protocol its rank there.
  const categoryTotal = new Map<string, number>();
  const categoryMembers = new Map<string, SnapshotProtocol[]>();
  for (const p of snapshot.protocols) {
    const key = p.category ?? 'Other';
    categoryTotal.set(key, (categoryTotal.get(key) ?? 0) + p.tvl_usd);
    const list = categoryMembers.get(key);
    if (list) list.push(p);
    else categoryMembers.set(key, [p]);
  }
  const categoryRank = new Map<string, number>();
  for (const [key, list] of categoryMembers) {
    const ordered = list.slice().sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    ordered.forEach((p, i) => categoryRank.set(p.slug, i + 1));
  }
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names, even one the snapshot no longer carries
  // (it cannot, but the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every rankable pre-token protocol below the watchlist floor. Never a
  // replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);
  // The child products: rankable pre-token protocols at or above the floor that the watchlist
  // leaves out because DefiLlama records them as a product of a parent. The watchlist is a
  // floor, never a ceiling, and each is marked CHILD with its parent named, so no reader
  // mistakes a product for a standalone launch.
  const children = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd >= snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of children) chosen.set(p.slug, p);
  const childSlugs = new Set(children.map((p) => p.slug));

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, calibration, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    chain_count: s.p.chains.length,
    category_share: round4(s.p.tvl_usd / (categoryTotal.get(s.p.category ?? 'Other') ?? s.p.tvl_usd)),
    category_tvl_rank: categoryRank.get(s.p.slug) ?? 1,
    category_count: categoryMembers.get(s.p.category ?? 'Other')?.length ?? 1,
    model: {
      peer_multiple: round4(s.peerMultiple),
      peer_peers: s.peerPeers,
      peer_source: s.peerSource,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
    child: childSlugs.has(s.p.slug),
    parent_name: childSlugs.has(s.p.slug) ? (PARENT_NAMES[s.p.slug] ?? null) : null,
    farm_verdict: farmVerdict(s.p, s.age, s.implied),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's main action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow $20 against it so both sides of the position are on record.`;
  if (c.includes('dex') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('yield') || c.includes('vault') || c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('bridge') || c.includes('canonical')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('chain')) return `Use $${capital} across ${name}'s own apps on ${chain} and keep the activity in one wallet.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's weekly action, so the position stays active week after week. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Adjust the position once a week: add or remove a little supply, or repay and re-borrow a small amount.';
  if (c.includes('dex') || c.includes('leveraged farm')) return 'Swap a small amount through the pool once a week so the wallet shows repeat use.';
  if (c.includes('bridge') || c.includes('canonical')) return 'Bridge a small amount once a week, alternating direction when the route allows it.';
  if (c.includes('staking') || c.includes('restak')) return 'Claim or compound the staking reward once a week and keep the receipt growing.';
  if (c.includes('perpetual') || c.includes('derivative')) return 'Close and reopen a small hedge once a week so the account stays active.';
  if (c.includes('prediction')) return 'Settle one small market position a week and open the next.';
  return 'Make one qualifying action each week, such as a deposit, a swap, a vote or a claim.';
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list
 * of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const weekly = weeklyFor(p);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: weekly,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/**
 * A protocol's farm verdict, from its own numbers: the capital the farm plan needs, the gas
 * the plan's steps add up to (first transaction, setup, and $2 a week for the hold), the
 * active minutes the steps take, and the hold. The implied value per $1 of gas is the
 * model's implied value divided by the gas, a cost ratio, never a return: the verdict
 * states plainly that the farm costs gas and time and promises no return, and no allocation
 * share is assumed.
 */
export function farmVerdict(p: SnapshotProtocol, age: number | null, implied: number): FarmVerdict {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const totalGas = 3 + (capital >= 150 ? 8 : 4) + 2 * weeks;
  const activeMinutes = 35 + 10 * weeks;
  return {
    capital_usd: capital,
    total_gas_usd: totalGas,
    active_minutes: activeMinutes,
    hold_days: hold,
    gas_per_active_hour_usd: round2(totalGas / (activeMinutes / 60)),
    implied_per_gas_dollar: round2(implied / totalGas),
    verdict: `Costs $${totalGas} of gas and ${activeMinutes} minutes of active time over ${hold} days. Gas and time are the cost; no return is promised, and no allocation share is assumed.`,
  };
}

/**
 * The coverage reconciliation: every protocol in the snapshot lands in exactly one bucket,
 * in a fixed priority order. Ranked first (on the board, watchlist or early or child),
 * then live-token (it records a token, so it already trades), then set-aside (pre-token
 * but not a launch: a wrapped, staked or bridged product, or a versioned name). The counts
 * sum to the snapshot's total and the TVL sums to its total.
 */
export function coverage(snapshot: Snapshot, board: BoardRow[]): Coverage {
  const ranked = new Set(board.map((r) => r.slug));
  const buckets: CoverageBucket[] = [
    { bucket: 'ranked', label: 'Ranked on the board', count: 0, tvl_usd: 0 },
    { bucket: 'live-token', label: 'Live token — already trades', count: 0, tvl_usd: 0 },
    { bucket: 'set-aside', label: 'Set aside — not a launch', count: 0, tvl_usd: 0 },
  ];
  for (const p of snapshot.protocols) {
    const b = ranked.has(p.slug) ? buckets[0]! : !isPreToken(p) ? buckets[1]! : buckets[2]!;
    b.count += 1;
    b.tvl_usd += p.tvl_usd;
  }
  return {
    total: snapshot.protocols.length,
    total_tvl_usd: snapshot.protocols.reduce((s, p) => s + p.tvl_usd, 0),
    buckets,
  };
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    peer_multiple: row.model.peer_multiple,
    peer_peers: row.model.peer_peers,
    peer_source: row.model.peer_source,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_count: row.chain_count,
    category_share: row.category_share,
    category_tvl_rank: row.category_tvl_rank,
    category_count: row.category_count,
    child: row.child,
    parent_name: row.parent_name,
    farm_verdict: row.farm_verdict,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const calibration = calibratePeers(snapshot, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug) && !r.child).length;
  const child = board.filter((r) => r.child).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist: snapshot.watchlist,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    child_size: child,
    live_size: live.length,
    global_multiple: Math.round(calibration.global * 1e4) / 1e4,
    peer_table: calibration.table,
    coverage: coverage(snapshot, board),
    held_out: calibration.heldOut,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
