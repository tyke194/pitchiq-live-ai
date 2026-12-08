// PitchIQ Live AI — Client 12-Factor Dixon-Coles + Elo + Monte Carlo Engine

const STYLE_LABELS = {
  high_press: 'High Press / Gegenpress',
  possession: 'Possession / Positional',
  low_block: 'Low Block / Counter',
  direct: 'Direct / Transition',
  balanced: 'Balanced / Hybrid'
};

// Tactical interaction matrix: [attStyle][defStyle] => { atkBoost, tempo, note }
// Modest realistic multipliers (-0.07 to +0.07 log-goal effect)
const TACTICAL_MATRIX = {
  high_press: {
    high_press: { atk: 0.04, tempo: 0.08, note: 'High-tempo pressing duel opens space in transition for both sides.' },
    possession: { atk: 0.055, tempo: 0.04, note: 'Aggressive press disrupts short build-up and creates high turnovers.' },
    low_block: { atk: -0.025, tempo: -0.03, note: 'High press finds fewer build-up traps against a compact deep block.' },
    direct: { atk: -0.04, tempo: 0.05, note: 'Direct long balls bypass the first pressing line quickly.' },
    balanced: { atk: 0.02, tempo: 0.02, note: 'Pressing intensity forces hurried clearances.' }
  },
  possession: {
    high_press: { atk: 0.015, tempo: 0.04, note: 'Beating the first press unlocks huge space behind the back line.' },
    possession: { atk: -0.015, tempo: -0.02, note: 'Technical midfield battle limits chaotic transition shots.' },
    low_block: { atk: -0.045, tempo: -0.06, note: 'Patient circulation faces crowded penalty box; corners rise.' },
    direct: { atk: 0.045, tempo: 0.0, note: 'Territory control pins direct opponent back and limits service.' },
    balanced: { atk: 0.025, tempo: -0.01, note: 'Possession tilts field position gradually.' }
  },
  low_block: {
    high_press: { atk: 0.06, tempo: 0.01, note: 'Counter-attacks punish space vacated behind the high defensive line.' },
    possession: { atk: 0.03, tempo: -0.04, note: 'Fast breaks threaten when possession side over-commits full-backs.' },
    low_block: { atk: -0.075, tempo: -0.10, note: 'Cagey stalemate risk: both sides reluctant to commit numbers.' },
    direct: { atk: -0.02, tempo: -0.03, note: 'Compact defense wins second balls and slows transitions.' },
    balanced: { atk: -0.01, tempo: -0.03, note: 'Selective counter-attacking threat.' }
  },
  direct: {
    high_press: { atk: 0.05, tempo: 0.05, note: 'Vertical balls exploit aggressive high line and bypassed press.' },
    possession: { atk: -0.02, tempo: 0.0, note: 'Limited share of ball demands clinical finishing on transitions.' },
    low_block: { atk: -0.015, tempo: -0.03, note: 'Aerial battles against deep defenders yield scraps & set pieces.' },
    direct: { atk: 0.03, tempo: 0.06, note: 'End-to-end vertical contest raises second-ball variance.' },
    balanced: { atk: 0.015, tempo: 0.02, note: 'Physical duels stretch midfield.' }
  },
  balanced: {
    high_press: { atk: 0.0, tempo: 0.02, note: 'Adaptable shape absorbs early pressing waves.' },
    possession: { atk: -0.01, tempo: -0.01, note: 'Pragmatic mid-block waits for selective counters.' },
    low_block: { atk: 0.01, tempo: -0.02, note: 'Mixed passing & crossing tests compact defense.' },
    direct: { atk: 0.01, tempo: 0.01, note: 'Organized rest-defense contains direct balls.' },
    balanced: { atk: 0.0, tempo: 0.0, note: 'Evenly matched tactical setups; execution decides.' }
  }
};

const WEATHER_PROFILES = {
  clear: { label: 'Clear / Mild', totalMult: 1.0, variance: 0.0, spBoost: 0.0, cornerMult: 1.0, rhoDelta: 0.0 },
  light_rain: { label: 'Light Rain (Slick Turf)', totalMult: 1.03, variance: 0.04, spBoost: 0.02, cornerMult: 1.04, rhoDelta: 0.0 },
  heavy_rain: { label: 'Heavy Rain / Waterlogged', totalMult: 0.87, variance: 0.14, spBoost: 0.06, cornerMult: 1.08, rhoDelta: -0.025 },
  windy: { label: 'High Gusting Wind', totalMult: 0.90, variance: 0.15, spBoost: 0.05, cornerMult: 1.06, rhoDelta: -0.02 },
  heat: { label: 'Extreme Heat & Humidity', totalMult: 0.92, variance: 0.06, spBoost: 0.01, cornerMult: 0.94, rhoDelta: -0.015 },
  snow: { label: 'Snow / Freezing Cold', totalMult: 0.84, variance: 0.18, spBoost: 0.07, cornerMult: 1.05, rhoDelta: -0.03 }
};

const PITCH_PROFILES = {
  grass: { label: 'Natural Grass (Good)', totalMult: 1.0, homeBoost: 0.0, variance: 0.0 },
  hybrid: { label: 'Fast Hybrid / Desso', totalMult: 1.03, homeBoost: 0.0, variance: -0.01 },
  turf: { label: 'Artificial 4G Turf', totalMult: 1.02, homeBoost: 0.065, variance: 0.05 },
  heavy: { label: 'Heavy / Bumpy Pitch', totalMult: 0.89, homeBoost: 0.04, variance: 0.11 }
};

const STAKES_PROFILES = {
  title: { label: 'Title Race / Must-Win', atk: 0.045, def: -0.015, card: 0.10, intensity: 1.0 },
  top4: { label: 'Top-4 / Continental Push', atk: 0.025, def: 0.0, card: 0.05, intensity: 0.85 },
  mid: { label: 'Safe Mid-Table', atk: 0.0, def: 0.015, card: -0.06, intensity: 0.65 },
  relegation: { label: 'Relegation Six-Pointer', atk: 0.02, def: -0.03, card: 0.18, intensity: 0.98 },
  dead: { label: 'Dead Rubber / Nothing to Play', atk: -0.045, def: 0.05, card: -0.18, intensity: 0.45 }
};

const WEIGHT_PRESETS = {
  balanced: {
    label: 'Balanced Quant',
    desc: 'Default calibrated weights across all 12 factors',
    wCore: 1.0, wForm: 1.0, wInjury: 1.0, wGkSp: 1.0, wTactics: 1.0,
    wVenue: 1.0, wFatigue: 1.0, wWeather: 1.0, wH2h: 1.0, wStakes: 1.0, wRef: 1.0,
    xgBlend: 0.65, eloWeight: 0.22, marketBlend: 0.20
  },
  xg_purist: {
    label: 'xG & Elo Purist',
    desc: 'Heavily discounts short-term form & small-sample H2H',
    wCore: 1.18, wForm: 0.45, wInjury: 1.05, wGkSp: 0.85, wTactics: 0.75,
    wVenue: 1.0, wFatigue: 0.85, wWeather: 0.8, wH2h: 0.25, wStakes: 0.65, wRef: 0.75,
    xgBlend: 0.85, eloWeight: 0.30, marketBlend: 0.10
  },
  momentum: {
    label: 'Form & Momentum',
    desc: 'Reacts faster to recent streaks, injuries & morale',
    wCore: 0.90, wForm: 1.55, wInjury: 1.25, wGkSp: 1.0, wTactics: 0.95,
    wVenue: 1.05, wFatigue: 1.25, wWeather: 1.0, wH2h: 1.35, wStakes: 1.25, wRef: 1.0,
    xgBlend: 0.40, eloWeight: 0.12, marketBlend: 0.10
  },
  tactical: {
    label: 'Tactical & Context',
    desc: 'Emphasizes playstyle matchups, fatigue, weather & stakes',
    wCore: 0.92, wForm: 0.85, wInjury: 1.20, wGkSp: 1.25, wTactics: 1.55,
    wVenue: 1.25, wFatigue: 1.30, wWeather: 1.35, wH2h: 0.75, wStakes: 1.35, wRef: 1.25,
    xgBlend: 0.68, eloWeight: 0.18, marketBlend: 0.0
  },
  market_hybrid: {
    label: 'Sharp Market Blend',
    desc: '50/50 blend with vig-free bookmaker closing efficiency',
    wCore: 1.0, wForm: 0.85, wInjury: 1.0, wGkSp: 0.95, wTactics: 0.95,
    wVenue: 1.0, wFatigue: 1.0, wWeather: 1.0, wH2h: 0.5, wStakes: 0.9, wRef: 1.0,
    xgBlend: 0.72, eloWeight: 0.25, marketBlend: 0.50
  }
};

