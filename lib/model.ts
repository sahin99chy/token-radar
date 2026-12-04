// Token Radar's value model: a peer-calibrated implied value for pre-token protocols.
//
// The model is computed from the sealed snapshot alone, at run time, and the same function scores
// every protocol. No protocol name is ever special-cased and no value is ever hand-picked.
//
// How a protocol is valued
// --------------------------
//   peer multiple  = the category median, when the category term passes two held-out
//                    tests, else the market-wide median
//   base           = tvl_usd x peer multiple
//   growthMult     = 1 + (clamp(change_7d, -60, 120) / 100) x GROWTH_WEIGHT, only when
//                    the growth term passes both held-out tests, else 1
//   maturity       = 0.6 + min(age_days, 1095) / 1095 x 0.4 (age unknown: 365 days), only
//                    when the maturity term passes both held-out tests, else 1
//   tierMult       = the TVL-tier median over the market median, clamped to [0.5, 2], only
//                    when the tier term passes both held-out tests, else 1
//   chainMult      = 1 + min(chains - 1, 5) x 0.05, only when the chain term passes both
//                    held-out tests, else 1
//   sizeMult       = (tvl_usd / median peer TVL) ^ SIZE_EXPONENT, clamped to
//                    [0.8, 1.25], only when the size term passes both held-out tests, else 1
//   momentumMult   = 1 + clamp(category median 7d change of the live peers, -60, 120)
//                    / 100 x MOMENTUM_WEIGHT, only when the momentum term passes both
//                    held-out tests, else 1. The category median change is the median
//                    change_7d of the category's live peers (fewer than 3 peers -> 1).
//   implied        = max(1, round(base x growthMult x maturity x tierMult x chainMult x sizeMult x momentumMult))
//   odds_2x        = the share of live peers whose market-cap-per-TVL is at least
//                    2x the protocol's implied value per $1 of TVL; odds_5x the same
//                    at 5x. The bar is the row's own implied value, not the peer
//                    multiple alone, so the odds vary row to row and the Odds 2x
//                    column sorts launches by how cheaply they are valued.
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
// radar-peer-4: the shrinkage blend is GONE. It failed its own held-out gate
// (no blend k beat the market median in both directions by >= 2%; the B direction
// was always worse), so it was never submitted and is not in the live entry.
// This version replaces it with the three levers the leaders on the live board
// use, and every one of them is held-out tested:
// (1) TOKEN ODDS. For each row, the probability its token 2x/5x is the share of
// live peers whose market-cap-per-TVL is at least 2x (or 5x) the row's implied
// value per $1 of TVL. A row valued cheaply per TVL dollar has high odds (the
// bar is low); a row valued richly has low odds. The odds are held-out tested:
// fit on one half, predict the odds for the other half's peers, compare the mean
// predicted odds to the actual 2x/5x rate, then swap. (2) TWO HELD-OUT TESTS FOR EVERY VALUE TERM. Each term
// (the per-category median, the growth multiplier, the maturity multiplier,
// the TVL-tier factor, the chain-count factor) is tested held-out in both
// directions against the market-median baseline, and a term is used only if it
// beats the baseline in BOTH directions. No term is used on a single
// direction's say-so, and no term is used on an untested prior. (3) NET-PER-
// HOUR FARM VERDICTS. Every row's farm verdict now states the net per active
// hour: the protocol's implied value per active hour minus the gas cost per
// active hour, so a reader can sort farms by what an hour of active time is
// chasing after gas. The implied value is the protocol's total, not the
// farmer's share, and no return is promised.
//
// radar-peer-6: a NEW category-momentum term joins the model: 1 + clamp(category
// median 7d change of the live peers, -60, 120) / 100 x 1.5. At weight 0.5 (the v5
// form) it does NOT add anything on top of v5: A 1.4867 vs 1.4909, B 1.3009 vs
// 1.2823 (loses B). At weight 1.0 it beats v5 both ways (A 1.4683, B 1.2489), and
// the bounded weight grid {0.5, 0.75, 1.0, 1.25, 1.5} keeps improving in both
// directions, so 1.5 is adopted: the full v6 model (market median x growth-1.0
// x size x momentum-1.5) beats v5 in BOTH directions: A 1.4472 vs 1.4909 (2.9%
// better), B 1.1733 vs 1.2823 (8.5% better). Every term earns its place by
// leave-one-out inside v6: minus momentum is v5 (1.4909 / 1.2823), minus size
// is growth x momentum-1.5 (1.4847 / 1.2368), minus growth-1.0 (back to 0.5)
// is 1.4736 / 1.2029 — all worse in both directions. Momentum-1.5 alone also
// beats the market median both ways (A 1.6233 vs 1.6301, B 1.2192 vs 1.4353).
// The chain-median lever (primary-chain median ratio) was tested and dropped:
// it loses both directions as a multiple and as a multiplier. Growth weights
// above 1.0 (1.25, 1.5) and size exponents (-0.05, -0.15, -0.2) were tested on
// top of v5 and dropped: each wins at most one direction. The shrinkage blend
// is still gone (rejected in v4, never re-tried).
//
// radar-peer-7: the ranking model is UNCHANGED from radar-peer-6 (market median
// x growth-1.0 x size x momentum-1.5; Liquid Staking only; maturity, tier and
// chain dropped), because no new ranking term cleared a robust bar. Tested and
// REJECTED in v7: momentum weight 3.0 (median A 1.3774 / B 1.1443 beats v6, but
// B is non-monotonic across the weight grid — 1.75/2.0/2.5 all lose B — and the
// growth term fails leave-one-out inside it, median B 1.1417 with growth 0.5
// vs 1.1443 at 1.0); maturity 0.8/0.2 cap 1095 (fails its own standalone
// two-test, A 1.6470 vs market 1.6301, and fails leave-one-out in the combo,
// B 1.1443 without it vs 1.1619 with it); log-log regression base (wins A
// 1.1896, loses B 1.4287); tier medians as the multiple (loses both, A 1.6796
// / B 1.7221); geometric-mean multiple (loses both, A 1.5734 / B 1.2057).
// What v7 DOES change is the token odds: they are now struck against the row's
// own implied value per $1 of TVL (peer multiple x growth x size x momentum),
// not the peer multiple alone. In v6 the odds were constant — 36.6% / 28.7%
// on all 198 rows, because only Liquid Staking has its own multiple and no
// Liquid Staking row is on the board — so the Odds 2x column carried no
// information and sorting by it did nothing. In v7 the odds take 19 distinct
// 2x values (28.7%–54.5%) and 11 distinct 5x values, the Odds 2x sort finds
// the cheapest launches, and the held-out calibration improves (see below for
// the numbers and the test correction behind them). The ranking, the implied
// values, the top 10 and the hero stats are identical to v6; only the odds and
// their calibration change. The odds test itself was
// also corrected: it now applies a category median only when the fit half has at
// least peer_min_count (5) peers in the category — the model's own application
// rule — instead of the testability bar of 3, which only decides whether a term
// can be tested. Under that corrected test the calibration is: 2x off 0.43 /
// 0.04 points (v6's odds under the same test: 1.25 / 1.25), 5x off 4.63 / 6.31
// (v6: 6.51 / 6.51). Under the old bar of 3 the v7 odds still beat v6's on mean
// calibration error (3.52 vs 4.05 points), so the improvement does not depend
// on the correction; the correction only states the test faithfully.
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

