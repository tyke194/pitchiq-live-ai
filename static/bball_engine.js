// PitchIQ Live AI — Basketball 12-Factor Tempo-Free Gaussian Engine, Monte Carlo & SVG Charts

const BBALL_STYLES = {
  balanced: 'Balanced Pro / Read & React',
  pace_space: 'Pace & Space (High 3P Volume)',
  grind_def: 'Grind-Out Half-Court Defense',
  paint_bully: 'Interior / Paint & Glass Control',
  motion: 'Motion Passing & High Assists',
  iso_star: 'Star ISO & Free-Throw Heavy'
};

const BBALL_STYLE_MATRIX = {
  balanced:    { balanced: 0,    pace_space: 0.2,  grind_def: 0.1,  paint_bully: -0.1, motion: 0,    iso_star: 0.2 },
  pace_space:  { balanced: -0.2, pace_space: 0,    grind_def: -0.9, paint_bully: 1.1,  motion: 0.3,  iso_star: 0.4 },
  grind_def:   { balanced: -0.1, pace_space: 0.9,  grind_def: 0,    paint_bully: 0.4,  motion: -0.6, iso_star: 0.7 },
  paint_bully: { balanced: 0.1,  pace_space: -1.1, grind_def: -0.4, paint_bully: 0,    motion: 0.5,  iso_star: -0.2 },
  motion:      { balanced: 0,    pace_space: -0.3, grind_def: 0.6,  paint_bully: -0.5, motion: 0,    iso_star: 0.4 },
  iso_star:    { balanced: -0.2, pace_space: -0.4, grind_def: -0.7, paint_bully: 0.2,  motion: -0.4, iso_star: 0 }
};

const BBALL_STAKES = {
  playoff: { label: 'Playoff / Seed Push', marginBoost: 0.9, paceDelta: -0.6 },
  cup:     { label: 'Cup / Knockout Game', marginBoost: 1.2, paceDelta: -1.2 },
  regular: { label: 'Standard Regular Season', marginBoost: 0.0, paceDelta: 0.0 },
  rest:    { label: 'Locked Seed / Resting', marginBoost: -1.6, paceDelta: 0.4 },
  tank:    { label: 'Rebuilding / Development', marginBoost: -1.4, paceDelta: 1.1 }
};

const BBALL_WEIGHT_PRESETS = {
  balanced: { label: 'Balanced Hybrid', eloWeight: 0.28, marketBlend: 0.55, formW: 1.0, paceW: 1.0, fourFactorsW: 1.0 },
  pure:     { label: 'Pure Stats (0% Mkt)', eloWeight: 0.34, marketBlend: 0.0, formW: 1.0, paceW: 1.1, fourFactorsW: 1.25 },
  sharp:    { label: 'Market Anchored', eloWeight: 0.22, marketBlend: 0.75, formW: 0.7, paceW: 0.9, fourFactorsW: 0.8 },
  form:     { label: 'Hot-Hand & Fatigue', eloWeight: 0.18, marketBlend: 0.35, formW: 1.55, paceW: 1.15, fourFactorsW: 1.0 },
  totals:   { label: 'Tempo & Four Factors', eloWeight: 0.20, marketBlend: 0.40, formW: 0.85, paceW: 1.45, fourFactorsW: 1.4 }
};

function erfApprox(x) {
  const s = x >= 0 ? 1 : -1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}

function normCDF(x) { return 0.5 * (1 + erfApprox(x / Math.SQRT2)); }
function normPDF(x) { return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI); }