const SAMPLE_JOURNAL = [
  { id: 's1', sample: true, date: '2026-11-22', league: 'EPL', home: 'Arsenal', away: 'Chelsea', pH: 0.56, pD: 0.24, pA: 0.20, xgH: 1.78, xgA: 0.98, pick: 'Home', pickOdds: 1.88, stake: 1.0, actualH: 2, actualA: 1, settled: true },
  { id: 's2', sample: true, date: '2026-11-24', league: 'LAL', home: 'Real Betis', away: 'Sevilla', pH: 0.46, pD: 0.28, pA: 0.26, xgH: 1.48, xgA: 1.08, pick: 'Home', pickOdds: 2.24, stake: 1.0, actualH: 0, actualA: 1, settled: true },
  { id: 's3', sample: true, date: '2026-11-28', league: 'CAF', home: 'Nkana FC', away: 'Zanaco FC', pH: 0.51, pD: 0.29, pA: 0.20, xgH: 1.24, xgA: 0.72, pick: 'Home', pickOdds: 2.12, stake: 1.0, actualH: 1, actualA: 1, settled: true },
  { id: 's4', sample: true, date: '2026-11-30', league: 'BUN', home: 'Dortmund', away: 'SC Freiburg', pH: 0.54, pD: 0.24, pA: 0.22, xgH: 1.84, xgA: 1.12, pick: 'Over 2.5', pickOdds: 1.78, stake: 1.0, actualH: 2, actualA: 2, settled: true },
  { id: 's5', sample: true, date: '2026-12-03', league: 'SER', home: 'Inter Milan', away: 'Atalanta', pH: 0.61, pD: 0.22, pA: 0.17, xgH: 2.02, xgA: 1.05, pick: 'Home', pickOdds: 1.72, stake: 1.0, actualH: 2, actualA: 0, settled: true },
  { id: 's6', sample: true, date: '2026-12-05', league: 'EPL', home: 'Liverpool', away: 'Newcastle', pH: 0.59, pD: 0.23, pA: 0.18, xgH: 1.90, xgA: 1.02, pick: 'BTTS Yes', pickOdds: 1.76, stake: 1.0, actualH: 1, actualA: 0, settled: true }
];

const CURRENCIES = {
  UNIT: { symbol: '', suffix: ' u', label: 'Units (u)', defaultBank: 100 },
  ZMW: { symbol: 'K', suffix: '', label: 'ZMW (K)', defaultBank: 1000 },
  USD: { symbol: '$', suffix: '', label: 'USD ($)', defaultBank: 500 },
  EUR: { symbol: '€', suffix: '', label: 'EUR (€)', defaultBank: 500 },
  GBP: { symbol: '£', suffix: '', label: 'GBP (£)', defaultBank: 500 }
};


// PitchIQ — Quantitative Football Probability Engine
// Models: Dixon-Coles Bivariate Poisson + Elo Hybrid + 12-Factor Log-Linear Attribution + Monte Carlo

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function poissonPMF(k, lam) {
  if (lam <= 0) return k === 0 ? 1 : 0;
  let p = Math.exp(-lam);
  for (let i = 1; i <= k; i++) {
    p *= lam / i;
  }
  return p;
}

function poissonOver(line, lam) {
  // line like 2.5 => P(X >= 3)
  const kMax = Math.floor(line);
  let cdf = 0;
  for (let k = 0; k <= kMax; k++) cdf += poissonPMF(k, lam);
  return clamp(1 - cdf, 0.001, 0.999);
}

// Overdispersed Poisson (Negative Binomial approx) for corners & cards
function negBinOver(line, mean, disp = 0.08) {
  if (mean <= 0.05) return 0.001;
  const r = 1 / Math.max(disp, 0.001);
  const p = r / (r + mean);
  const kMax = Math.floor(line);
  let pmf = Math.pow(p, r);
  let cdf = pmf;
  for (let k = 1; k <= kMax; k++) {
    pmf = pmf * ((k + r - 1) / k) * (1 - p);
    cdf += pmf;
  }
  return clamp(1 - cdf, 0.001, 0.999);
}

// Safe Dixon-Coles (1997) bivariate Poisson matrix
function buildDixonColesMatrix(lamH, lamA, rhoRaw = -0.085, maxGoals = 8) {
  const lh = clamp(lamH, 0.12, 5.5);
  const la = clamp(lamA, 0.12, 5.5);

  // Strict positivity bounds for tau(x, y)
  const lowerBound = Math.max(-0.92 / Math.max(lh, 0.2), -0.92 / Math.max(la, 0.2), -0.22);
  const upperBound = Math.min(0.92 / Math.max(lh * la, 0.2), 0.22);
  const rho = clamp(rhoRaw, lowerBound, upperBound);

  const pH = [];
  const pA = [];
  for (let i = 0; i <= maxGoals; i++) {
    pH.push(poissonPMF(i, lh));
    pA.push(poissonPMF(i, la));
  }

  const mat = [];
  let total = 0;
  for (let h = 0; h <= maxGoals; h++) {
    const row = [];
    for (let a = 0; a <= maxGoals; a++) {
      let tau = 1.0;
      if (h === 0 && a === 0) tau = 1 - lh * la * rho;
      else if (h === 1 && a === 0) tau = 1 + la * rho;
      else if (h === 0 && a === 1) tau = 1 + lh * rho;
      else if (h === 1 && a === 1) tau = 1 - rho;
      const val = Math.max(0, pH[h] * pA[a] * tau);
      row.push(val);
      total += val;
    }
    mat.push(row);
  }

  if (total > 0) {
    for (let h = 0; h <= maxGoals; h++) {
      for (let a = 0; a <= maxGoals; a++) {
        mat[h][a] /= total;
      }
    }
  }
  return { mat, rhoUsed: rho };
}

function summarize1X2(mat) {
  let pH = 0, pD = 0, pA = 0;
  const n = mat.length;
  for (let h = 0; h < n; h++) {
    for (let a = 0; a < n; a++) {
      if (h > a) pH += mat[h][a];
      else if (h === a) pD += mat[h][a];
      else pA += mat[h][a];
    }
  }
  const s = pH + pD + pA || 1;
  return { pH: pH / s, pD: pD / s, pA: pA / s };
}

function removeVig(oddsArr) {
  const valid = oddsArr.every(o => typeof o === 'number' && isFinite(o) && o > 1.01);
  if (!valid) return null;
  const impliedRaw = oddsArr.map(o => 1 / o);
  const sum = impliedRaw.reduce((a, b) => a + b, 0);
  const fairProbs = impliedRaw.map(p => p / sum);
  const fairOdds = fairProbs.map(p => 1 / Math.max(p, 0.0005));
  return {
    impliedRaw,
    overround: (sum - 1) * 100,
    fairProbs,
    fairOdds
  };
}