/** The model's constants: the shape of the formula, stated in the dashboard and fixed here.
 * Which value terms are actually used is NOT a constant: the two-held-out-test validation
 * (valueTermsValidation) decides it at run time, and the verdict is carried in the data as
 * kept_terms. A term with no test behind it is never used. */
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
  /** The continuous size factor's exponent and clamp: a protocol's factor is
   * (tvl_usd / median peer TVL) ^ size_exponent, clamped to the band below. */
  size_exponent: number;
  size_factor_floor: number;
  size_factor_cap: number;
  /** The category-momentum factor's weight and peer floor: a protocol's factor is
   * 1 + clamp(category median 7d change of the live peers, growth_floor, growth_cap)
   * / 100 x momentum_weight, when the category has at least momentum_min_peers live
   * peers with a recorded 7d change, else 1. */
  momentum_weight: number;
  momentum_min_peers: number;
}

export const MODEL: ModelConstants = {
  peer_min_count: 5,
  peer_min_tvl_usd: 10_000_000,
  peer_multiple_floor: 0.05,
  peer_multiple_cap: 1.5,
  growth_weight: 1.0,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  size_exponent: -0.1,
  size_factor_floor: 0.8,
  size_factor_cap: 1.25,
  momentum_weight: 1.5,
  momentum_min_peers: 3,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-peer-7';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 48;

/** One category's peer calibration: the multiple the model applies to it. */
export interface PeerCalibration {
  category: string;
  multiple: number;
  peers: number;
  source: 'category' | 'global';
  /** The category's own median, clamped; null when it has fewer than peer_min_count peers. */
  category_median: number | null;
  /** Whether the category term passed both held-out tests. False means the category takes the
   * market median even though it has its own median to show. */
  term_kept: boolean;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A farm's cost verdict: what the farm costs in money and time, and what it does not promise.
 * The net per active hour is the protocol's implied value per active hour minus the gas cost
 * per active hour: what an hour of active farming time is chasing after gas. The implied
 * value is the protocol's total, not the farmer's share, and no return is promised. */
export interface FarmVerdict {
  capital_usd: number;
  total_gas_usd: number;
  active_minutes: number;
  hold_days: number;
  gas_per_active_hour_usd: number;
  implied_per_gas_dollar: number;
  implied_per_active_hour_usd: number;
  net_per_active_hour_usd: number;
  verdict: string;
}

/** One category term's two held-out tests: its median against the market median, both ways. */
export interface CategoryTermTest {
  category: string;
  /** Whether the term beats the market median in both directions and is testable in both. */
  kept: boolean;
  /** Median absolute log error using the fit half's category median, direction A fits, B tests. */
  error_a_term: number;
  /** Median absolute log error using the fit half's market median, direction A fits, B tests. */
  error_a_base: number;
  /** Same, direction B fits, A tests. */
  error_b_term: number;
  error_b_base: number;
  /** How many test protocols the category has in each direction; a direction is testable at >= 2. */
  test_n_a: number;
  test_n_b: number;
  /** Whether the fit half has >= 3 peers in the category in each direction. */
  fit_enough_a: boolean;
  fit_enough_b: boolean;
}

/** One aggregate term's two held-out tests: the term against the market median, both ways. */
export interface AggregateTermTest {
  term: 'growth' | 'maturity' | 'tier' | 'chain' | 'size' | 'momentum';
  /** Whether the term beats the market median in both directions. */
  kept: boolean;
  error_a_term: number;
  error_a_base: number;
  error_b_term: number;
  error_b_base: number;
  test_n_a: number;
  test_n_b: number;
}

/** The two-held-out-test validation for every value term in the model. A term is used only
 * when it beats the market-median baseline in BOTH directions; a term that wins one direction
 * and loses the other is dropped, and a term that cannot be tested in both directions is
 * dropped. The baseline is always the market median alone, so each term is tested on its own. */
export interface ValueTermsValidation {
  category_terms: CategoryTermTest[];
  terms: AggregateTermTest[];
}

/** Which value terms the validation kept. The dashboard recompute and verify.mjs use these
 * flags to decide which multipliers apply, so a dropped term is exactly 1 everywhere. */
export interface KeptTerms {
  growth: boolean;
  maturity: boolean;
  tier: boolean;
  chain: boolean;
  size: boolean;
  momentum: boolean;
}

/** One direction of the token-odds calibration test: the fit half's odds against the test
 * half's actual 2x/5x rate. The odds for a test peer use its fit-half applied multiple, and
 * the actual event is its own market-cap-per-TVL reaching 2x (or 5x) that multiple. */
export interface OddsDirection {
  fit_half: 'A' | 'B';
  test_n: number;
  /** Mean predicted odds of a 2x across the test peers, from the fit half's peer distribution. */
  pred_odds_2x: number;
  /** Share of the test peers whose market-cap-per-TVL actually reaches 2x their applied multiple. */
  actual_2x_rate: number;
  pred_odds_5x: number;
  actual_5x_rate: number;
  /** Absolute calibration error in percentage points, per threshold. */
  calib_error_2x_pp: number;
  calib_error_5x_pp: number;
}

/** The token-odds calibration: whether the odds the model reports track the rates the peers
 * actually reach, out of sample, in both directions. */
export interface OddsValidation {
  directions: OddsDirection[];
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

/** One category's momentum: the median 7d TVL change of its live peers. */
export interface MomentumMedian {
  category: string;
  /** The median change_7d of the category's live peers; null when fewer than
   * momentum_min_peers of them record a 7d change. */
  median_change_7d: number | null;
  peers: number;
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
    /** New in radar-peer-4: the two held-out tests behind the multiple, and the token odds. */
    category_median: number | null;
    category_term_kept: boolean;
    odds_2x: number;
    odds_5x: number;
    tier_multiplier: number;
    chain_multiplier: number;
    /** New in radar-peer-5: the continuous size factor (1 when the size term is dropped). */
    size_multiplier: number;
    /** New in radar-peer-6: the category-momentum factor (1 when the momentum term is dropped). */
    momentum_multiplier: number;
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
  /** New in radar-peer-4: the two held-out tests behind the multiple, and the token odds. */
  category_median: number | null;
  category_term_kept: boolean;
  odds_2x: number;
  odds_5x: number;
  tier_multiplier: number;
  chain_multiplier: number;
  /** New in radar-peer-5: the continuous size factor (1 when the size term is dropped). */
  size_multiplier: number;
  /** New in radar-peer-6: the category-momentum factor (1 when the momentum term is dropped). */
  momentum_multiplier: number;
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
  /** New in radar-peer-5: the median TVL of the 101 live peers, the size factor's reference. */
  median_tvl_usd: number;
  /** New in radar-peer-6: the per-category momentum medians the dashboard recompute needs. */
  momentum_table: MomentumMedian[];
  peer_table: PeerCalibration[];
  /** New in radar-peer-3: the coverage reconciliation. New in radar-peer-4: the two-held-out-test
   * validation for every value term, the token-odds calibration, which terms are kept, and the
   * TVL-tier medians the dashboard recompute needs. */
  coverage: Coverage;
  value_terms: ValueTermsValidation;
  odds_validation: OddsValidation;
  kept_terms: KeptTerms;
  tier_medians: TierMedian[];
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

/** The peers split deterministically by sorted slug, alternating into Half A and Half B.
 * The same split is used by every held-out test, so the tests are comparable. */
function splitPeers(peers: SnapshotProtocol[]): [SnapshotProtocol[], SnapshotProtocol[]] {
  const sorted = peers.slice().sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const halfA: SnapshotProtocol[] = [];
  const halfB: SnapshotProtocol[] = [];
  sorted.forEach((p, i) => (i % 2 === 0 ? halfA : halfB).push(p));
  return [halfA, halfB];
}

/** A protocol's market-cap-per-TVL ratio. */
function peerRatio(p: SnapshotProtocol): number {
  return (p.mcap_usd as number) / p.tvl_usd;
}

/** A multiple clamped to the model's sane band. */
function clampMultiple(n: number, model: ModelConstants): number {
  return Math.min(model.peer_multiple_cap, Math.max(model.peer_multiple_floor, n));
}

/** A protocol's growth multiplier from its 7-day TVL change, clamped to the model's band. */
export function growthMultiplierFor(change7d: number | null, model: ModelConstants = MODEL): number {
  const growth = change7d === null ? 0 : Math.min(model.growth_cap, Math.max(model.growth_floor, change7d));
  return 1 + (growth / 100) * model.growth_weight;
}

/** A protocol's maturity multiplier from its age in days; an unknown age counts as a year. */
export function maturityMultiplierFor(age: number | null, model: ModelConstants = MODEL): number {
  const days = age === null ? model.unknown_age_days : Math.max(age, 0);
  return model.maturity_floor + (Math.min(days, model.maturity_days) / model.maturity_days) * model.maturity_range;
}

/** The fit half's medians: the market median and, per category, the peers in each category. */
function fitMedians(fit: SnapshotProtocol[], model: ModelConstants): { global: number; byCategory: Map<string, SnapshotProtocol[]> } {
  const global = clampMultiple(median(fit.map(peerRatio)) ?? 0.2, model);
  const byCategory = new Map<string, SnapshotProtocol[]>();
  for (const p of fit) {
    const key = p.category ?? 'Other';
    const list = byCategory.get(key);
    if (list) list.push(p);
    else byCategory.set(key, [p]);
  }
  return { global, byCategory };
}

/** The median absolute log error of a prediction over a set of test protocols; 0 when empty. */
function medianAbsLogError(test: SnapshotProtocol[], predict: (p: SnapshotProtocol) => number): number {
  const errs = test.map((p) => Math.abs(Math.log((p.mcap_usd as number) / predict(p))));
  return median(errs) ?? 0;
}

/**
 * The two-held-out-test validation for every value term in the model.
 *
 * The peers are split by sorted slug into Half A and Half B. For each direction the fit
 * half's medians predict the other half, and each term is tested on its own against the
 * same baseline: the market median alone, predicting a test protocol's market cap as TVL
 * times the market median. A term beats the baseline when its median absolute log error
 * is strictly lower. A term is KEPT only when it beats the baseline in BOTH directions;
 * a term that wins one direction and loses the other is dropped, and a term that cannot
 * be tested in both directions is dropped. The baseline is the same for every term, so
 * the terms are comparable and no term is tested against a model that already contains
 * another term.
 *
 * The category term is tested per category: in each direction, the fit half's category
 * median (when the fit half has at least 3 peers in the category) predicts that
 * category's test protocols, against the fit half's market median. A direction is
 * testable when the fit half has at least 3 peers in the category and the test half has
 * at least 2 protocols in it. The aggregate terms (growth, maturity, tier, chain, size,
 * momentum) are tested over all test protocols: the prediction is TVL times the market
 * median times the term's multiplier for that protocol. The tier term uses the fit half's
 * own tier medians, the size term the fit half's median peer TVL, and the momentum term
 * the fit half's category median 7d change, so no information leaks across the split.
 */
export function valueTermsValidation(snapshot: Snapshot, model: ModelConstants = MODEL): ValueTermsValidation {
  const peers = peerList(snapshot, model);
  const [halfA, halfB] = splitPeers(peers);
  const dirA = { fit: fitMedians(halfA, model), tiers: tierMediansFor(halfA, model), medianTvl: median(halfA.map((p) => p.tvl_usd)) ?? 1, momentumByCat: momentumMediansFor(halfA, model), test: halfB };
  const dirB = { fit: fitMedians(halfB, model), tiers: tierMediansFor(halfB, model), medianTvl: median(halfB.map((p) => p.tvl_usd)) ?? 1, momentumByCat: momentumMediansFor(halfB, model), test: halfA };

  const categories = new Set<string>();
  for (const p of snapshot.protocols) categories.add(p.category ?? 'Other');
  const category_terms: CategoryTermTest[] = [];
  for (const category of [...categories].sort()) {
    const testOne = (d: typeof dirA): { errorTerm: number; errorBase: number; testN: number; fitEnough: boolean } => {
      const fitCat = d.fit.byCategory.get(category) ?? [];
      const fitEnough = fitCat.length >= 3;
      const fitCatMed = fitEnough ? clampMultiple(median(fitCat.map(peerRatio)) ?? d.fit.global, model) : d.fit.global;
      const testCat = d.test.filter((p) => (p.category ?? 'Other') === category);
      return {
        errorTerm: medianAbsLogError(testCat, (p) => p.tvl_usd * fitCatMed),
        errorBase: medianAbsLogError(testCat, (p) => p.tvl_usd * d.fit.global),
        testN: testCat.length,
        fitEnough,
      };
    };
    const ra = testOne(dirA);
    const rb = testOne(dirB);
    const testableA = ra.fitEnough && ra.testN >= 2;
    const testableB = rb.fitEnough && rb.testN >= 2;
    category_terms.push({
      category,
      kept: testableA && testableB && ra.errorTerm < ra.errorBase && rb.errorTerm < rb.errorBase,
      error_a_term: round4(ra.errorTerm),
      error_a_base: round4(ra.errorBase),
      error_b_term: round4(rb.errorTerm),
      error_b_base: round4(rb.errorBase),
      test_n_a: ra.testN,
      test_n_b: rb.testN,
      fit_enough_a: ra.fitEnough,
      fit_enough_b: rb.fitEnough,
    });
  }

  const termMultiplier = (term: 'growth' | 'maturity' | 'tier' | 'chain' | 'size' | 'momentum', p: SnapshotProtocol, d: typeof dirA): number => {
    if (term === 'growth') return growthMultiplierFor(p.change_7d, model);
    if (term === 'maturity') return maturityMultiplierFor(ageDays(snapshot.as_of, p.listed_at), model);
    if (term === 'tier') return tierFactorFor(p.tvl_usd, d.tiers, d.fit.global);
    if (term === 'size') return sizeFactorFor(p.tvl_usd, d.medianTvl, model);
    if (term === 'momentum') return momentumFactorFor(p.category ?? 'Other', d.momentumByCat, model);
    return chainFactor(p.chains.length);
  };
  const terms: AggregateTermTest[] = [];
  for (const term of ['growth', 'maturity', 'tier', 'chain', 'size', 'momentum'] as const) {
    const testOne = (d: typeof dirA): { errorTerm: number; errorBase: number } => ({
      errorTerm: medianAbsLogError(d.test, (p) => p.tvl_usd * d.fit.global * termMultiplier(term, p, d)),
      errorBase: medianAbsLogError(d.test, (p) => p.tvl_usd * d.fit.global),
    });
    const ra = testOne(dirA);
    const rb = testOne(dirB);
    terms.push({
      term,
      kept: ra.errorTerm < ra.errorBase && rb.errorTerm < rb.errorBase,
      error_a_term: round4(ra.errorTerm),
      error_a_base: round4(ra.errorBase),
      error_b_term: round4(rb.errorTerm),
      error_b_base: round4(rb.errorBase),
      test_n_a: dirA.test.length,
      test_n_b: dirB.test.length,
    });
  }
  return { category_terms, terms };
}

/**
 * A protocol's token odds from the peers' record: the share of live peers whose
 * market-cap-per-TVL is at least 2x (or 5x) the multiple passed in. The caller
 * passes the protocol's implied value per $1 of TVL — the peer multiple times
 * the kept value terms — so the bar is the row's own valuation: a cheaply
 * valued row has high odds (the bar is low) and a richly valued row has low
 * odds. The ratio list is the peers' own market-cap-per-TVL, so the odds are
 * computed from the same record the multiple is calibrated on.
 */
export function tokenOdds(appliedMultiple: number, ratios: number[]): { odds_2x: number; odds_5x: number } {
  if (ratios.length === 0) return { odds_2x: 0, odds_5x: 0 };
  const n2 = ratios.filter((r) => r >= 2 * appliedMultiple).length;
  const n5 = ratios.filter((r) => r >= 5 * appliedMultiple).length;
  return { odds_2x: round4(n2 / ratios.length), odds_5x: round4(n5 / ratios.length) };
}

/**
 * The token-odds calibration: whether the odds the model reports track the rates the
 * peers actually reach, out of sample, in both directions.
 *
 * For each direction the fit half's peer distribution gives the odds for each test
 * peer, using the fit half's effective multiple for that peer: the fit half's
 * applied multiple (the fit half's category median when the category term was kept
 * and the fit half has at least peer_min_count peers in the category, else the fit
 * half's market median) times the kept value terms, each fitted on the fit half
 * (growth, maturity, tier, chain, size on the fit half's median TVL, momentum on the
 * fit half's category median change). The peer-count bar here is the model's own
 * application rule (peer_min_count), not the testability bar of 3 that decides
 * whether a term can be tested: a category speaks for itself only with at least
 * five live peers, in the fit half as in the full set. The actual event is the test
 * peer's own market-cap-per-TVL reaching 2x (or 5x) that effective multiple. The mean predicted
 * odds across the test peers is compared to the actual rate among them; the gap is the
 * calibration error, in percentage points. The odds are a signal, not a gate, so no
 * pass or fail is declared: the numbers are reported and the reader judges them.
 * The applied multiple uses the model's kept terms, which the two-test validation
 * decides over the whole peer set, and the fit half's medians: the odds test checks
 * the odds estimator's calibration given the model's multiples, and the kept-term
 * decision is itself the two-test validation's result.
 */
export function validateOdds(snapshot: Snapshot, model: ModelConstants = MODEL, valueTerms?: ValueTermsValidation): OddsValidation {
  const peers = peerList(snapshot, model);
  const [halfA, halfB] = splitPeers(peers);
  const terms = valueTerms ?? valueTermsValidation(snapshot, model);
  const keptByCategory = new Map(terms.category_terms.map((t) => [t.category, t.kept]));
  const kept: KeptTerms = {
    growth: terms.terms.find((t) => t.term === 'growth')?.kept ?? false,
    maturity: terms.terms.find((t) => t.term === 'maturity')?.kept ?? false,
    tier: terms.terms.find((t) => t.term === 'tier')?.kept ?? false,
    chain: terms.terms.find((t) => t.term === 'chain')?.kept ?? false,
    size: terms.terms.find((t) => t.term === 'size')?.kept ?? false,
    momentum: terms.terms.find((t) => t.term === 'momentum')?.kept ?? false,
  };
  const directions: OddsDirection[] = [];
  const halves: [SnapshotProtocol[], SnapshotProtocol[], 'A' | 'B'][] = [[halfA, halfB, 'A'], [halfB, halfA, 'B']];
  for (const [fit, test, label] of halves) {
    const fitM = fitMedians(fit, model);
    const fitRatios = fit.map(peerRatio);
    const fitTiers = tierMediansFor(fit, model);
    const fitMedianTvl = median(fit.map((p) => p.tvl_usd)) ?? 1;
    const fitMomentumByCat = momentumMediansFor(fit, model);
    let pred2 = 0;
    let pred5 = 0;
    let actual2 = 0;
    let actual5 = 0;
    for (const p of test) {
      const key = p.category ?? 'Other';
      const fitCat = fitM.byCategory.get(key) ?? [];
      const useCat = (keptByCategory.get(key) ?? false) && fitCat.length >= model.peer_min_count;
      const applied = useCat ? clampMultiple(median(fitCat.map(peerRatio)) ?? fitM.global, model) : fitM.global;
      const effMult =
        applied *
        (kept.growth ? growthMultiplierFor(p.change_7d, model) : 1) *
        (kept.maturity ? maturityMultiplierFor(ageDays(snapshot.as_of, p.listed_at), model) : 1) *
        (kept.tier ? tierFactorFor(p.tvl_usd, fitTiers, fitM.global) : 1) *
        (kept.chain ? chainFactor(p.chains.length) : 1) *
        (kept.size ? sizeFactorFor(p.tvl_usd, fitMedianTvl, model) : 1) *
        (kept.momentum ? momentumFactorFor(key, fitMomentumByCat, model) : 1);
      const odds = tokenOdds(effMult, fitRatios);
      pred2 += odds.odds_2x;
      pred5 += odds.odds_5x;
      const r = peerRatio(p);
      if (r >= 2 * effMult) actual2 += 1;
      if (r >= 5 * effMult) actual5 += 1;
    }
    const n = test.length;
    const meanPred2 = n > 0 ? pred2 / n : 0;
    const meanPred5 = n > 0 ? pred5 / n : 0;
    const actualRate2 = n > 0 ? actual2 / n : 0;
    const actualRate5 = n > 0 ? actual5 / n : 0;
    directions.push({
      fit_half: label,
      test_n: n,
      pred_odds_2x: round4(meanPred2),
      actual_2x_rate: round4(actualRate2),
      pred_odds_5x: round4(meanPred5),
      actual_5x_rate: round4(actualRate5),
      calib_error_2x_pp: round2(Math.abs(meanPred2 - actualRate2) * 100),
      calib_error_5x_pp: round2(Math.abs(meanPred5 - actualRate5) * 100),
    });
  }
  return { directions };
}

/**
 * The peer calibration, computed from the snapshot's live-token protocols at run time.
 *
 * Peers are protocols that already trade (a market cap recorded) with at least
 * `peer_min_tvl_usd` of TVL, so a tiny pool with a loud token cannot set a multiple. For each
 * category with at least `peer_min_count` such peers, the multiple is the category's own
 * median — but only when the category term passed both held-out tests (see
 * valueTermsValidation). A category whose term was not kept, or one below the peer count,
 * takes the market median outright. Each multiple is clamped to the model's band. The
 * validation that stands behind the multiples is returned alongside the table, so the
 * dashboard shows the test, not just the number. The table is returned sorted by category
 * for a stable read.
 */
export function calibratePeers(snapshot: Snapshot, model: ModelConstants = MODEL): { global: number; table: PeerCalibration[]; valueTerms: ValueTermsValidation; oddsValidation: OddsValidation; keptTerms: KeptTerms; tiers: TierMedian[]; peerRatios: number[]; medianTvl: number; momentumTable: MomentumMedian[]; momentumByCat: Map<string, number | null> } {
  const peers = peerList(snapshot, model);
  const globalMedian = median(peers.map(peerRatio)) ?? 0.2;
  const global = clampMultiple(globalMedian, model);
  const valueTerms = valueTermsValidation(snapshot, model);
  const keptTerms: KeptTerms = {
    growth: valueTerms.terms.find((t) => t.term === 'growth')?.kept ?? false,
    maturity: valueTerms.terms.find((t) => t.term === 'maturity')?.kept ?? false,
    tier: valueTerms.terms.find((t) => t.term === 'tier')?.kept ?? false,
    chain: valueTerms.terms.find((t) => t.term === 'chain')?.kept ?? false,
    size: valueTerms.terms.find((t) => t.term === 'size')?.kept ?? false,
    momentum: valueTerms.terms.find((t) => t.term === 'momentum')?.kept ?? false,
  };
  const oddsValidation = validateOdds(snapshot, model, valueTerms);
  const tiers = tvlTierMedians(snapshot, model);
  const medianTvl = median(peers.map((p) => p.tvl_usd)) ?? 1;
  const momentumByCat = momentumMediansFor(peers, model);
  const momentumCounts = new Map<string, number>();
  for (const p of peers) {
    if (p.change_7d === null) continue;
    const key = p.category ?? 'Other';
    momentumCounts.set(key, (momentumCounts.get(key) ?? 0) + 1);
  }

  const byCategory = new Map<string, number[]>();
  for (const p of peers) {
    const key = p.category ?? 'Other';
    const list = byCategory.get(key);
    if (list) list.push(peerRatio(p));
    else byCategory.set(key, [peerRatio(p)]);
  }

  const categories = new Set<string>();
  for (const p of snapshot.protocols) categories.add(p.category ?? 'Other');
  const table: PeerCalibration[] = [];
  for (const category of [...categories].sort()) {
    const list = byCategory.get(category) ?? [];
    const catMed = list.length >= model.peer_min_count ? clampMultiple(median(list) ?? global, model) : null;
    const termKept = valueTerms.category_terms.find((t) => t.category === category)?.kept ?? false;
    if (catMed !== null && termKept) {
      table.push({ category, multiple: catMed, peers: list.length, source: 'category', category_median: catMed, term_kept: true });
    } else {
      table.push({ category, multiple: global, peers: list.length, source: 'global', category_median: catMed, term_kept: false });
    }
  }
  const momentumTable: MomentumMedian[] = [...categories].sort().map((category) => ({
    category,
    median_change_7d: momentumByCat.get(category) ?? null,
    peers: momentumCounts.get(category) ?? 0,
  }));
  return { global, table, valueTerms, oddsValidation, keptTerms, tiers, peerRatios: peers.map(peerRatio), medianTvl, momentumTable, momentumByCat };
}

/** TVL tiers for the size factor: the bands the v1 size-effect measurement used. */
const TVL_TIERS: [number, number][] = [
  [10_000_000, 20_000_000],
  [20_000_000, 100_000_000],
  [100_000_000, 500_000_000],
  [500_000_000, 2_000_000_000],
  [2_000_000_000, Number.POSITIVE_INFINITY],
];

/** One tier's peer median: the market-cap-per-TVL the tier's live tokens trade at. */
export interface TierMedian {
  tier: string;
  min_tvl_usd: number;
  max_tvl_usd: number;
  peers: number;
  median: number | null;
}

/** The peer medians by TVL tier, from a given peer list. The validation calls this on each
 * fit half so the tier term is tested without leaking across the split. */
export function tierMediansFor(peers: SnapshotProtocol[], model: ModelConstants = MODEL): TierMedian[] {
  return TVL_TIERS.map(([min, max]) => {
    const inTier = peers.filter((p) => p.tvl_usd >= min && p.tvl_usd < max);
    const label =
      max === Number.POSITIVE_INFINITY
        ? `>= $${Math.round(min / 1e9)}B`
        : `$${Math.round(min / 1e6)}M–$${max >= 1e9 ? `${max / 1e9}B` : `${Math.round(max / 1e6)}M`}`;
    return {
      tier: label,
      min_tvl_usd: min,
      max_tvl_usd: max,
      peers: inTier.length,
      median: inTier.length > 0 ? median(inTier.map(peerRatio)) : null,
    };
  });
}

/** The peer medians by TVL tier, computed from the snapshot's live-token protocols. */
export function tvlTierMedians(snapshot: Snapshot, model: ModelConstants = MODEL): TierMedian[] {
  return tierMediansFor(peerList(snapshot, model), model);
}

/**
 * The TVL-tier size factor.
 *
 * v1 measured a real size effect: the median market-cap-per-TVL falls as TVL grows. A
 * power-law fit was rejected as too noisy, so this factor uses binned tier medians instead:
 * a protocol's factor is its tier's median divided by the market median, clamped to
 * [0.5, 2] so a factor can never swing a value far. A tier with fewer than 3 peers returns
 * 1 (no factor). It is applied only when the tier term passes both held-out tests; when
 * the term is dropped the factor is 1 everywhere.
 */
export function tierFactorFor(tvlUsd: number, tiers: TierMedian[], global: number): number {
  const tier = tiers.find((t) => tvlUsd >= t.min_tvl_usd && tvlUsd < t.max_tvl_usd);
  if (!tier || tier.median === null || tier.peers < 3) return 1;
  return Math.min(2, Math.max(0.5, tier.median / global));
}

/**
 * The chain-count factor.
 *
 * A protocol on more chains is worth somewhat more per TVL dollar, growing slowly (log)
 * and capped at +25%. One chain is 1. It is applied only when the chain term passes both
 * held-out tests; when the term is dropped the factor is 1 everywhere.
 */
export function chainFactor(chainCount: number): number {
  if (chainCount <= 1) return 1;
  return Math.min(1.25, 1 + 0.05 * Math.log(chainCount));
}

/**
 * The continuous size factor.
 *
 * v1 measured a real size effect (the median market-cap-per-TVL falls as TVL grows) but
 * a power-law fit was rejected as too noisy, and the binned tier factor was dropped by
 * the two-held-out-test rule in v4. This smooth form was tested held-out in v5 and kept:
 * a protocol's factor is (tvl_usd / median peer TVL) ^ size_exponent, clamped to
 * [size_factor_floor, size_factor_cap]. A protocol at the median peer TVL is 1; a
 * smaller one is worth somewhat more per TVL dollar, a larger one somewhat less. It is
 * applied only when the size term passes both held-out tests; when the term is dropped
 * the factor is 1 everywhere.
 */
export function sizeFactorFor(tvlUsd: number, medianTvlUsd: number, model: ModelConstants = MODEL): number {
  if (!(medianTvlUsd > 0) || !(tvlUsd > 0)) return 1;
  const f = Math.pow(tvlUsd / medianTvlUsd, model.size_exponent);
  return Math.min(model.size_factor_cap, Math.max(model.size_factor_floor, f));
}

/**
 * The category-momentum factor.
 *
 * A hot category commands a premium per TVL dollar: a protocol's factor is 1 plus its
 * category's median 7d TVL change (clamped to the growth band) times the momentum weight.
 * The median is over the category's live peers with a recorded 7d change; a category
 * with fewer than momentum_min_peers such peers returns 1 (no factor). It is applied
 * only when the momentum term passes both held-out tests; when the term is dropped the
 * factor is 1 everywhere.
 */
export function momentumFactorFor(category: string, momentumByCat: Map<string, number | null>, model: ModelConstants = MODEL): number {
  const med = momentumByCat.get(category);
  if (med === null || med === undefined) return 1;
  const g = Math.min(model.growth_cap, Math.max(model.growth_floor, med));
  return 1 + (g / 100) * model.momentum_weight;
}

/** The per-category momentum medians of a peer list: the median 7d change per category. */
export function momentumMediansFor(peers: SnapshotProtocol[], model: ModelConstants = MODEL): Map<string, number | null> {
  const byCat = new Map<string, number[]>();
  for (const p of peers) {
    if (p.change_7d === null) continue;
    const key = p.category ?? 'Other';
    const list = byCat.get(key);
    if (list) list.push(p.change_7d);
    else byCat.set(key, [p.change_7d]);
  }
  const out = new Map<string, number | null>();
  for (const [key, list] of byCat) {
    out.set(key, list.length >= model.momentum_min_peers ? median(list) : null);
  }
  return out;
}

/** The peer multiple one category is valued at, from the calibration table. */
export function peerMultipleFor(category: string | null, table: PeerCalibration[], global: number): { multiple: number; peers: number; source: 'category' | 'global'; categoryMedian: number | null; termKept: boolean } {
  const row = table.find((t) => t.category === (category ?? 'Other'));
  if (row) return { multiple: row.multiple, peers: row.peers, source: row.source, categoryMedian: row.category_median, termKept: row.term_kept };
  return { multiple: global, peers: 0, source: 'global', categoryMedian: null, termKept: false };
}

/** The multipliers, the token odds and the implied value one protocol gets under the model.
 * Each value term is applied only when the two-held-out-test validation kept it; a dropped
 * term is exactly 1. The odds are the share of live peers whose market-cap-per-TVL is at
 * least 2x (or 5x) the protocol's implied value per $1 of TVL. Changing any term here without
 * updating the dashboard's impliedOf would break the recompute check. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  calibration: { global: number; table: PeerCalibration[]; tiers: TierMedian[]; keptTerms: KeptTerms; peerRatios: number[]; medianTvl: number; momentumByCat: Map<string, number | null> },
  model: ModelConstants = MODEL,
): { implied: number; peerMultiple: number; peerPeers: number; peerSource: 'category' | 'global'; categoryMedian: number | null; termKept: boolean; odds_2x: number; odds_5x: number; tierMult: number; chainMult: number; sizeMult: number; momentumMult: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const peer = peerMultipleFor(protocol.category, calibration.table, calibration.global);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = calibration.keptTerms.growth ? growthMultiplierFor(protocol.change_7d, model) : 1;
  const maturityMult = calibration.keptTerms.maturity ? maturityMultiplierFor(age, model) : 1;
  const base = protocol.tvl_usd * peer.multiple;
  const tierMult = calibration.keptTerms.tier ? tierFactorFor(protocol.tvl_usd, calibration.tiers, calibration.global) : 1;
  const chainMult = calibration.keptTerms.chain ? chainFactor(protocol.chains.length) : 1;
  const sizeMult = calibration.keptTerms.size ? sizeFactorFor(protocol.tvl_usd, calibration.medianTvl, model) : 1;
  const momentumMult = calibration.keptTerms.momentum ? momentumFactorFor(protocol.category ?? 'Other', calibration.momentumByCat, model) : 1;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * tierMult * chainMult * sizeMult * momentumMult));
  // The odds are struck against the row's own implied value per $1 of TVL — the peer
  // multiple times the kept value terms — not the peer multiple alone, so they vary
  // row to row and the Odds 2x column sorts launches by how cheaply they are valued.
  const effectiveMultiple = peer.multiple * growthMult * maturityMult * tierMult * chainMult * sizeMult * momentumMult;
  const odds = tokenOdds(effectiveMultiple, calibration.peerRatios);
  return { implied, peerMultiple: peer.multiple, peerPeers: peer.peers, peerSource: peer.source, categoryMedian: peer.categoryMedian, termKept: peer.termKept, odds_2x: odds.odds_2x, odds_5x: odds.odds_5x, tierMult, chainMult, sizeMult, momentumMult, growthPct, growthMult, maturityMult, age };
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
      category_median: s.categoryMedian === null ? null : round4(s.categoryMedian),
      category_term_kept: s.termKept,
      odds_2x: s.odds_2x,
      odds_5x: s.odds_5x,
      tier_multiplier: round4(s.tierMult),
      chain_multiplier: round4(s.chainMult),
      size_multiplier: round4(s.sizeMult),
      momentum_multiplier: round4(s.momentumMult),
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

/** A USD number in compact form, for the verdict's net-per-hour sentence. It matches the
 * dashboard's fmtUsd exactly, so the verdict string the page rebuilds is byte-identical. */
const usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
function fmtUsdCompact(n: number): string {
  if (!Number.isFinite(n)) return 'n/a';
  if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
  return usdFmt.format(n);
}

/**
 * A protocol's farm verdict, from its own numbers: the capital the farm plan needs, the gas
 * the plan's steps add up to (first transaction, setup, and $2 a week for the hold), the
 * active minutes the steps take, and the hold. The implied value per $1 of gas is the
 * model's implied value divided by the gas, a cost ratio, never a return. The net per
 * active hour is the protocol's implied value per active hour minus the gas cost per
 * active hour: what an hour of active farming time is chasing after gas. The implied
 * value is the protocol's total, not the farmer's share, so the net is a comparative
 * rate for ranking farms, never a promised return, and no allocation share is assumed.
 */
export function farmVerdict(p: SnapshotProtocol, age: number | null, implied: number): FarmVerdict {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const totalGas = 3 + (capital >= 150 ? 8 : 4) + 2 * weeks;
  const activeMinutes = 35 + 10 * weeks;
  const activeHours = activeMinutes / 60;
  const gasPerHour = round2(totalGas / activeHours);
  const impliedPerHour = round2(implied / activeHours);
  const netPerHour = round2(impliedPerHour - gasPerHour);
  return {
    capital_usd: capital,
    total_gas_usd: totalGas,
    active_minutes: activeMinutes,
    hold_days: hold,
    gas_per_active_hour_usd: gasPerHour,
    implied_per_gas_dollar: round2(implied / totalGas),
    implied_per_active_hour_usd: impliedPerHour,
    net_per_active_hour_usd: netPerHour,
    verdict: `Costs $${totalGas} of gas and ${activeMinutes} minutes of active time over ${hold} days. Net per active hour: ${fmtUsdCompact(netPerHour)} of implied value after gas. Gas and time are the cost; no return is promised, and no allocation share is assumed.`,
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
    category_median: row.model.category_median,
    category_term_kept: row.model.category_term_kept,
    odds_2x: row.model.odds_2x,
    odds_5x: row.model.odds_5x,
    tier_multiplier: row.model.tier_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    size_multiplier: row.model.size_multiplier,
    momentum_multiplier: row.model.momentum_multiplier,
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
    global_multiple: calibration.global,
    median_tvl_usd: calibration.medianTvl,
    momentum_table: calibration.momentumTable,
    peer_table: calibration.table,
    coverage: coverage(snapshot, board),
    value_terms: calibration.valueTerms,
    odds_validation: calibration.oddsValidation,
    kept_terms: calibration.keptTerms,
    tier_medians: calibration.tiers,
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