function randNorm() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function invNormProbToMargin(p, sig) {
  const pc = clamp(p, 0.015, 0.985);
  let lo = -42, hi = 42;
  for (let i = 0; i < 26; i++) {
    const mid = 0.5 * (lo + hi);
    if (normCDF(mid / sig) < pc) lo = mid; else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function bFormScore(arr) {
  if (!arr || !arr.length) return 0;
  const ws = [0.11, 0.15, 0.19, 0.24, 0.31].slice(-arr.length);
  const sw = ws.reduce((a, b) => a + b, 0);
  let v = 0;
  arr.forEach((ch, i) => { v += (ch === 'W' ? 1 : ch === 'L' ? -1 : 0) * (ws[i] / sw); });
  return v;
}

function computeBballModel(S) {
  const lp = S.leagueProfile || { name: 'NBA', short: 'NBA', avgPts: 114.2, hca: 2.8, sigmaM: 12.1, sigmaT: 17.6, avgPace: 99.5, periods: 4, periodMin: 12 };
  const H = S.home, A = S.away, C = S.ctx, W = S.weights;
  const avgP = lp.avgPts;
  const avgPace = lp.avgPace;
  const scale = avgP / 100.0; // scales point impacts appropriately across NBA (114) vs NCAA (74) vs EuroLeague (83)

  // 1. Core PPG/OPPG + Elo Net Rating
  const coreH = avgP + (H.ppg - avgP) * 0.58 + (A.oppg - avgP) * 0.50;
  const coreA = avgP + (A.ppg - avgP) * 0.58 + (H.oppg - avgP) * 0.50;
  const coreRawMargin = coreH - coreA;
  const eloMargin = ((H.elo - A.elo) / 28.0) * scale;
  const coreMargin = coreRawMargin * (1 - W.eloWeight) + eloMargin * W.eloWeight;
  const coreTotal = coreH + coreA;

  // 2. Pace & Tempo
  const expPaceBase = 0.5 * (H.pace + A.pace) + (C.rivalry ? -0.8 : 0) + ((BBALL_STAKES[H.stakes]?.paceDelta || 0) + (BBALL_STAKES[A.stakes]?.paceDelta || 0)) * 0.5;
  const stylePace = (s) => s === 'pace_space' ? 1.8 : s === 'grind_def' ? -2.2 : s === 'paint_bully' ? -0.9 : 0;
  const expPace = clamp(expPaceBase + (stylePace(H.style) + stylePace(A.style)) * 0.5, avgPace * 0.80, avgPace * 1.22);
  const paceTotDelta = ((expPace - avgPace) / avgPace) * (2 * avgP) * 0.42 * W.paceW;
  const paceMarginDelta = ((H.transition - A.transition) / 100) * 2.2 * scale * (expPace / avgPace);

  // 3. Recent Form & Home/Road Splits
  const fh = bFormScore(H.form), fa = bFormScore(A.form);
  const formMargin = ((fh - fa) * 2.2 + (H.venueSplit - A.venueSplit) * 1.0) * scale * W.formW;
  const formTot = (fh + fa) * 0.65 * scale;

  // 4. Injuries & Star Availability
  const injPen = (ij) => {
    let pts = 0;
    if (ij.starScorer) pts += 4.3;
    if (ij.primaryPg) pts += 2.7;
    if (ij.rimProtector) pts += 2.6;
    if (ij.sixthMan) pts += 1.4;
    if (ij.returning) pts -= 1.2;
    pts += Math.max(0, (ij.totalOut || 0) - 1) * 0.48;
    return clamp(pts * scale, -2.0, 12.5);
  };
  const injH = injPen(H.inj), injA = injPen(A.inj);
  const injMargin = injA - injH;
  const injTot = -((H.inj.starScorer ? 2.4 : 0) + (A.inj.starScorer ? 2.4 : 0) + (H.inj.primaryPg ? 1.1 : 0) + (A.inj.primaryPg ? 1.1 : 0)) * scale
                 + ((H.inj.rimProtector ? 1.9 : 0) + (A.inj.rimProtector ? 1.9 : 0)) * scale;

  // 5. Shooting Efficiency (eFG% / 3P% & 3P Volume variance)
  const shootMargin = (((H.fgPct - A.fgPct) * 0.28 + (H.tpPct - A.tpPct) * 0.26) * scale) * W.fourFactorsW;
  const shootTot = (((H.fgPct + A.fgPct - 93.0) * 0.32 + (H.tpPct + A.tpPct - 71.6) * 0.28) * scale) * W.fourFactorsW;
  const threeVolBoost = ((H.threeRate + A.threeRate) / 2 - 38) * 0.09; // increases margin variance!

  // 6. Rebounding & Paint Protection
  const rebMargin = (((H.rpg - A.rpg) * 0.22 + (H.orebRate - A.orebRate) * 0.14 + (H.bpg - A.bpg) * 0.30) * scale) * W.fourFactorsW;
  const rebTot = ((H.orebRate + A.orebRate - 50) * 0.10 - (H.bpg + A.bpg - 9.0) * 0.25) * scale;

  // 7. Turnovers, Assists & Steals
  const tovMargin = (((A.tov - H.tov) * 0.36 + (H.spg - A.spg) * 0.28 + (H.apg - A.apg) * 0.08) * scale) * W.fourFactorsW;
  const tovTot = ((H.spg + A.spg - 15.0) * 0.28) * scale;

  // 8. Free Throws & Foul Drawing
  const ftMargin = (((H.ftr - A.ftr) * 0.11 + (H.ftPct - A.ftPct) * 0.09) * scale) * W.fourFactorsW;
  const ftTot = (((H.ftr + A.ftr - 48) * 0.18 + (C.refFoulRate - 40) * 0.22) * scale);

  // 9. Back-to-Back (B2B), Rest Days & Schedule Density
  const fatPen = (ft, isRoad) => {
    let p = 0;
    if (ft.b2b) p += isRoad ? 2.5 : 1.7;
    if (ft.restDays >= 3) p -= 0.45;
    if (ft.games7d >= 4) p += 1.25;
    if (ft.threeInFour) p += 1.1;
    if (ft.otPrev) p += 0.9;
    return p * scale;
  };
  const fatH = fatPen(H.fat, false), fatA = fatPen(A.fat, true);
  const fatMargin = fatA - fatH;
  const fatTot = -(fatH + fatA) * 0.45;

  // 10. Home Court, Crowd, Altitude & Travel
  const hcaBase = C.neutralVenue ? 0 : lp.hca * (0.55 + 0.65 * (C.crowd / 100));
  const altEdge = (!C.neutralVenue && C.altitude >= 1100) ? clamp((C.altitude - 1000) / 850, 0, 1.35) * scale : 0;
  const travEdge = (!C.neutralVenue && C.travelKm > 900) ? clamp((C.travelKm - 900) / 3800, 0, 0.9) * scale : 0;
  const venueMargin = hcaBase + altEdge + travEdge;

  // 11. Coaching, Bench Depth & Matchup Style
  const styleEdge = (BBALL_STYLE_MATRIX[H.style]?.[A.style] || 0) * scale;
  const coachBench = ((H.coach - A.coach) * 0.035 + (H.bench - A.bench) * 0.045 + (H.clutch - A.clutch) * 0.025) * scale;
  const tactMargin = styleEdge + coachBench;

  // 12. Stakes & Rivalry (pre-market)
  const stakesMargin = ((BBALL_STAKES[H.stakes]?.marginBoost || 0) - (BBALL_STAKES[A.stakes]?.marginBoost || 0)) * scale;

  const pureMargin = coreMargin + paceMarginDelta + formMargin + injMargin + shootMargin + rebMargin + tovMargin + ftMargin + fatMargin + venueMargin + tactMargin + stakesMargin;
  const pureTotal = clamp(coreTotal + paceTotDelta + formTot + injTot + shootTot + rebTot + tovTot + ftTot + fatTot, avgP * 1.25, avgP * 2.65);

  const sigmaM = clamp(lp.sigmaM + threeVolBoost + (C.rivalry ? -0.5 : 0) + (H.inj.starScorer || A.inj.starScorer ? 0.6 : 0), 8.2, 16.5);
  const sigmaT = clamp(lp.sigmaT + threeVolBoost * 1.15, 11.0, 23.0);

  // Market Blend (live spread + O/U + steam)
  const od = S.odds;
  let mktMargin = null;
  const mktML = (od.h > 1.01 && od.a > 1.01) ? removeVig([od.h, od.a]) : null;
  if (typeof od.homeSpread === 'number' && isFinite(od.homeSpread)) {
    mktMargin = -od.homeSpread;
  } else if (mktML) {
    mktMargin = invNormProbToMargin(mktML.fairProbs[0], sigmaM);
  }
  const mktBlend = clamp(W.marketBlend, 0, 0.85);
  let margin = (mktMargin !== null && mktBlend > 0)
    ? pureMargin * (1 - mktBlend) + mktMargin * mktBlend
    : pureMargin;
  margin += (C.steamPts || 0);
  const marketDelta = margin - pureMargin;

  let total = (typeof od.ouLine === 'number' && isFinite(od.ouLine) && od.ouLine > 80 && mktBlend > 0)
    ? pureTotal * (1 - mktBlend * 0.85) + od.ouLine * (mktBlend * 0.85)
    : pureTotal;

  const ptsH = clamp(0.5 * (total + margin), avgP * 0.50, avgP * 1.55);
  const ptsA = clamp(0.5 * (total - margin), avgP * 0.50, avgP * 1.55);

  const pH = clamp(normCDF(margin / sigmaM), 0.012, 0.988);
  const pA = 1 - pH;
  const pOT = clamp((normCDF((0.5 - margin) / sigmaM) - normCDF((-0.5 - margin) / sigmaM)) * 1.65, 0.008, 0.115);

  // Active Spread & Total cover probs
  const spLine = (typeof od.homeSpread === 'number' && isFinite(od.homeSpread)) ? od.homeSpread : Math.round(-margin * 2) / 2;
  const ouLine = (typeof od.ouLine === 'number' && isFinite(od.ouLine) && od.ouLine > 80) ? od.ouLine : Math.round(total * 2) / 2;
  const pHomeCover = clamp(1 - normCDF((-spLine - margin) / sigmaM), 0.02, 0.98);
  const pAwayCover = 1 - pHomeCover;
  const pOver = clamp(1 - normCDF((ouLine - total) / sigmaT), 0.02, 0.98);
  const pUnder = 1 - pOver;

  // Spread & Total Ladders
  const centerSp = Math.round(spLine);
  const spreadLadder = [-8, -6, -4, -2, 0, 2, 4, 6, 8].map(off => {
    const ln = centerSp + off + (spLine % 1 === 0 ? -0.5 : (spLine % 1));
    const lnR = Math.round(ln * 2) / 2;
    const pCov = clamp(1 - normCDF((-lnR - margin) / sigmaM), 0.02, 0.98);
    return { line: lnR, pH: pCov, pA: 1 - pCov, isActive: Math.abs(lnR - spLine) < 0.01 };
  });

  const centerTot = Math.round(ouLine * 2) / 2;
  const totalLadder = [-12, -8, -4, 0, 4, 8, 12].map(off => {
    const ln = centerTot + off;
    const pO = clamp(1 - normCDF((ln - total) / sigmaT), 0.02, 0.98);
    return { line: ln, pOver: pO, pUnder: 1 - pO, isActive: off === 0 };
  });

  // Team Totals
  const sigTeam = sigmaT * 0.68;
  const ttH = Math.round(ptsH * 2) / 2;
  const ttA = Math.round(ptsA * 2) / 2;
  const teamTotals = {
    h: [-4, 0, 4].map(o => ({ line: ttH + o, pOver: clamp(1 - normCDF((ttH + o - ptsH) / sigTeam), 0.04, 0.96) })),
    a: [-4, 0, 4].map(o => ({ line: ttA + o, pOver: clamp(1 - normCDF((ttA + o - ptsA) / sigTeam), 0.04, 0.96) }))
  };

  // Quarters / Halves distribution
  const periods = lp.periods === 2 ? 2 : 4;
  const qWeights = periods === 2 ? [0.478, 0.522] : [0.248, 0.246, 0.250, 0.256];
  const qLabels = periods === 2 ? ['1st Half', '2nd Half'] : ['Q1', 'Q2', 'Q3', 'Q4'];
  const quarters = qLabels.map((lbl, i) => ({
    label: lbl,
    h: Number((ptsH * qWeights[i]).toFixed(1)),
    a: Number((ptsA * qWeights[i]).toFixed(1))
  }));

  const h1H = ptsH * 0.494, h1A = ptsA * 0.494;
  const h1Margin = h1H - h1A;
  const sig1H = sigmaM * 0.72;
  const p1H = clamp(normCDF(h1Margin / sig1H), 0.03, 0.97);
  const firstHalf = { ptsH: h1H, ptsA: h1A, total: h1H + h1A, margin: h1Margin, pH: p1H, pA: 1 - p1H };

  // Winning Margin Bands (scaled nicely)
  const bandP = (lo, hi) => clamp(normCDF((hi - margin) / sigmaM) - normCDF((lo - margin) / sigmaM), 0.005, 0.90);
  const hB1 = bandP(0, 5.5), hB2 = bandP(5.5, 10.5), hB3 = bandP(10.5, 15.5), hB4 = bandP(15.5, 80);
  const aB1 = bandP(-5.5, 0), aB2 = bandP(-10.5, -5.5), aB3 = bandP(-15.5, -10.5), aB4 = bandP(-80, -15.5);
  const bSum = hB1 + hB2 + hB3 + hB4 + aB1 + aB2 + aB3 + aB4;
  const marginBands = [
    { side: 'h', label: `${H.code} by 1–5`, p: hB1 / bSum },
    { side: 'h', label: `${H.code} by 6–10`, p: hB2 / bSum },
    { side: 'h', label: `${H.code} by 11–15`, p: hB3 / bSum },
    { side: 'h', label: `${H.code} by 16+`, p: hB4 / bSum },
    { side: 'a', label: `${A.code} by 1–5`, p: aB1 / bSum },
    { side: 'a', label: `${A.code} by 6–10`, p: aB2 / bSum },
    { side: 'a', label: `${A.code} by 11–15`, p: aB3 / bSum },
    { side: 'a', label: `${A.code} by 16+`, p: aB4 / bSum }
  ];

  // Factor Impact Attribution (in points + win% swing)
  const ptsToDp = (dp) => (normCDF((margin) / sigmaM) - normCDF((margin - dp) / sigmaM)) * 100;
  const rawImp = [
    ['core', 'Core Rating, PPG & Elo', coreMargin],
    ['pace', 'Pace & Transition Tempo', paceMarginDelta],
    ['form', 'Recent Form & Splits', formMargin],
    ['injury', 'Injuries & Star Availability', injMargin],
    ['shooting', 'Shooting Efficiency (FG/3P)', shootMargin],
    ['rebound', 'Rebounding & Paint Control', rebMargin],
    ['turnovers', 'Turnovers, Steals & Assists', tovMargin],
    ['freethrows', 'Free Throws & Foul Draw', ftMargin],
    ['fatigue', 'Rest Days & Back-to-Back', fatMargin],
    ['venue', 'Home Court, Crowd & Alt.', venueMargin],
    ['tactics', 'Coaching, Bench & Style', tactMargin],
    ['market', 'Stakes, Live Line & Steam', stakesMargin + marketDelta]
  ];
  const impacts = rawImp.map(([id, name, pts]) => ({
    id, name, ptsNet: Number(pts.toFixed(2)), dpNet: Number(ptsToDp(pts).toFixed(1))
  }));

  // Value Rows (EV% & Fractional Kelly)
  const km = S.kellyMult || 0.25;
  const mkVal = (market, selection, mp, bo) => {
    const fair = 1 / Math.max(mp, 0.005);
    const impP = 1 / Math.max(bo, 1.01);
    const ev = (mp * bo - 1) * 100;
    const fKel = bo > 1.01 ? ((mp * (bo - 1) - (1 - mp)) / (bo - 1)) : 0;
    const qK = clamp(fKel * km * 100, 0, 5.0);
    return { market, selection, modelP: mp, fairOdds: fair, bookOdds: bo, edgePct: (mp - impP) * 100, evPct: ev, qKelly: qK };
  };
  const hSpStr = `${H.code} ${spLine >= 0 ? '+' : ''}${spLine.toFixed(1)}`;
  const aSpStr = `${A.code} ${-spLine >= 0 ? '+' : ''}${(-spLine).toFixed(1)}`;
  const valueRows = [
    mkVal('Moneyline', `${H.name} ML`, pH, od.h),
    mkVal('Moneyline', `${A.name} ML`, pA, od.a),
    mkVal('Spread', hSpStr, pHomeCover, od.homeSpreadOdds || 1.91),
    mkVal('Spread', aSpStr, pAwayCover, od.awaySpreadOdds || 1.91),
    mkVal('Game Total', `Over ${ouLine.toFixed(1)}`, pOver, od.overOdds || 1.91),
    mkVal('Game Total', `Under ${ouLine.toFixed(1)}`, pUnder, od.underOdds || 1.91)
  ];

  // Radar axes (0-100)
  const normA = (v, lo, hi) => clamp(((v - lo) / (hi - lo)) * 100, 12, 98);
  const radar = {
    labels: ['Offense', 'Defense', 'Pace', '3P Shoot', 'Rebound', 'Ball Sec.'],
    home: [
      normA(H.ppg, avgP * 0.80, avgP * 1.18),
      normA(avgP * 2 - H.oppg, avgP * 0.80, avgP * 1.18),
      normA(H.pace, avgPace * 0.88, avgPace * 1.12),
      normA(H.tpPct, 29, 42),
      normA(H.rpg, lp.periodMin === 12 ? 36 : 29, lp.periodMin === 12 ? 50 : 42),
      normA(22 - H.tov, 4, 14)
    ],
    away: [
      normA(A.ppg, avgP * 0.80, avgP * 1.18),
      normA(avgP * 2 - A.oppg, avgP * 0.80, avgP * 1.18),
      normA(A.pace, avgPace * 0.88, avgPace * 1.12),
      normA(A.tpPct, 29, 42),
      normA(A.rpg, lp.periodMin === 12 ? 36 : 29, lp.periodMin === 12 ? 50 : 42),
      normA(22 - A.tov, 4, 14)
    ]
  };

  // Confidence / Clarity score (0-100)
  const lineAgree = mktMargin !== null ? Math.max(0, 14 - Math.abs(pureMargin - mktMargin) * 1.4) : 4;
  const injUncert = (H.inj.starScorer || A.inj.starScorer ? 5 : 0);
  const confScore = Math.round(clamp(48 + (od.isLive ? 12 : 2) + lineAgree + Math.abs(pH - 0.5) * 34 - injUncert, 32, 92));

  // Key insights
  const sortedImp = [...impacts].sort((a, b) => Math.abs(b.ptsNet) - Math.abs(a.ptsNet));
  const insights = sortedImp.slice(0, 3).map(x => ({
    type: Math.abs(x.ptsNet) < 0.3 ? 'n' : x.ptsNet > 0 ? 'h' : 'a',
    tag: `${x.ptsNet >= 0 ? '+' : ''}${x.ptsNet.toFixed(1)}pt`,
    text: `<strong>${esc(x.name)}</strong> leans toward <strong>${esc(x.ptsNet >= 0 ? H.name : A.name)}</strong> (${Math.abs(x.ptsNet).toFixed(1)} pts / ${Math.abs(x.dpNet).toFixed(1)}% win swing).`
  }));
  if (H.fat.b2b || A.fat.b2b) {
    insights.push({ type: 'r', tag: 'B2B', text: `Back-to-back fatigue active for <strong>${esc(H.fat.b2b && A.fat.b2b ? 'both teams' : H.fat.b2b ? H.name : A.name)}</strong> — increases late-game leg fatigue.` });
  }
  insights.push({ type: 'n', tag: 'TEMPO', text: `Projected pace <strong>${expPace.toFixed(1)} poss</strong> → combined <strong>${total.toFixed(1)} pts</strong> (σ margin ${sigmaM.toFixed(1)} · OT ${Math.round(pOT * 100)}%).` });

  return {
    sport: 'basketball',
    league: lp,
    home: H,
    away: A,
    ptsH, ptsA, margin, total,
    pureMargin, pureTotal,
    sigmaM, sigmaT, expPace,
    pH, pA, pOT,
    spLine, ouLine,
    pHomeCover, pAwayCover,
    pOver, pUnder,
    spreadLadder, totalLadder, teamTotals,
    quarters, firstHalf, marginBands,
    impacts, valueRows, radar, insights,
    mktML,
    confidenceScore: confScore,
    topBand: [...marginBands].sort((a, b) => b.p - a.p)[0]
  };
}

function runBballMonteCarlo(m, n = 4000) {
  let hw = 0, hcov = 0, ov = 0, ots = 0;
  const margins = [];
  const totals = [];
  for (let i = 0; i < n; i++) {
    const mg = m.margin + randNorm() * m.sigmaM;
    const tot = Math.max(60, m.total + randNorm() * m.sigmaT);
    const isOt = Math.abs(mg) < 0.55;
    let finalMg = mg;
    let finalTot = tot;
    if (isOt) {
      ots++;
      finalTot += 19 + randNorm() * 5;
      finalMg = randNorm() * 4.5 + m.margin * 0.12;
      if (Math.abs(finalMg) < 0.01) finalMg = 1;
    }
    if (finalMg > 0) hw++;
    if (finalMg + m.spLine > 0) hcov++;
    if (finalTot > m.ouLine) ov++;
    margins.push(finalMg);
    totals.push(finalTot);
  }
  margins.sort((a, b) => a - b);
  totals.sort((a, b) => a - b);
  const pH = hw / n;
  const se = Math.sqrt((pH * (1 - pH)) / Math.min(n, 160)); // structural model uncertainty band
  return {
    n,
    pH,
    pA: 1 - pH,
    pHomeCover: hcov / n,
    pOver: ov / n,
    pOT: ots / n,
    ciH: [clamp(pH - 1.64 * se, 0.01, 0.99), clamp(pH + 1.64 * se, 0.01, 0.99)],
    ciA: [clamp((1 - pH) - 1.64 * se, 0.01, 0.99), clamp((1 - pH) + 1.64 * se, 0.01, 0.99)],
    marginP10: margins[Math.floor(n * 0.1)],
    marginP50: margins[Math.floor(n * 0.5)],
    marginP90: margins[Math.floor(n * 0.9)],
    totalP10: totals[Math.floor(n * 0.1)],
    totalP90: totals[Math.floor(n * 0.9)]
  };
}

function simulateSingleBballGame(m) {
  const qs = m.quarters;
  const nP = qs.length;
  const sigP = (m.sigmaT * 0.65) / Math.sqrt(nP);
  const frames = [];
  let totH = 0, totA = 0;
  for (let i = 0; i < nP; i++) {
    const qh = Math.max(8, Math.round(qs[i].h + randNorm() * sigP));
    const qa = Math.max(8, Math.round(qs[i].a + randNorm() * sigP));
    totH += qh; totA += qa;
    const run = qh - qa;
    let note = `${qs[i].label}: ${m.home.code} ${qh} – ${qa} ${m.away.code}`;
    if (run >= 9) note += ` · 🔥 Big ${m.home.code} run (+${run})!`;
    else if (run <= -9) note += ` · 🔥 Big ${m.away.code} surge (+${-run})!`;
    else if (Math.abs(totH - totA) <= 2 && i === nP - 1) note += ` · ⚡ Down to the wire!`;
    frames.push({ label: qs[i].label, qh, qa, totH, totA, type: run > 0 ? 'goal-h' : run < 0 ? 'goal-a' : '', text: note });
  }
  let otNum = 0;
  while (totH === totA && otNum < 3) {
    otNum++;
    let oh = Math.max(4, Math.round(10 + randNorm() * 3.5 + (m.margin > 0 ? 0.5 : -0.5)));
    let oa = Math.max(4, Math.round(10 + randNorm() * 3.5));
    if (oh === oa && otNum === 3) oh += 2;
    totH += oh; totA += oa;
    frames.push({ label: `OT${otNum}`, qh: oh, qa: oa, totH, totA, type: oh > oa ? 'goal-h' : 'goal-a', text: `🚨 OT${otNum}: ${m.home.code} ${oh} – ${oa} ${m.away.code} (Total ${totH}–${totA})` });
  }
  return { frames, finalH: totH, finalA: totA, hadOT: otNum > 0 };
}

// ── Basketball SVG Charts ────────────────────────────────────────────────────
function renderBballMarginSVG(m) {
  const W = 520, H = 205, padL = 32, padR = 20, padT = 24, padB = 34;
  const iw = W - padL - padR, ih = H - padT - padB;
  const lo = -36, hi = 36;
  const xOf = (v) => padL + ((v - lo) / (hi - lo)) * iw;
  const peak = normPDF(0) / m.sigmaM;
  const yOf = (d) => padT + ih - (d / (peak * 1.12)) * ih;

  const awayPts = [`${xOf(lo).toFixed(1)},${(padT + ih).toFixed(1)}`];
  const homePts = [`${xOf(0).toFixed(1)},${(padT + ih).toFixed(1)}`];
  const linePts = [];
  for (let v = lo; v <= hi; v += 1) {
    const d = normPDF((v - m.margin) / m.sigmaM) / m.sigmaM;
    const x = xOf(v).toFixed(1), y = yOf(d).toFixed(1);
    linePts.push(`${x},${y}`);
    if (v <= 0) awayPts.push(`${x},${y}`);
    if (v >= 0) homePts.push(`${x},${y}`);
  }
  awayPts.push(`${xOf(0).toFixed(1)},${(padT + ih).toFixed(1)}`);
  homePts.push(`${xOf(hi).toFixed(1)},${(padT + ih).toFixed(1)}`);

  const spX = xOf(clamp(-m.spLine, lo + 2, hi - 2));
  const muX = xOf(clamp(m.margin, lo + 2, hi - 2));
  const zX = xOf(0);
  const ticks = [-30, -20, -10, 0, 10, 20, 30];

  return `<svg class="svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Projected score margin bell curve">
    <defs>
      <linearGradient id="bgHome" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#10b981" stop-opacity="0.58"/><stop offset="100%" stop-color="#10b981" stop-opacity="0.06"/></linearGradient>
      <linearGradient id="bgAway" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38bdf8" stop-opacity="0.55"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0.06"/></linearGradient>
    </defs>
    ${ticks.map(t => `<line x1="${xOf(t).toFixed(1)}" y1="${padT}" x2="${xOf(t).toFixed(1)}" y2="${padT+ih}" stroke="#1f3042" stroke-width="${t===0?1.4:0.8}"/>
      <text x="${xOf(t).toFixed(1)}" y="${padT+ih+15}" text-anchor="middle" fill="#7d92a8" font-size="10" font-family="ui-monospace,monospace">${t>0?'+':''}${t}</text>`).join('')}
    <polygon points="${awayPts.join(' ')}" fill="url(#bgAway)"/>
    <polygon points="${homePts.join(' ')}" fill="url(#bgHome)"/>
    <polyline points="${linePts.join(' ')}" fill="none" stroke="#e2e8f0" stroke-width="2"/>
    <line x1="${zX.toFixed(1)}" y1="${padT}" x2="${zX.toFixed(1)}" y2="${padT+ih}" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="2,3"/>
    <line x1="${muX.toFixed(1)}" y1="${padT}" x2="${muX.toFixed(1)}" y2="${padT+ih}" stroke="#34d399" stroke-width="1.8"/>
    <line x1="${spX.toFixed(1)}" y1="${padT+6}" x2="${spX.toFixed(1)}" y2="${padT+ih}" stroke="#f59e0b" stroke-width="1.8" stroke-dasharray="4,3"/>
    <text x="${padL+6}" y="${padT+12}" fill="#7dd3fc" font-size="10.5" font-weight="700">← ${esc(m.away.code)} Win (${(m.pA*100).toFixed(1)}%)</text>
    <text x="${W-padR-6}" y="${padT+12}" text-anchor="end" fill="#34d399" font-size="10.5" font-weight="700">${esc(m.home.code)} Win (${(m.pH*100).toFixed(1)}%) →</text>
    <text x="${W/2}" y="${H-3}" text-anchor="middle" fill="#94a3b8" font-size="9.5" font-family="ui-monospace,monospace">Green: AI Mean (${m.margin>=0?'+':''}${m.margin.toFixed(1)}) · Amber: Active Spread (${m.home.code} ${m.spLine>=0?'+':''}${m.spLine.toFixed(1)})</text>
  </svg>`;
}

function renderBballPeriodsSVG(m) {
  const qs = m.quarters;
  const W = 440, H = 185, padL = 30, padR = 16, padT = 24, padB = 28;
  const iw = W - padL - padR, ih = H - padT - padB;
  const maxV = Math.max(...qs.flatMap(q => [q.h, q.a]), 20) * 1.18;
  const gw = iw / qs.length;
  const bw = Math.min(34, gw * 0.30);

  return `<svg class="svg-chart" viewBox="0 0 ${W} ${H}">
    ${[0, 0.5, 1].map(f => {
      const y = padT + ih * (1 - f);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W-padR}" y2="${y.toFixed(1)}" stroke="#1f3042" stroke-width="0.9"/>
        <text x="${padL-4}" y="${(y+3).toFixed(1)}" text-anchor="end" fill="#7d92a8" font-size="9.5" font-family="ui-monospace,monospace">${Math.round(maxV*f)}</text>`;
    }).join('')}
    ${qs.map((q, i) => {
      const cx = padL + gw * (i + 0.5);
      const hh = (q.h / maxV) * ih;
      const ha = (q.a / maxV) * ih;
      return `
        <rect x="${(cx - bw - 2).toFixed(1)}" y="${(padT + ih - hh).toFixed(1)}" width="${bw}" height="${hh.toFixed(1)}" rx="4" fill="#10b981"/>
        <text x="${(cx - bw/2 - 2).toFixed(1)}" y="${(padT + ih - hh - 4).toFixed(1)}" text-anchor="middle" fill="#34d399" font-size="9.5" font-family="ui-monospace,monospace" font-weight="700">${q.h.toFixed(1)}</text>
        <rect x="${(cx + 2).toFixed(1)}" y="${(padT + ih - ha).toFixed(1)}" width="${bw}" height="${ha.toFixed(1)}" rx="4" fill="#38bdf8"/>
        <text x="${(cx + bw/2 + 2).toFixed(1)}" y="${(padT + ih - ha - 4).toFixed(1)}" text-anchor="middle" fill="#7dd3fc" font-size="9.5" font-family="ui-monospace,monospace" font-weight="700">${q.a.toFixed(1)}</text>
        <text x="${cx.toFixed(1)}" y="${H-8}" text-anchor="middle" fill="#cbd5e1" font-size="10.5" font-weight="700">${esc(q.label)}</text>`;
    }).join('')}
    <text x="${padL+4}" y="13" fill="#34d399" font-size="10" font-weight="700">■ ${esc(m.home.code)} (${m.ptsH.toFixed(1)})</text>
    <text x="${W-padR}" y="13" text-anchor="end" fill="#7dd3fc" font-size="10" font-weight="700">■ ${esc(m.away.code)} (${m.ptsA.toFixed(1)})</text>
  </svg>`;
}

function renderBballWaterfallSVG(m) {
  const rows = [...m.impacts].sort((a, b) => Math.abs(b.ptsNet) - Math.abs(a.ptsNet));
  const W = 560, rowH = 26, padT = 26, padB = 14, labelW = 198, padR = 54;
  const H = padT + rows.length * rowH + padB;
  const barArea = W - labelW - padR;
  const cx = labelW + barArea / 2;
  const maxAbs = Math.max(3.5, ...rows.map(r => Math.abs(r.ptsNet)));

  return `<svg class="svg-chart waterfall" viewBox="0 0 ${W} ${H}">
    <text x="${cx - 12}" y="15" text-anchor="end" fill="#7dd3fc" font-size="10" font-weight="700">← ${esc(m.away.code)} edge (pts)</text>
    <text x="${cx + 12}" y="15" text-anchor="start" fill="#34d399" font-size="10" font-weight="700">${esc(m.home.code)} edge (pts) →</text>
    <line x1="${cx}" y1="${padT-4}" x2="${cx}" y2="${H-padB}" stroke="#334155" stroke-width="1.3"/>
    ${rows.map((r, i) => {
      const y = padT + i * rowH;
      const v = r.ptsNet;
      const bw = Math.max(2, (Math.abs(v) / maxAbs) * (barArea * 0.46));
      const bx = v >= 0 ? cx : cx - bw;
      const col = Math.abs(v) < 0.25 ? '#64748b' : v > 0 ? '#10b981' : '#38bdf8';
      const txt = Math.abs(v) < 0.25 ? '0.0' : `${v > 0 ? '+' : ''}${v.toFixed(1)} pt`;
      return `
        <text x="${labelW - 8}" y="${y + 16}" text-anchor="end" fill="#cbd5e1" font-size="11">${esc(r.name)}</text>
        <rect x="${bx.toFixed(1)}" y="${y + 5}" width="${bw.toFixed(1)}" height="14" rx="4" fill="${col}"/>
        <text x="${(v >= 0 ? bx + bw + 5 : bx - 5).toFixed(1)}" y="${y + 16}" text-anchor="${v >= 0 ? 'start' : 'end'}" fill="${col}" font-size="10" font-family="ui-monospace,monospace" font-weight="700">${txt}</text>`;
    }).join('')}
  </svg>`;
}

function generateBballPosterDataURL(m, mc) {
  const cv = document.createElement('canvas');
  cv.width = 1080; cv.height = 1350;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 1080, 1350);
  g.addColorStop(0, '#09121a'); g.addColorStop(0.5, '#0e1924'); g.addColorStop(1, '#141524');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1350);

  // Subtle court arcs
  ctx.strokeStyle = 'rgba(251,146,60,0.08)'; ctx.lineWidth = 4;
  ctx.strokeRect(52, 52, 976, 1246);
  ctx.beginPath(); ctx.arc(540, 420, 125, 0, Math.PI * 2); ctx.stroke();

  // Header
  ctx.fillStyle = '#fb923c'; ctx.font = '800 32px sans-serif';
  ctx.fillText('🏀 PITCHIQ LIVE AI · BASKETBALL', 84, 124);
  ctx.fillStyle = '#94a3b8'; ctx.font = '600 24px monospace';
  ctx.fillText(m.league.name.toUpperCase(), 84, 162);

  // Grade pill
  const grade = m.confidenceScore >= 74 ? 'A' : m.confidenceScore >= 60 ? 'B' : 'C';
  ctx.fillStyle = 'rgba(16,185,129,0.16)'; ctx.fillRect(850, 92, 145, 76);
  ctx.strokeStyle = '#10b981'; ctx.lineWidth = 2; ctx.strokeRect(850, 92, 145, 76);
  ctx.fillStyle = '#34d399'; ctx.font = '800 36px monospace'; ctx.textAlign = 'center';
  ctx.fillText(`GR ${grade}`, 922, 134);
  ctx.fillStyle = '#cbd5e1'; ctx.font = '600 17px monospace';
  ctx.fillText(`${m.confidenceScore}/100`, 922, 158);

  // Team titles & projected score
  ctx.textAlign = 'center';
  ctx.fillStyle = '#34d399'; ctx.font = '900 54px monospace'; ctx.fillText(m.home.code, 270, 320);
  ctx.fillStyle = '#f1f5f9'; ctx.font = '700 28px sans-serif'; ctx.fillText(m.home.name.slice(0, 20), 270, 362);

  ctx.fillStyle = '#7dd3fc'; ctx.font = '900 54px monospace'; ctx.fillText(m.away.code, 810, 320);
  ctx.fillStyle = '#f1f5f9'; ctx.font = '700 28px sans-serif'; ctx.fillText(m.away.name.slice(0, 20), 810, 362);

  ctx.fillStyle = '#94a3b8'; ctx.font = '700 20px sans-serif'; ctx.fillText('AI PROJECTED SCORE', 540, 290);
  ctx.fillStyle = '#ffffff'; ctx.font = '900 66px monospace';
  ctx.fillText(`${Math.round(m.ptsH)} – ${Math.round(m.ptsA)}`, 540, 366);
  ctx.fillStyle = '#cbd5e1'; ctx.font = '600 22px monospace';
  ctx.fillText(`(${m.ptsH.toFixed(1)} vs ${m.ptsA.toFixed(1)})`, 540, 405);

  // Win probability bar
  const bx = 90, by = 485, bw = 900, bh = 38;
  const hw = bw * m.pH;
  ctx.fillStyle = '#10b981'; ctx.fillRect(bx, by, hw - 3, bh);
  ctx.fillStyle = '#38bdf8'; ctx.fillRect(bx + hw + 3, by, bw - hw - 3, bh);

  ctx.textAlign = 'left'; ctx.fillStyle = '#34d399'; ctx.font = '900 44px monospace';
  ctx.fillText(`${m.home.code} ${(m.pH * 100).toFixed(1)}%`, 90, 582);
  ctx.fillStyle = '#94a3b8'; ctx.font = '600 22px monospace';
  ctx.fillText(`Fair ${(1 / m.pH).toFixed(2)} · CI ${Math.round(mc.ciH[0]*100)}–${Math.round(mc.ciH[1]*100)}%`, 90, 616);

  ctx.textAlign = 'right'; ctx.fillStyle = '#7dd3fc'; ctx.font = '900 44px monospace';
  ctx.fillText(`${(m.pA * 100).toFixed(1)}% ${m.away.code}`, 990, 582);
  ctx.fillStyle = '#94a3b8'; ctx.font = '600 22px monospace';
  ctx.fillText(`Fair ${(1 / m.pA).toFixed(2)} · CI ${Math.round(mc.ciA[0]*100)}–${Math.round(mc.ciA[1]*100)}%`, 990, 616);

  // 4 Key Cards
  const fairSp = m.margin >= 0 ? `${m.home.code} ${(-m.margin).toFixed(1)}` : `${m.away.code} ${(m.margin).toFixed(1)}`;
  const cards = [
    ['FAIR SPREAD', fairSp, `Active: ${m.home.code} ${m.spLine >= 0 ? '+' : ''}${m.spLine.toFixed(1)}`],
    ['TOTAL POINTS', m.total.toFixed(1), `${m.pOver >= 0.5 ? 'Over' : 'Under'} ${m.ouLine.toFixed(1)} (${(Math.max(m.pOver, m.pUnder)*100).toFixed(0)}%)`],
    ['PROJECTED PACE', `${m.expPace.toFixed(1)}`, `poss / team · σ ${m.sigmaM.toFixed(1)}`],
    ['OVERTIME / BAND', `${(m.pOT*100).toFixed(1)}% OT`, `Top: ${m.topBand.label}`]
  ];
  cards.forEach(([lbl, val, sub], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const cx = 90 + col * 465, cy = 685 + row * 185;
    ctx.fillStyle = '#121f2d'; ctx.fillRect(cx, cy, 435, 155);
    ctx.strokeStyle = '#25384d'; ctx.lineWidth = 2; ctx.strokeRect(cx, cy, 435, 155);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8'; ctx.font = '700 20px sans-serif'; ctx.fillText(lbl, cx + 28, cy + 44);
    ctx.fillStyle = '#f8fafc'; ctx.font = '900 42px monospace'; ctx.fillText(val, cx + 28, cy + 98);
    ctx.fillStyle = '#fbbf24'; ctx.font = '600 21px monospace'; ctx.fillText(sub, cx + 28, cy + 132);
  });

  // Top drivers
  ctx.textAlign = 'left';
  ctx.fillStyle = '#cbd5e1'; ctx.font = '800 24px sans-serif';
  ctx.fillText('TOP MODEL DRIVERS (POINTS MARGIN)', 90, 1110);
  const topD = [...m.impacts].sort((a, b) => Math.abs(b.ptsNet) - Math.abs(a.ptsNet)).slice(0, 3);
  topD.forEach((d, i) => {
    const yy = 1152 + i * 40;
    ctx.fillStyle = '#94a3b8'; ctx.font = '600 22px sans-serif'; ctx.fillText(`• ${d.name}`, 90, yy);
    ctx.textAlign = 'right';
    ctx.fillStyle = d.ptsNet >= 0 ? '#34d399' : '#7dd3fc';
    ctx.font = '800 22px monospace';
    ctx.fillText(`${d.ptsNet >= 0 ? m.home.code : m.away.code} +${Math.abs(d.ptsNet).toFixed(1)} pts`, 990, yy);
    ctx.textAlign = 'left';
  });

  ctx.textAlign = 'center'; ctx.fillStyle = '#64748b'; ctx.font = '600 18px sans-serif';
  ctx.fillText('12-Factor Tempo-Free Gaussian AI · Statistical probabilities only, never guaranteed wins.', 540, 1280);
  return cv.toDataURL('image/png');
}