function formatOdds(dec, mode = 'decimal') {
  if (!isFinite(dec) || dec <= 1.001) return '1.01';
  const d = Math.min(dec, 999);
  if (mode === 'decimal') {
    return d >= 100 ? d.toFixed(0) : d >= 20 ? d.toFixed(1) : d.toFixed(2);
  }
  if (mode === 'american') {
    if (d >= 2.0) return '+' + Math.round((d - 1) * 100);
    return '-' + Math.round(100 / (d - 1));
  }
  // Fractional simplified approximation
  const frac = d - 1;
  const commonDens = [1, 2, 4, 5, 8, 10, 20];
  let bestN = Math.round(frac), bestD = 1, bestErr = 999;
  for (const den of commonDens) {
    const num = Math.max(1, Math.round(frac * den));
    const err = Math.abs(num / den - frac);
    if (err < bestErr) {
      bestErr = err;
      bestN = num;
      bestD = den;
    }
  }
  const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
  const g = gcd(bestN, bestD);
  return `${bestN / g}/${bestD / g}`;
}

function formScore(arr) {
  // Exponentially weighted last-5 (index 4 = most recent!)
  const weights = [0.11, 0.15, 0.19, 0.24, 0.31];
  let score = 0;
  for (let i = 0; i < 5; i++) {
    const r = arr[i] || 'D';
    const val = r === 'W' ? 1 : r === 'D' ? 0 : -1;
    score += val * weights[i];
  }
  return score; // -1 to +1
}

function h2hScore(arr) {
  // H = +1, D = 0, A = -1 (index 4 most recent)
  const weights = [0.12, 0.16, 0.20, 0.24, 0.28];
  let s = 0;
  for (let i = 0; i < 5; i++) {
    const r = arr[i] || 'D';
    s += (r === 'H' ? 1 : r === 'A' ? -1 : 0) * weights[i];
  }
  return s;
}

function kellyFraction(prob, decOdds, multiplier = 0.25, maxCap = 0.05) {
  const b = decOdds - 1;
  if (b <= 0) return 0;
  const f = (prob * decOdds - 1) / b;
  if (f <= 0) return 0;
  return clamp(f * multiplier, 0, maxCap);
}

// Compute log-linear expected goals deltas for every one of the 12 aspects
function computeMatchModel(state) {
  const league = state.leagueProfile || { id: 'all', name: 'Football', short: 'FTB', avgGoals: 1.38, homeAdv: 0.155, rho: -0.09, avgCorners: 9.6, avgCards: 4.3 };
  const w = state.weights;
  const H = state.home;
  const A = state.away;
  const ctx = state.ctx;
  const avgG = league.avgGoals;

  // Baseline log scoring rate per team
  const baseLog = Math.log(avgG);
  let logH = baseLog;
  let logA = baseLog;

  const impacts = [];
  function applyFactor(id, num, name, dLogH, dLogA, note = '', detail = '') {
    logH += dLogH;
    logA += dLogA;
    impacts.push({
      id, num, name,
      dLogH, dLogA,
      // Net tilt: positive favors Home, negative favors Away
      netTilt: dLogH - dLogA,
      totalShift: dLogH + dLogA,
      note,
      detail
    });
  }

  // ── 1. Core Attack/Defense, xG Regression & Elo ──────────────────────────
  const xgW = clamp(w.xgBlend, 0, 1);
  const gfBlendH = H.xg * xgW + H.gf * (1 - xgW);
  const gaBlendH = H.xga * xgW + H.ga * (1 - xgW);
  const gfBlendA = A.xg * xgW + A.gf * (1 - xgW);
  const gaBlendA = A.xga * xgW + A.ga * (1 - xgW);

  // Shrink slightly toward league average (Bayesian shrinkage prevents extreme ratios)
  const shrink = 0.16;
  const atkH = Math.log(((1 - shrink) * gfBlendH + shrink * avgG) / avgG);
  const defH = Math.log(((1 - shrink) * gaBlendH + shrink * avgG) / avgG);
  const atkA = Math.log(((1 - shrink) * gfBlendA + shrink * avgG) / avgG);
  const defA = Math.log(((1 - shrink) * gaBlendA + shrink * avgG) / avgG);

  // Underlying chance creation boost (Shots on target + Big chances vs baseline)
  const shotEdgeH = ((H.sot - 4.7) * 0.018) + ((H.bigChances - 2.3) * 0.025);
  const shotEdgeA = ((A.sot - 4.7) * 0.018) + ((A.bigChances - 2.3) * 0.025);

  // Elo gap contribution
  const eloDiff = H.elo - A.elo; // positive favors Home
  const eloAdj = clamp((eloDiff / 400) * 0.42 * w.eloWeight, -0.35, 0.35);

  const f1H = (atkH + defA + shotEdgeH + eloAdj) * w.wCore;
  const f1A = (atkA + defH + shotEdgeA - eloAdj) * w.wCore;
  const finishGapH = H.gf - H.xg;
  const finishGapA = A.gf - A.xg;
  let coreNote = `${H.name} Elo ${Math.round(H.elo)} vs ${A.name} ${Math.round(A.elo)} (${eloDiff >= 0 ? '+' : ''}${Math.round(eloDiff)})`;
  if (Math.abs(finishGapH) > 0.32 || Math.abs(finishGapA) > 0.32) {
    coreNote += ' · xG regression active';
  }
  applyFactor('core', '01', 'Core Strength, xG & Elo', f1H, f1A, coreNote);

  // ── 2. Recent Form & Momentum ────────────────────────────────────────────
  const fsH = formScore(H.form); // -1..+1
  const fsA = formScore(A.form);
  const momDiff = (fsH - fsA);
  const f2H = (fsH * 0.095 + H.venueSplit * 0.45 + momDiff * 0.025) * w.wForm;
  const f2A = (fsA * 0.095 + A.venueSplit * 0.45 - momDiff * 0.025) * w.wForm;
  applyFactor('form', '02', 'Recent Form & Splits', f2H, f2A,
    `L5 weighted: ${H.code} ${(fsH * 100).toFixed(0)} vs ${A.code} ${(fsA * 100).toFixed(0)}`);

  // ── 3. Squad Availability & Key Absences ─────────────────────────────────
  function injuryImpact(inj) {
    let atkDrop = 0, defLeak = 0;
    if (inj.striker) atkDrop += 0.145;
    if (inj.playmaker) atkDrop += 0.095;
    if (inj.cb) defLeak += 0.125;
    if (inj.gk) defLeak += 0.115;
    if (inj.returning) { atkDrop -= 0.04; defLeak -= 0.03; }
    // Depth drain beyond 2 regular squad injuries
    const depthExtra = Math.max(0, (inj.totalOut || 0) - 2) * 0.015;
    atkDrop += depthExtra;
    defLeak += depthExtra * 0.85;
    return { atkDrop, defLeak };
  }
  const injH = injuryImpact(H.inj);
  const injA = injuryImpact(A.inj);
  const f3H = (-injH.atkDrop + injA.defLeak) * w.wInjury;
  const f3A = (-injA.atkDrop + injH.defLeak) * w.wInjury;
  const hOutCnt = (H.inj.striker?1:0)+(H.inj.playmaker?1:0)+(H.inj.cb?1:0)+(H.inj.gk?1:0);
  const aOutCnt = (A.inj.striker?1:0)+(A.inj.playmaker?1:0)+(A.inj.cb?1:0)+(A.inj.gk?1:0);
  applyFactor('injury', '03', 'Injuries & Key Absences', f3H, f3A,
    `Key starters out: ${H.code} ${hOutCnt} · ${A.code} ${aOutCnt}`);

  // ── 4. Goalkeeper & Set-Piece Edge ───────────────────────────────────────
  // Opponent GK PSxG prevents our goals; our set-piece attack vs their SP defense
  const wp = WEATHER_PROFILES[ctx.weather] || WEATHER_PROFILES.clear;
  const spWeatherMult = 1 + wp.spBoost * 3.2;
  const gkOnH = -A.gkPsxg * 0.42;
  const gkOnA = -H.gkPsxg * 0.42;
  const spEdgeH = ((H.spAttack - A.spDefense) / 100) * 0.11 * spWeatherMult;
  const spEdgeA = ((A.spAttack - H.spDefense) / 100) * 0.11 * spWeatherMult;
  const f4H = (gkOnH + spEdgeH) * w.wGkSp;
  const f4A = (gkOnA + spEdgeA) * w.wGkSp;
  applyFactor('gksp', '04', 'Goalkeeper & Set Pieces', f4H, f4A,
    `SP edge: ${H.code} ${H.spAttack - A.spDefense >= 0 ? '+' : ''}${H.spAttack - A.spDefense} · GK Δ ${(H.gkPsxg - A.gkPsxg >= 0 ? '+' : '')}${(H.gkPsxg - A.gkPsxg).toFixed(2)}`);

  // ── 5. Tactical Style & Matchup Matrix ───────────────────────────────────
  const tacH = (TACTICAL_MATRIX[H.style] && TACTICAL_MATRIX[H.style][A.style]) || { atk: 0, tempo: 0, note: '' };
  const tacA = (TACTICAL_MATRIX[A.style] && TACTICAL_MATRIX[A.style][H.style]) || { atk: 0, tempo: 0, note: '' };
  // High defensive line vulnerability against counter/direct
  const lineVulnA = (A.lineHeight > 68 && (H.style === 'low_block' || H.style === 'direct')) ? (A.lineHeight - 68) * 0.0014 : 0;
  const lineVulnH = (H.lineHeight > 68 && (A.style === 'low_block' || A.style === 'direct')) ? (H.lineHeight - 68) * 0.0014 : 0;
  // Manager tactical edge & new-manager bounce
  const mgrDelta = ((H.managerRating - A.managerRating) / 100) * 0.085;
  const bounceH = H.newManager ? 0.055 : 0;
  const bounceA = A.newManager ? 0.055 : 0;
  const f5H = (tacH.atk + lineVulnA + mgrDelta + bounceH) * w.wTactics;
  const f5A = (tacA.atk + lineVulnH - mgrDelta + bounceA) * w.wTactics;
  applyFactor('tactics', '05', 'Tactical Style & Matchup', f5H, f5A,
    `${STYLE_LABELS[H.style].split(' ')[0]} vs ${STYLE_LABELS[A.style].split(' ')[0]}`, tacH.note);

  // ── 6. Venue, Home Advantage, Altitude & Travel ──────────────────────────
  const pp = PITCH_PROFILES[ctx.pitch] || PITCH_PROFILES.grass;
  let f6H = 0, f6A = 0;
  if (!ctx.neutralVenue) {
    const crowdFactor = 0.55 + (ctx.crowd / 100) * 0.72; // 0.55 to 1.27
    const hAdv = league.homeAdv * crowdFactor + pp.homeBoost;
    const altDiff = Math.max(0, ctx.altitude - (A.altitude || 100));
    const altPenaltyA = altDiff > 800 ? clamp((altDiff - 800) / 2500 * 0.09, 0, 0.11) : 0;
    const travelPenaltyA = ctx.travelKm > 500 ? clamp((ctx.travelKm - 500) / 5000 * 0.065, 0, 0.08) : 0;
    f6H = (hAdv * 0.62 + (altPenaltyA + travelPenaltyA) * 0.45) * w.wVenue;
    f6A = (-hAdv * 0.52 - (altPenaltyA + travelPenaltyA) * 0.65) * w.wVenue;
  }
  f6H += Math.log(pp.totalMult) * 0.5 * w.wVenue;
  f6A += Math.log(pp.totalMult) * 0.5 * w.wVenue;
  applyFactor('venue', '06', 'Venue, Crowd & Travel', f6H, f6A,
    ctx.neutralVenue ? 'Neutral venue (no home edge)' : `Crowd ${ctx.crowd}% · Travel ${ctx.travelKm} km`);

  // ── 7. Fatigue, Rest Days & Schedule Congestion ──────────────────────────
  function fatiguePenalty(fat) {
    let pen = 0;
    if (fat.restDays <= 2) pen += 0.11;
    else if (fat.restDays === 3) pen += 0.055;
    else if (fat.restDays === 4) pen += 0.015;
    else if (fat.restDays >= 9) pen += 0.01; // tiny rust factor
    pen += Math.max(0, fat.games14d - 3) * 0.025;
    if (fat.extraTime) pen += 0.048;
    if (fat.rotationRisk) pen += 0.075;
    return pen;
  }
  const fpH = fatiguePenalty(H.fat);
  const fpA = fatiguePenalty(A.fat);
  // Fatigue reduces own attack slightly and leaks goals late
  const f7H = (-fpH * 0.72 + fpA * 0.52) * w.wFatigue;
  const f7A = (-fpA * 0.72 + fpH * 0.52) * w.wFatigue;
  applyFactor('fatigue', '07', 'Fatigue & Schedule Load', f7H, f7A,
    `Rest: ${H.code} ${H.fat.restDays}d vs ${A.code} ${A.fat.restDays}d`);

  // ── 8. Weather & Environmental Conditions ────────────────────────────────
  const tempPen = ctx.tempC > 30 ? -(ctx.tempC - 30) * 0.011 : ctx.tempC < 2 ? -(2 - ctx.tempC) * 0.008 : 0;
  const windPen = ctx.windKmh > 25 ? -(ctx.windKmh - 25) * 0.003 : 0;
  const wLog = (Math.log(wp.totalMult) + tempPen + windPen) * w.wWeather;
  // Harsh weather slightly hurts pure possession / technical favorites vs direct underdog
  const favCompress = (wp.variance > 0.08 && Math.abs(eloDiff) > 80) ? -Math.sign(eloDiff) * wp.variance * 0.18 : 0;
  const f8H = wLog * 0.5 + favCompress * w.wWeather;
  const f8A = wLog * 0.5 - favCompress * w.wWeather;
  applyFactor('weather', '08', 'Weather & Conditions', f8H, f8A,
    `${wp.label} · ${ctx.tempC}°C · ${ctx.windKmh} km/h`);

  // ── 9. Head-to-Head & Psychological History (Small capped weight!) ───────
  const hs = h2hScore(ctx.h2h); // -1..+1
  const h2hGoalTilt = clamp((ctx.h2hAvgGoals - avgG * 2) * 0.032, -0.07, 0.07);
  const f9H = (hs * 0.052 + h2hGoalTilt * 0.5 + ctx.psychEdge * 0.04) * w.wH2h;
  const f9A = (-hs * 0.052 + h2hGoalTilt * 0.5 - ctx.psychEdge * 0.04) * w.wH2h;
  applyFactor('h2h', '09', 'Head-to-Head History', f9H, f9A,
    `Capped anti-overfit weight · Avg ${ctx.h2hAvgGoals.toFixed(1)} g/m`);

  // ── 10. Match Context, Stakes, Derby & Aggregate Leg ─────────────────────
  const stH = STAKES_PROFILES[H.stakes] || STAKES_PROFILES.mid;
  const stA = STAKES_PROFILES[A.stakes] || STAKES_PROFILES.mid;
  let legH = 0, legA = 0, compTotal = 0;
  if (ctx.compType === 'knockout_1') compTotal = -0.045;
  else if (ctx.compType === 'knockout_2') {
    if (ctx.aggDiff < 0) { legH += 0.11; legA += 0.05; } // Home chasing => open game
    else if (ctx.aggDiff > 0) { legA += 0.11; legH += 0.05; } // Away chasing
    else compTotal = -0.03;
  } else if (ctx.compType === 'friendly') {
    compTotal = 0.08;
  }
  const derbyTight = ctx.derby ? -0.035 : 0;
  const f10H = (stH.atk + stA.def + legH + (compTotal + derbyTight) * 0.5) * w.wStakes;
  const f10A = (stA.atk + stH.def + legA + (compTotal + derbyTight) * 0.5) * w.wStakes;
  applyFactor('stakes', '10', 'Stakes, Derby & Leg', f10H, f10A,
    ctx.derby ? 'Rivalry derby intensity' : `${ctx.compType.replace('_', ' ')}`);

  // ── 11. Referee & Discipline Profile ─────────────────────────────────────
  // Strict penalty-prone refs add small expected penalty goals based on penalty box threat
  const penRateDelta = (ctx.refPenRate - 0.28); // league avg ~0.28 pens/game
  const f11H = (penRateDelta * (H.penThreat / 60) * 0.18 + (ctx.refRedRate - 0.16) * ((A.foulRate - H.foulRate) / 100) * 0.12) * w.wRef;
  const f11A = (penRateDelta * (A.penThreat / 60) * 0.18 + (ctx.refRedRate - 0.16) * ((H.foulRate - A.foulRate) / 100) * 0.12) * w.wRef;
  applyFactor('ref', '11', 'Referee & Discipline', f11H, f11A,
    `Avg ${ctx.refYellows.toFixed(1)} YC · ${ctx.refPenRate.toFixed(2)} pen/m`);

  // ── Pure Fundamental Expected Goals ──────────────────────────────────────
  const rawLamH = clamp(Math.exp(logH), 0.18, 4.8);
  const rawLamA = clamp(Math.exp(logA), 0.18, 4.8);

  // Dynamic Dixon-Coles rho (tighter in derbies, low-blocks, harsh weather, knockouts)
  let rhoTarget = league.rho + wp.rhoDelta;
  if (ctx.derby) rhoTarget -= 0.025;
  if (H.style === 'low_block' && A.style === 'low_block') rhoTarget -= 0.03;
  if (ctx.compType === 'knockout_1') rhoTarget -= 0.02;

  const rawDC = buildDixonColesMatrix(rawLamH, rawLamA, rhoTarget, 8);
  const raw1X2 = summarize1X2(rawDC.mat);

  // ── 12. Market Odds & Sharp Line Calibration ─────────────────────────────
  const mkt1X2 = removeVig([state.odds.h, state.odds.d, state.odds.a]);
  const mktOU25 = removeVig([state.odds.o25, state.odds.u25]);
  const mktBTTS = removeVig([state.odds.bttsY, state.odds.bttsN]);

  let lamH = rawLamH;
  let lamA = rawLamA;
  let mktTiltLog = 0;
  let disagreement = 0;

  if (mkt1X2) {
    disagreement = (
      Math.abs(raw1X2.pH - mkt1X2.fairProbs[0]) +
      Math.abs(raw1X2.pD - mkt1X2.fairProbs[1]) +
      Math.abs(raw1X2.pA - mkt1X2.fairProbs[2])
    ) / 2;

    // Approximate log-ratio shift needed to align xG gently toward sharp market odds
    const steam = clamp(ctx.steamMove || 0, -0.12, 0.12); // + favors Home, - favors Away
    if (w.marketBlend > 0.001) {
      const targetRatio = Math.log(Math.max(mkt1X2.fairProbs[0], 0.04) / Math.max(mkt1X2.fairProbs[2], 0.04));
      const modelRatio = Math.log(Math.max(raw1X2.pH, 0.04) / Math.max(raw1X2.pA, 0.04));
      // Empirically ~0.42 log-goal difference shift per 1.0 log-odds ratio shift
      mktTiltLog = clamp((targetRatio - modelRatio) * 0.36 * w.marketBlend, -0.45, 0.45) + steam * w.marketBlend;
      lamH = clamp(rawLamH * Math.exp(mktTiltLog * 0.5), 0.18, 4.8);
      lamA = clamp(rawLamA * Math.exp(-mktTiltLog * 0.5), 0.18, 4.8);
    }
    impacts.push({
      id: 'market', num: '12', name: 'Market & Line Steam',
      dLogH: mktTiltLog * 0.5, dLogA: -mktTiltLog * 0.5,
      netTilt: mktTiltLog, totalShift: 0,
      note: w.marketBlend > 0 ? `${Math.round(w.marketBlend * 100)}% blend · Vig ${mkt1X2.overround.toFixed(1)}%` : `0% blend (Pure Model) · Vig ${mkt1X2.overround.toFixed(1)}%`
    });
  } else {
    impacts.push({
      id: 'market', num: '12', name: 'Market & Line Steam',
      dLogH: 0, dLogA: 0, netTilt: 0, totalShift: 0,
      note: 'Enter valid odds (>1.01) to compare'
    });
  }

  // Final Dixon-Coles Scoreline Matrix
  const dc = buildDixonColesMatrix(lamH, lamA, rhoTarget, 8);
  const mat = dc.mat;
  const maxG = mat.length - 1;

  // Approximate single-factor probability impact ΔP(HomeWin) by fast finite diff
  const probs = summarize1X2(mat);
  for (const imp of impacts) {
    if (Math.abs(imp.dLogH) < 1e-5 && Math.abs(imp.dLogA) < 1e-5) {
      imp.dpH = 0; imp.dpA = 0; imp.dpNet = 0;
      continue;
    }
    const testLH = clamp(lamH * Math.exp(-imp.dLogH), 0.15, 5.0);
    const testLA = clamp(lamA * Math.exp(-imp.dLogA), 0.15, 5.0);
    const withoutP = summarize1X2(buildDixonColesMatrix(testLH, testLA, rhoTarget, 6).mat);
    imp.dpH = (probs.pH - withoutP.pH) * 100;
    imp.dpA = (probs.pA - withoutP.pA) * 100;
    imp.dpNet = ((probs.pH - probs.pA) - (withoutP.pH - withoutP.pA)) * 50; // percentage points tilt
  }

  // ── Full Coherent Markets from Scoreline Matrix ──────────────────────────
  let bttsYes = 0, csH = 0, csA = 0, wtnH = 0, wtnA = 0;
  const overLines = [0.5, 1.5, 2.5, 3.5, 4.5];
  const overProbs = {};
  overLines.forEach(l => overProbs[l] = 0);

  const teamOverH = { 0.5: 0, 1.5: 0, 2.5: 0 };
  const teamOverA = { 0.5: 0, 1.5: 0, 2.5: 0 };
  const homeGoalDist = [0, 0, 0, 0, 0, 0]; // 0,1,2,3,4,5+
  const awayGoalDist = [0, 0, 0, 0, 0, 0];

  const ahLines = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5];
  const ahHome = {};
  ahLines.forEach(l => ahHome[l] = 0);

  const scorelines = [];
  for (let h = 0; h <= maxG; h++) {
    for (let a = 0; a <= maxG; a++) {
      const p = mat[h][a];
      scorelines.push({ h, a, p });
      homeGoalDist[Math.min(h, 5)] += p;
      awayGoalDist[Math.min(a, 5)] += p;
      if (h > 0 && a > 0) bttsYes += p;
      if (a === 0) csH += p;
      if (h === 0) csA += p;
      if (h > 0 && a === 0) wtnH += p;
      if (a > 0 && h === 0) wtnA += p;
      for (const l of overLines) if (h + a > l) overProbs[l] += p;
      for (const l of [0.5, 1.5, 2.5]) {
        if (h > l) teamOverH[l] += p;
        if (a > l) teamOverA[l] += p;
      }
      for (const l of ahLines) if (h + l > a) ahHome[l] += p;
    }
  }
  scorelines.sort((x, y) => y.p - x.p);

  const nonDraw = probs.pH + probs.pA || 1;
  const dnbH = probs.pH / nonDraw;
  const dnbA = probs.pA / nonDraw;

  // ── Half-Time / Full-Time Coherent Matrix ────────────────────────────────
  let fhShare = 0.44;
  if (H.style === 'high_press' || A.style === 'high_press') fhShare += 0.025;
  if (ctx.derby || (H.style === 'low_block' && A.style === 'low_block')) fhShare -= 0.03;
  const m1 = buildDixonColesMatrix(lamH * fhShare, lamA * fhShare, rhoTarget * 0.7, 5).mat;
  const m2 = buildDixonColesMatrix(lamH * (1 - fhShare), lamA * (1 - fhShare), rhoTarget * 0.7, 5).mat;
  const htft = { HH: 0, HD: 0, HA: 0, DH: 0, DD: 0, DA: 0, AH: 0, AD: 0, AA: 0 };
  let htH = 0, htD = 0, htA = 0;
  for (let h1 = 0; h1 <= 5; h1++) {
    for (let a1 = 0; a1 <= 5; a1++) {
      const p1 = m1[h1][a1];
      const r1 = h1 > a1 ? 'H' : h1 === a1 ? 'D' : 'A';
      if (r1 === 'H') htH += p1; else if (r1 === 'D') htD += p1; else htA += p1;
      for (let h2 = 0; h2 <= 5; h2++) {
        for (let a2 = 0; a2 <= 5; a2++) {
          const p2 = m2[h2][a2];
          const hf = h1 + h2, af = a1 + a2;
          const rf = hf > af ? 'H' : hf === af ? 'D' : 'A';
          htft[r1 + rf] += p1 * p2;
        }
      }
    }
  }

  // ── Secondary Props: Corners, Cards, Red Card, Penalty ───────────────────
  const wingFactor = ((H.wingPlay + A.wingPlay) / 130);
  const lowBlockCornerBoost = (H.style === 'possession' && A.style === 'low_block') || (A.style === 'possession' && H.style === 'low_block') ? 1.09 : 1.0;
  const shotFactor = clamp((H.sot + A.sot) / 9.8, 0.72, 1.32);
  const expCorners = clamp(league.avgCorners * (0.55 + 0.45 * wingFactor) * (0.7 + 0.3 * shotFactor) * wp.cornerMult * lowBlockCornerBoost, 5.5, 15.5);
  const shareCH = clamp(0.5 + (H.wingPlay - A.wingPlay) * 0.0028 + (lamH - lamA) * 0.07 + (ctx.neutralVenue ? 0 : 0.04), 0.25, 0.75);
  const expCornersH = expCorners * shareCH;
  const expCornersA = expCorners * (1 - shareCH);

  const refStrictMult = ctx.refYellows / Math.max(league.avgCards, 2.5);
  const foulMult = ((H.foulRate + A.foulRate) / 104);
  const stakesCardMult = 1 + (stH.card + stA.card) * 0.55 + (ctx.derby ? 0.26 : 0) + (ctx.compType === 'friendly' ? -0.45 : 0);
  const expYellows = clamp(league.avgCards * (0.4 + 0.6 * refStrictMult) * (0.55 + 0.45 * foulMult) * stakesCardMult, 1.2, 8.8);
  const redRateAdj = clamp(ctx.refRedRate * foulMult * (ctx.derby ? 1.48 : 1.0) * (ctx.compType === 'friendly' ? 0.35 : 1.0), 0.02, 0.65);
  const redCardProb = 1 - Math.exp(-redRateAdj);
  const penRateAdj = clamp(ctx.refPenRate * ((H.penThreat + A.penThreat) / 120) * (ctx.weather === 'heavy_rain' ? 1.14 : 1.0), 0.05, 0.72);
  const penaltyProb = 1 - Math.exp(-penRateAdj);

  // ── Confidence & Uncertainty Sigma ───────────────────────────────────────
  let uncertainty = 0.13; // baseline irreducible football uncertainty in log-xG
  if (!ctx.lineupsConfirmed) uncertainty += 0.055;
  uncertainty += wp.variance * 0.42;
  uncertainty += pp.variance * 0.25;
  if (ctx.derby) uncertainty += 0.03;
  if (ctx.compType === 'friendly') uncertainty += 0.08;
  if (ctx.compType === 'knockout_2') uncertainty += 0.025;
  if (H.newManager || A.newManager) uncertainty += 0.03;
  if (H.fat.rotationRisk || A.fat.rotationRisk) uncertainty += 0.035;
  uncertainty += disagreement * 0.22;
  uncertainty = clamp(uncertainty, 0.10, 0.38);

  const confidenceScore = Math.round(clamp(92 - (uncertainty - 0.10) * 195, 28, 90));
  const confLabel = confidenceScore >= 72 ? 'High Clarity' : confidenceScore >= 54 ? 'Moderate Variance' : 'High Chaos Risk';

  // ── 6-Axis Radar Scores (0-100) ──────────────────────────────────────────
  const radarH = [
    clamp(Math.round((gfBlendH / (avgG * 1.9)) * 78 + (H.bigChances / 4.2) * 22), 15, 98),
    clamp(Math.round((1 - gaBlendH / (avgG * 2.15)) * 82 + (H.gkPsxg + 0.25) * 35), 15, 98),
    clamp(Math.round(52 + fsH * 42), 10, 98),
    clamp(Math.round(95 - (injH.atkDrop + injH.defLeak) * 165), 18, 98),
    clamp(Math.round((H.spAttack * 0.55 + H.spDefense * 0.45)), 20, 98),
    clamp(Math.round(52 + (f6H + f7H + f10H) * 145), 15, 98)
  ];
  const radarA = [
    clamp(Math.round((gfBlendA / (avgG * 1.9)) * 78 + (A.bigChances / 4.2) * 22), 15, 98),
    clamp(Math.round((1 - gaBlendA / (avgG * 2.15)) * 82 + (A.gkPsxg + 0.25) * 35), 15, 98),
    clamp(Math.round(52 + fsA * 42), 10, 98),
    clamp(Math.round(95 - (injA.atkDrop + injA.defLeak) * 165), 18, 98),
    clamp(Math.round((A.spAttack * 0.55 + A.spDefense * 0.45)), 20, 98),
    clamp(Math.round(52 + (f6A + f7A + f10A) * 145), 15, 98)
  ];

  // ── Value Bet & EV Table ─────────────────────────────────────────────────
  const valueRows = [];
  function addValRow(market, selection, modelP, bookOdds, fairMktP) {
    if (!isFinite(bookOdds) || bookOdds <= 1.01) return;
    const rawImplied = 1 / bookOdds;
    const edgePct = (modelP - rawImplied) * 100;
    const fairEdgePct = fairMktP ? (modelP - fairMktP) * 100 : edgePct;
    const evPct = (modelP * bookOdds - 1) * 100;
    const qKelly = kellyFraction(modelP, bookOdds, state.kellyMult, 0.05) * 100;
    valueRows.push({
      market, selection, modelP, fairOdds: 1 / Math.max(modelP, 0.001),
      bookOdds, rawImplied, fairMktP, edgePct, fairEdgePct, evPct, qKelly
    });
  }
  addValRow('1X2', `${H.name} (1)`, probs.pH, state.odds.h, mkt1X2 ? mkt1X2.fairProbs[0] : null);
  addValRow('1X2', 'Draw (X)', probs.pD, state.odds.d, mkt1X2 ? mkt1X2.fairProbs[1] : null);
  addValRow('1X2', `${A.name} (2)`, probs.pA, state.odds.a, mkt1X2 ? mkt1X2.fairProbs[2] : null);
  addValRow('Goals', 'Over 2.5', overProbs[2.5], state.odds.o25, mktOU25 ? mktOU25.fairProbs[0] : null);
  addValRow('Goals', 'Under 2.5', 1 - overProbs[2.5], state.odds.u25, mktOU25 ? mktOU25.fairProbs[1] : null);
  addValRow('BTTS', 'Yes', bttsYes, state.odds.bttsY, mktBTTS ? mktBTTS.fairProbs[0] : null);
  addValRow('BTTS', 'No', 1 - bttsYes, state.odds.bttsN, mktBTTS ? mktBTTS.fairProbs[1] : null);

  // ── Natural-Language Analytical Insights ─────────────────────────────────
  const insights = [];
  const sortedImp = [...impacts].sort((a, b) => Math.abs(b.dpNet) - Math.abs(a.dpNet));
  for (let i = 0; i < Math.min(3, sortedImp.length); i++) {
    const it = sortedImp[i];
    if (Math.abs(it.dpNet) < 0.6) continue;
    const side = it.dpNet > 0 ? 'h' : 'a';
    const who = it.dpNet > 0 ? H.name : A.name;
    insights.push({
      type: side,
      tag: `${it.dpNet > 0 ? '+' : ''}${it.dpNet.toFixed(1)}pt`,
      text: `<strong>${it.name}</strong> leans toward <strong>${who}</strong> (${it.note}).`
    });
  }
  if (tacH.note && H.style !== A.style) {
    insights.push({ type: 'n', tag: 'TACTICS', text: `<strong>${STYLE_LABELS[H.style].split(' ')[0]} vs ${STYLE_LABELS[A.style].split(' ')[0]}:</strong> ${tacH.note}` });
  }
  if (Math.abs(finishGapH) > 0.35) {
    insights.push({
      type: 'n', tag: 'xG REG',
      text: `${H.name} is ${finishGapH > 0 ? 'overperforming' : 'underperforming'} xG by <strong>${Math.abs(finishGapH).toFixed(2)} g/m</strong>; model blends ${Math.round(xgW * 100)}% xG to guard against finishing regression.`
    });
  }
  if (disagreement > 0.09 && mkt1X2) {
    insights.push({
      type: 'r', tag: 'CAUTION',
      text: `Pure model diverges from bookmaker fair odds by <strong>${(disagreement * 100).toFixed(1)}%</strong>. Double-check latest lineups, hidden injuries, or motivation before trusting raw edges.`
    });
  }
  if (!ctx.lineupsConfirmed) {
    insights.push({
      type: 'r', tag: 'LINEUPS',
      text: `Starting XIs are marked <strong>unconfirmed</strong> — widening simulation confidence intervals. Re-run 45–60 min before kickoff once lineups drop.`
    });
  }

  return {
    league,
    home: H,
    away: A,
    rawLamH, rawLamA, raw1X2,
    lamH, lamA,
    totalXg: lamH + lamA,
    rhoUsed: dc.rhoUsed,
    mat,
    probs,
    doubleChance: { '1X': probs.pH + probs.pD, 'X2': probs.pD + probs.pA, '12': probs.pH + probs.pA },
    dnb: { h: dnbH, a: dnbA },
    overProbs,
    teamOverH,
    teamOverA,
    homeGoalDist,
    awayGoalDist,
    bttsYes,
    bttsNo: 1 - bttsYes,
    cleanSheet: { h: csH, a: csA },
    winToNil: { h: wtnH, a: wtnA },
    ahHome,
    scorelines,
    ht: { h: htH, d: htD, a: htA },
    htft,
    props: {
      expCorners, expCornersH, expCornersA,
      cornersOver: {
        7.5: negBinOver(7.5, expCorners, 0.06),
        8.5: negBinOver(8.5, expCorners, 0.06),
        9.5: negBinOver(9.5, expCorners, 0.06),
        10.5: negBinOver(10.5, expCorners, 0.06),
        11.5: negBinOver(11.5, expCorners, 0.06)
      },
      expYellows,
      yellowsOver: {
        2.5: negBinOver(2.5, expYellows, 0.09),
        3.5: negBinOver(3.5, expYellows, 0.09),
        4.5: negBinOver(4.5, expYellows, 0.09),
        5.5: negBinOver(5.5, expYellows, 0.09)
      },
      redCardProb,
      penaltyProb
    },
    mkt1X2, mktOU25, mktBTTS,
    disagreement,
    uncertainty,
    confidenceScore,
    confLabel,
    impacts,
    radarH,
    radarA,
    valueRows,
    insights
  };
}

// Fast Box-Muller Gaussian + Knuth Poisson sampler for 10,000-match Monte Carlo
function randNormal() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function samplePoisson(lam) {
  const L = Math.exp(-clamp(lam, 0.01, 12));
  let k = 0, p = 1;
  do {
    k++;
    p *= Math.random();
  } while (p > L && k < 18);
  return k - 1;
}

function runMonteCarlo(model, n = 10000) {
  let wH = 0, wD = 0, wA = 0, o25 = 0, btts = 0, redCount = 0;
  const scoreMap = {};
  const sig = model.uncertainty;
  const redHalfP = model.props.redCardProb * 0.5;

  // Also sample 60 parameter scenarios to produce epistemic 90% confidence intervals
  const scenH = [], scenD = [], scenA = [];
  for (let s = 0; s < 60; s++) {
    const zH = randNormal() * sig * 0.65;
    const zA = randNormal() * sig * 0.65;
    const sh = clamp(model.lamH * Math.exp(zH), 0.15, 5.2);
    const sa = clamp(model.lamA * Math.exp(zA), 0.15, 5.2);
    const p = summarize1X2(buildDixonColesMatrix(sh, sa, model.rhoUsed, 6).mat);
    scenH.push(p.pH); scenD.push(p.pD); scenA.push(p.pA);
  }
  scenH.sort((a, b) => a - b);
  scenD.sort((a, b) => a - b);
  scenA.sort((a, b) => a - b);

  for (let i = 0; i < n; i++) {
    // Small random game-day noise + stochastic red-card shock
    const noiseH = Math.exp(randNormal() * sig * 0.35 - 0.5 * Math.pow(sig * 0.35, 2));
    const noiseA = Math.exp(randNormal() * sig * 0.35 - 0.5 * Math.pow(sig * 0.35, 2));
    let lh = model.lamH * noiseH;
    let la = model.lamA * noiseA;

    const rRoll = Math.random();
    if (rRoll < redHalfP) {
      redCount++;
      const fracLeft = Math.random(); // time remaining after red card
      lh *= (1 - 0.28 * fracLeft);
      la *= (1 + 0.38 * fracLeft);
    } else if (rRoll < redHalfP * 2) {
      redCount++;
      const fracLeft = Math.random();
      la *= (1 - 0.28 * fracLeft);
      lh *= (1 + 0.38 * fracLeft);
    }

    const gh = samplePoisson(lh);
    const ga = samplePoisson(la);
    if (gh > ga) wH++;
    else if (gh === ga) wD++;
    else wA++;
    if (gh + ga > 2) o25++;
    if (gh > 0 && ga > 0) btts++;
    const key = `${Math.min(gh, 6)}-${Math.min(ga, 6)}`;
    scoreMap[key] = (scoreMap[key] || 0) + 1;
  }

  let topKey = '1-1', topCnt = 0;
  for (const [k, c] of Object.entries(scoreMap)) {
    if (c > topCnt) { topCnt = c; topKey = k; }
  }

  return {
    n,
    pH: wH / n,
    pD: wD / n,
    pA: wA / n,
    o25: o25 / n,
    btts: btts / n,
    redPct: redCount / n,
    topScore: topKey,
    topScorePct: topCnt / n,
    ciH: [scenH[5], scenH[54]],
    ciD: [scenD[5], scenD[54]],
    ciA: [scenA[5], scenA[54]]
  };
}

function simulateSingleMatch(model) {
  const events = [];
  let gH = 0, gA = 0, xgH = 0, xgA = 0, ycH = 0, ycA = 0, rcH = 0, rcA = 0;
  let rateH = model.lamH / 92;
  let rateA = model.lamA / 92;
  const ycRateH = (model.props.expYellows * (model.home.foulRate / (model.home.foulRate + model.away.foulRate))) / 92;
  const ycRateA = (model.props.expYellows * (model.away.foulRate / (model.home.foulRate + model.away.foulRate))) / 92;
  const rcRateH = (model.props.redCardProb * 0.48) / 92;
  const rcRateA = (model.props.redCardProb * 0.52) / 92;
  const penRate = model.props.penaltyProb / 92;

  for (let min = 1; min <= 92; min++) {
    // Late game slight surge
    const tempo = min > 75 ? 1.24 : min < 15 ? 0.85 : 1.0;
    const curH = rateH * tempo * (rcH ? 0.72 : 1) * (rcA ? 1.38 : 1);
    const curA = rateA * tempo * (rcA ? 0.72 : 1) * (rcH ? 1.38 : 1);
    xgH += curH;
    xgA += curA;

    // Penalty check
    if (Math.random() < penRate) {
      const isHomePen = Math.random() < (model.home.penThreat / (model.home.penThreat + model.away.penThreat));
      const scored = Math.random() < 0.78;
      if (isHomePen) {
        xgH += 0.76;
        if (scored) { gH++; events.push({ min, type: 'goal-h', team: model.home.code, text: `PENALTY GOAL! ${model.home.name} converts (${gH}–${gA})` }); }
        else events.push({ min, type: 'miss', team: model.home.code, text: `Penalty SAVED/MISSED by ${model.home.name}!` });
      } else {
        xgA += 0.76;
        if (scored) { gA++; events.push({ min, type: 'goal-a', team: model.away.code, text: `PENALTY GOAL! ${model.away.name} converts (${gH}–${gA})` }); }
        else events.push({ min, type: 'miss', team: model.away.code, text: `Penalty SAVED/MISSED by ${model.away.name}!` });
      }
      continue;
    }

    // Open play / set piece goals
    if (Math.random() < curH * 0.90) {
      gH++;
      const via = Math.random() < (model.home.spAttack / 280) ? 'header from set piece' : 'open play finish';
      events.push({ min, type: 'goal-h', team: model.home.code, text: `GOAL ${model.home.name} (${via}) — ${gH}–${gA}` });
    }
    if (Math.random() < curA * 0.90) {
      gA++;
      const via = Math.random() < (model.away.spAttack / 280) ? 'header from set piece' : 'counter/open play';
      events.push({ min, type: 'goal-a', team: model.away.code, text: `GOAL ${model.away.name} (${via}) — ${gH}–${gA}` });
    }

    // Red cards
    if (rcH === 0 && Math.random() < rcRateH) {
      rcH++;
      events.push({ min, type: 'red', team: model.home.code, text: `RED CARD ${model.home.name} — down to 10 men!` });
    } else if (rcA === 0 && Math.random() < rcRateA) {
      rcA++;
      events.push({ min, type: 'red', team: model.away.code, text: `RED CARD ${model.away.name} — down to 10 men!` });
    } else if (Math.random() < ycRateH) {
      ycH++;
      events.push({ min, type: 'yellow', team: model.home.code, text: `Yellow card — ${model.home.name}` });
    } else if (Math.random() < ycRateA) {
      ycA++;
      events.push({ min, type: 'yellow', team: model.away.code, text: `Yellow card — ${model.away.name}` });
    }
  }

  return { gH, gA, xgH, xgA, ycH, ycA, rcH, rcA, events };
}

function runBankrollVarianceSim({ bankroll = 100, stakePct = 2.0, avgOdds = 2.1, edgePct = -5.0, numBets = 200, numPaths = 40 }) {
  // True win probability implied by edgePct = (p * odds - 1) * 100
  const trueP = clamp((1 + edgePct / 100) / avgOdds, 0.03, 0.95);
  const paths = [];
  let profitable = 0;
  let busted = 0;
  let totalMaxDD = 0;
  let worstLoseStreak = 0;

  for (let p = 0; p < numPaths; p++) {
    let bal = bankroll;
    let peak = bankroll;
    let maxDD = 0;
    let curLoss = 0;
    const pts = [bal];
    for (let i = 1; i <= numBets; i++) {
      if (bal <= bankroll * 0.02) {
        bal = 0;
        pts.push(0);
        continue;
      }
      const stake = Math.min(bal, bankroll * (stakePct / 100)); // flat % of starting bank
      if (Math.random() < trueP) {
        bal += stake * (avgOdds - 1);
        curLoss = 0;
      } else {
        bal = Math.max(0, bal - stake);
        curLoss++;
        if (curLoss > worstLoseStreak) worstLoseStreak = curLoss;
      }
      if (bal > peak) peak = bal;
      const dd = peak > 0 ? ((peak - bal) / peak) * 100 : 100;
      if (dd > maxDD) maxDD = dd;
      pts.push(bal);
    }
    if (bal > bankroll) profitable++;
    if (bal <= bankroll * 0.05) busted++;
    totalMaxDD += maxDD;
    paths.push(pts);
  }

  // Compute step-wise percentiles (10th, 50th, 90th)
  const p10 = [], p50 = [], p90 = [];
  for (let i = 0; i <= numBets; i++) {
    const col = paths.map(pt => pt[i]).sort((a, b) => a - b);
    p10.push(col[Math.floor(numPaths * 0.10)]);
    p50.push(col[Math.floor(numPaths * 0.50)]);
    p90.push(col[Math.floor(numPaths * 0.90)]);
  }

  return {
    trueP,
    paths,
    p10, p50, p90,
    highlightPath: paths[0],
    profitPct: (profitable / numPaths) * 100,
    bustPct: (busted / numPaths) * 100,
    avgMaxDD: totalMaxDD / numPaths,
    medianEnd: p50[numBets],
    worstLoseStreak
  };
}

function evaluatePickWon(entry) {
  if (!entry.settled) return null;
  const h = Number(entry.actualH), a = Number(entry.actualA);
  const p = String(entry.pick || '').trim();
  if (p === 'Home' || p === 'Home ML') return h > a;
  if (p === 'Draw') return h === a;
  if (p === 'Away' || p === 'Away ML') return a > h;
  if (p === '1X') return h >= a;
  if (p === 'X2') return a >= h;
  if (p === 'BTTS Yes') return h > 0 && a > 0;
  if (p === 'BTTS No') return !(h > 0 && a > 0);
  const mo = p.match(/^Over\s+([\d.]+)$/i);
  if (mo) return (h + a) > parseFloat(mo[1]);
  const mu = p.match(/^Under\s+([\d.]+)$/i);
  if (mu) return (h + a) < parseFloat(mu[1]);
  const mhs = p.match(/^Home\s+([+-]?[\d.]+)$/i);
  if (mhs) return (h - a + parseFloat(mhs[1])) > 0;
  const mas = p.match(/^Away\s+([+-]?[\d.]+)$/i);
  if (mas) return (a - h + parseFloat(mas[1])) > 0;
  return h > a;
}

function computeJournalStats(entries) {
  const settled = entries.filter(e => e.settled && e.actualH !== null && e.actualA !== null);
  let wins = 0, staked = 0, profit = 0, brierSum = 0;
  const curve = [0];

  for (const e of settled) {
    const won = evaluatePickWon(e);
    if (won) {
      wins++;
      profit += e.stake * (e.pickOdds - 1);
    } else {
      profit -= e.stake;
    }
    staked += e.stake;
    curve.push(profit);

    const yH = e.actualH > e.actualA ? 1 : 0;
    const yD = e.actualH === e.actualA ? 1 : 0;
    const yA = e.actualA > e.actualH ? 1 : 0;
    // Standard multi-class Brier score (0 = perfect, 0.667 = uniform guess)
    brierSum += Math.pow(e.pH - yH, 2) + Math.pow(e.pD - yD, 2) + Math.pow(e.pA - yA, 2);
  }

  return {
    total: entries.length,
    settledCount: settled.length,
    wins,
    hitRate: settled.length ? (wins / settled.length) * 100 : 0,
    staked,
    profit,
    roi: staked > 0 ? (profit / staked) * 100 : 0,
    brier: settled.length ? brierSum / settled.length : null,
    curve
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    clamp, poissonPMF, poissonOver, negBinOver,
    buildDixonColesMatrix, summarize1X2, removeVig, formatOdds,
    formScore, h2hScore, kellyFraction, computeMatchModel,
    runMonteCarlo, simulateSingleMatch, runBankrollVarianceSim,
    evaluatePickWon, computeJournalStats
  };
}
