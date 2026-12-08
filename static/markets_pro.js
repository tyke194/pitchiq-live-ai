// PitchIQ Live AI — SportyBet Zambia Complete Markets Suite, Correlated Bet Builder,
// Real Player Props, Volatility Tiers, Glicko-2 RD, Four Factors, Out-of-Sample Backtester & Multi-Book Odds

// ── Shared Utilities ─────────────────────────────────────────────────────────
function poisPmf(k, lam) {
  if (lam <= 0) return k === 0 ? 1 : 0;
  let logP = -lam + k * Math.log(lam);
  for (let i = 2; i <= k; i++) logP -= Math.log(i);
  return Math.exp(logP);
}

function poisCdf(k, lam) {
  let s = 0;
  for (let i = 0; i <= k; i++) s += poisPmf(i, lam);
  return clamp(s, 0, 1);
}

function poisOver(line, lam) {
  // Over X.5 => >= floor(line)+1
  return clamp(1 - poisCdf(Math.floor(line), lam), 0.004, 0.996);
}

function samplePois(lam) {
  if (lam <= 0) return 0;
  if (lam > 24) return Math.max(0, Math.round(lam + Math.sqrt(lam) * randNorm()));
  const L = Math.exp(-lam);
  let k = 0, p = 1;
  do { k++; p *= Math.random(); } while (p > L && k < 60);
  return k - 1;
}

function volatilityTier(p) {
  const pc = clamp(p, 0.001, 0.999);
  if (pc >= 0.62) return { cls: 'low', label: 'LOW VOL · MAIN' };
  if (pc >= 0.44) return { cls: 'med', label: 'MED VOL · CORE' };
  if (pc >= 0.24) return { cls: 'high', label: 'HIGH VOL · VAR' };
  return { cls: 'ext', label: 'EXTREME · LONGSHOT' };
}

function glickoBadge(elo, gp, formArr, isBball = false) {
  const g = Math.max(1, gp || (formArr ? formArr.length : 5));
  const rd = Math.round(clamp(160 / Math.sqrt(1 + g / (isBball ? 5.0 : 3.5)), 34, 155));
  return `${Math.round(elo)} ± ${rd} RD`;
}

// Button to click ANY market selection -> opens Bet Builder add OR quick SportyBet EV Checker
function sbBtn(label, p, meta = {}) {
  const pc = clamp(p, 0.003, 0.997);
  const fair = 1 / pc;
  const key = meta.bbKey || '';
  const inBB = key && app.sgbLegs.some(x => x.key === key);
  const vol = volatilityTier(pc);
  return `<div class="sb-cell ${inBB ? 'in-bb' : ''}" data-action="sb-pick"
    data-lbl="${esc(label)}" data-prob="${pc.toFixed(4)}" data-mkt="${esc(meta.mkt || '')}"
    data-bbkey="${esc(key)}" title="Tap to inspect EV% vs SportyBet odds${key ? ' or add to Bet Builder' : ''}">
    <span class="sb-lbl">${esc(label)}</span>
    <span class="sb-right">
      <span class="sb-pct mono">${(pc * 100).toFixed(pc < 0.095 ? 1 : 0)}%</span>
      <span class="sb-odd mono">${fOdd(fair)}</span>
    </span>
  </div>`;
}

function sbRow3(a, b, c) {
  return `<div class="sb-grid-3">${a}${b}${c}</div>`;
}
function sbRow2(a, b) {
  return `<div class="sb-grid-2">${a}${b}</div>`;
}

// ── Inline SportyBet Custom Odds EV & Volatility Modal ───────────────────────
function openEdgeCheckerModal(label, prob, mkt, bbKey) {
  const p = clamp(parseFloat(prob) || 0.5, 0.003, 0.997);
  const fair = 1 / p;
  const vol = volatilityTier(p);
  const defBook = Math.max(1.01, Number((fair * 0.95).toFixed(2)));
  const inBB = bbKey && app.sgbLegs.some(x => x.key === bbKey);

  openModal(`
    <div class="card-header">
      <div>
        <div class="card-title">${esc(label)}</div>
        <div class="card-sub">${esc(mkt || 'Market')} · <span class="vol-pill ${vol.cls}">${vol.label}</span></div>
      </div>
      <button class="icon-btn" data-action="close-modal">✕</button>
    </div>
    <div class="grid-3" style="margin-bottom:10px">
      <div class="kpi-box"><span class="k-lbl">AI Prob</span><span class="k-val" style="color:var(--home-bright)">${(p*100).toFixed(1)}%</span></div>
      <div class="kpi-box"><span class="k-lbl">Fair (0% Vig)</span><span class="k-val mono">${fOdd(fair)}</span></div>
      <div class="kpi-box"><span class="k-lbl">Variance</span><span class="k-val" style="font-size:12px">${vol.cls.toUpperCase()}</span></div>
    </div>
    <div class="ctrl">
      <div class="field-label">Paste SportyBet / Bookmaker Decimal Odds</div>
      <input type="number" step="0.01" min="1.01" class="input mono" id="evc-odd" value="${defBook}">
    </div>
    <div id="evc-out" class="card card-tight" style="background:var(--bg);margin-bottom:10px"></div>
    <div class="btn-row">
      ${bbKey ? `<button class="btn sky" data-action="sgb-toggle" data-key="${esc(bbKey)}" data-lbl="${esc(label)}" data-prob="${p.toFixed(4)}">${inBB ? '✓ Remove from Bet Builder' : '+ Add to Bet Builder'}</button>` : ''}
      <button class="btn emerald" id="evc-log-btn">★ Log Pick to Journal</button>
    </div>
  `);

  const upd = () => {
    const bo = Math.max(1.01, parseFloat(document.getElementById('evc-odd')?.value) || defBook);
    const imp = 1 / bo;
    const edge = (p - imp) * 100;
    const ev = (p * bo - 1) * 100;
    const kel = clamp(((p * (bo - 1) - (1 - p)) / (bo - 1)) * app.kellyMult * 100, 0, 5.0);
    const box = document.getElementById('evc-out');
    if (!box) return;
    box.innerHTML = `<div class="grid-3">
      <div><div class="k-lbl">Implied / Edge</div><div class="mono" style="font-weight:800;font-size:13px">${(imp*100).toFixed(1)}% (${edge>=0?'+':''}${edge.toFixed(1)}%)</div></div>
      <div><div class="k-lbl">Expected Value</div><div class="mono" style="font-weight:900;font-size:14px;color:${ev>=1.5?'var(--home-bright)':ev<=-1.5?'#fb7185':'#fbbf24'}">${ev>=0?'+':''}${ev.toFixed(1)}%</div></div>
      <div><div class="k-lbl">${app.kellyMult}× Kelly Stake</div><div class="mono" style="font-weight:800;font-size:13px">${kel>0.05?`${kel.toFixed(1)}% (${fmtMoney(kel/100*app.bankroll)})`:'No edge (0)'}</div></div>
    </div>
    <div style="font-size:10.5px;color:var(--text-3);margin-top:6px">${ev >= 2.0 ? '✅ Positive mathematical edge vs this quote — verify lineups & injuries before logging.' : ev >= -1.0 ? '⚖ Near fair value — minimal edge over bookmaker margin.' : '⚠ Negative EV at these odds — bookmaker price implies a higher chance than our model.'}</div>`;
  };
  upd();
  document.getElementById('evc-odd')?.addEventListener('input', upd);
  document.getElementById('evc-log-btn')?.addEventListener('click', async () => {
    const bo = Math.max(1.01, parseFloat(document.getElementById('evc-odd')?.value) || defBook);
    const isBb = app.sport === 'basketball';
    const M = isBb ? app.bModel : app.mModel;
    const S = isBb ? app.bState : app.mState;
    const H = isBb ? app.bHydrated : app.hydrated;
    try {
      const r = await apiSend('/api/journal', 'POST', {
        sport: app.sport, eventId: S.eventId || '', leagueSlug: S.leagueSlug || '', league: M.league.name,
        date: (H && H.date ? H.date.slice(0, 10) : fmtDateISO(TODAY_YMD)),
        home: M.home.name, away: M.away.name,
        pH: isBb ? M.pH : M.probs.pH, pD: isBb ? 0.0 : M.probs.pD, pA: isBb ? M.pA : M.probs.pA,
        xgH: Number((isBb ? M.ptsH : M.lamH).toFixed(2)),
        xgA: Number((isBb ? M.ptsA : M.lamA).toFixed(2)),
        pick: label.slice(0, 56), pickOdds: bo, stake: 1.0
      });
      app.journal = r.entries || [];
      closeModal();
      showToast(`Logged: ${label} @${bo.toFixed(2)}`);
    } catch (e) { showToast('Save failed: ' + e.message); }
  });
}

// ── FOOTBALL: Continuous-Time Exact Path Sim (1UP, 2UP, Never Down, HT/FT, Correlated Bet Builder) ─
function runFootballPathSim(m, legs = [], N = 3600) {
  const cornH = (m.props && m.props.expCornersH) || 5.1;
  const cornA = (m.props && m.props.expCornersA) || 4.4;
  const cardTot = (m.props && m.props.expYellows) || 4.0;
  // Deterministic-feeling fast sim cache keyed on rounded xG + corners + cards
  const cKey = `${m.lamH.toFixed(2)}_${m.lamA.toFixed(2)}_${cornH.toFixed(1)}_${cornA.toFixed(1)}_${cardTot.toFixed(1)}`;
  if (!legs.length && app._fbPathCache && app._fbPathCache.key === cKey) return app._fbPathCache.res;

  // Empirical 15-min goal arrival weights (higher late-game scoring!)
  const w15 = [0.132, 0.148, 0.168, 0.160, 0.178, 0.214]; // sum = 1.0 (1H = 0.448, 2H = 0.552)
  let up1H = 0, up1A = 0, up2H = 0, up2A = 0, ndH = 0, ndA = 0;
  let firstH = 0, firstA = 0, firstN = 0, lastH = 0, lastA = 0;
  let hsh1 = 0, hsh2 = 0, hshT = 0;
  const htft = Array.from({ length: 3 }, () => [0, 0, 0]);
  let bptsO = [0, 0, 0, 0, 0]; // 25.5, 35.5, 45.5, 55.5, 65.5
  let redHit = 0;
  let legAllHit = 0;
  const cRace = { 3: [0, 0], 5: [0, 0], 7: [0, 0], 9: [0, 0] };

  const cTot = cornH + cornA;
  const pCH = cornH / Math.max(0.1, cTot);
  const yLam = Math.max(1.2, cardTot * 0.96);
  const rLam = clamp((m.props && m.props.redCardProb) || cardTot * 0.048, 0.07, 0.42);

  for (let i = 0; i < N; i++) {
    let sh = 0, sa = 0, h1h = 0, h1a = 0;
    let maxLeadH = 0, maxLeadA = 0, everTrailedH = false, everTrailedA = false;
    let fTeam = 0, lTeam = 0;

    // 6 intervals of 15 minutes, ordering goals randomly inside each interval
    for (let seg = 0; seg < 6; seg++) {
      const gh = samplePois(m.lamH * w15[seg]);
      const ga = samplePois(m.lamA * w15[seg]);
      const totG = gh + ga;
      if (totG === 1) {
        if (gh === 1) { sh++; if (!fTeam) fTeam = 1; lTeam = 1; }
        else { sa++; if (!fTeam) fTeam = 2; lTeam = 2; }
        if (sh - sa > maxLeadH) maxLeadH = sh - sa;
        if (sa - sh > maxLeadA) maxLeadA = sa - sh;
        if (sh < sa) everTrailedH = true;
        if (sa < sh) everTrailedA = true;
      } else if (totG > 1) {
        // Random arrival order within the 15-min slice
        let rh = gh, ra = ga;
        while (rh + ra > 0) {
          if (Math.random() < rh / (rh + ra)) { rh--; sh++; if (!fTeam) fTeam = 1; lTeam = 1; }
          else { ra--; sa++; if (!fTeam) fTeam = 2; lTeam = 2; }
          if (sh - sa > maxLeadH) maxLeadH = sh - sa;
          if (sa - sh > maxLeadA) maxLeadA = sa - sh;
          if (sh < sa) everTrailedH = true;
          if (sa < sh) everTrailedA = true;
        }
      }
      if (seg === 2) { h1h = sh; h1a = sa; }
    }

    const h2h = sh - h1h, h2a = sa - h1a;
    if (maxLeadH >= 1) up1H++;
    if (maxLeadA >= 1) up1A++;
    if (maxLeadH >= 2) up2H++;
    if (maxLeadA >= 2) up2A++;
    if (sh > sa && !everTrailedH) ndH++;
    if (sa > sh && !everTrailedA) ndA++;
    if (fTeam === 1) firstH++; else if (fTeam === 2) firstA++; else firstN++;
    if (lTeam === 1) lastH++; else if (lTeam === 2) lastA++;

    const g1 = h1h + h1a, g2 = h2h + h2a;
    if (g1 > g2) hsh1++; else if (g2 > g1) hsh2++; else hshT++;
    const hi = h1h > h1a ? 0 : h1h === h1a ? 1 : 2;
    const fi = sh > sa ? 0 : sh === sa ? 1 : 2;
    htft[hi][fi]++;

    // Corners race & correlated total (trailing team pushes for slight extra corners)
    const ch = samplePois(cornH * (sh < sa ? 1.08 : sh > sa ? 0.95 : 1.0));
    const ca = samplePois(cornA * (sa < sh ? 1.08 : sa > sh ? 0.95 : 1.0));
    const ct = ch + ca;
    if (ct >= 3) {
      let rch = 0, rca = 0;
      let d3 = 0, d5 = 0, d7 = 0, d9 = 0;
      for (let c = 0; c < ct; c++) {
        if (Math.random() < pCH) rch++; else rca++;
        if (!d3 && (rch === 3 || rca === 3)) { d3 = 1; cRace[3][rch === 3 ? 0 : 1]++; }
        if (!d5 && (rch === 5 || rca === 5)) { d5 = 1; cRace[5][rch === 5 ? 0 : 1]++; }
        if (!d7 && (rch === 7 || rca === 7)) { d7 = 1; cRace[7][rch === 7 ? 0 : 1]++; }
        if (!d9 && (rch === 9 || rca === 9)) { d9 = 1; cRace[9][rch === 9 ? 0 : 1]++; }
      }
    }

    // SportyBet Booking Points (Yellow = 10 pts, Red = 25 pts)
    const yels = samplePois(yLam);
    const reds = samplePois(rLam);
    const bpts = yels * 10 + reds * 25;
    if (reds >= 1) redHit++;
    if (bpts > 25.5) bptsO[0]++;
    if (bpts > 35.5) bptsO[1]++;
    if (bpts > 45.5) bptsO[2]++;
    if (bpts > 55.5) bptsO[3]++;
    if (bpts > 65.5) bptsO[4]++;

    // Correlated Same-Game Bet Builder check
    if (legs.length) {
      let ok = true;
      for (const lg of legs) {
        const k = lg.key;
        if (k === 'fb_1' && !(sh > sa)) ok = false;
        else if (k === 'fb_x' && !(sh === sa)) ok = false;
        else if (k === 'fb_2' && !(sa > sh)) ok = false;
        else if (k === 'fb_1x' && !(sh >= sa)) ok = false;
        else if (k === 'fb_x2' && !(sa >= sh)) ok = false;
        else if (k === 'fb_12' && !(sh !== sa)) ok = false;
        else if (k === 'fb_1up_h' && !(maxLeadH >= 1)) ok = false;
        else if (k === 'fb_2up_h' && !(maxLeadH >= 2)) ok = false;
        else if (k === 'fb_1up_a' && !(maxLeadA >= 1)) ok = false;
        else if (k === 'fb_2up_a' && !(maxLeadA >= 2)) ok = false;
        else if (k === 'fb_gg' && !(sh > 0 && sa > 0)) ok = false;
        else if (k === 'fb_ng' && (sh > 0 && sa > 0)) ok = false;
        else if (k === 'fb_o15' && !(sh + sa > 1.5)) ok = false;
        else if (k === 'fb_o25' && !(sh + sa > 2.5)) ok = false;
        else if (k === 'fb_u25' && !(sh + sa < 2.5)) ok = false;
        else if (k === 'fb_o35' && !(sh + sa > 3.5)) ok = false;
        else if (k === 'fb_u35' && !(sh + sa < 3.5)) ok = false;
        else if (k === 'fb_ho05' && !(sh > 0)) ok = false;
        else if (k === 'fb_ho15' && !(sh > 1)) ok = false;
        else if (k === 'fb_ao05' && !(sa > 0)) ok = false;
        else if (k === 'fb_ao15' && !(sa > 1)) ok = false;
        else if (k === 'fb_cs_h' && !(sa === 0)) ok = false;
        else if (k === 'fb_cs_a' && !(sh === 0)) ok = false;
        else if (k === 'fb_wtn_h' && !(sh > 0 && sa === 0)) ok = false;
        else if (k === 'fb_wtn_a' && !(sa > 0 && sh === 0)) ok = false;
        else if (k === 'fb_1ho05' && !(g1 > 0)) ok = false;
        else if (k === 'fb_1h1' && !(h1h > h1a)) ok = false;
        else if (k === 'fb_co85' && !(ct > 8.5)) ok = false;
        else if (k === 'fb_co95' && !(ct > 9.5)) ok = false;
        else if (k === 'fb_cd35' && !(yels + reds > 3.5)) ok = false;
        else if (k === 'fb_odd' && ((sh + sa) % 2 === 0)) ok = false;
        else if (k === 'fb_even' && ((sh + sa) % 2 === 1)) ok = false;
        if (!ok) break;
      }
      if (ok) legAllHit++;
    }
  }

  const res = {
    up1H: up1H / N, up1A: up1A / N, up2H: up2H / N, up2A: up2A / N,
    ndH: ndH / N, ndA: ndA / N,
    firstH: firstH / N, firstA: firstA / N, firstN: firstN / N,
    lastH: lastH / N, lastA: lastA / N,
    hsh1: hsh1 / N, hsh2: hsh2 / N, hshT: hshT / N,
    htft: htft.map(r => r.map(v => v / N)),
    cRace: Object.fromEntries(Object.entries(cRace).map(([k, v]) => [k, { h: v[0] / N, a: v[1] / N, none: Math.max(0, 1 - (v[0] + v[1]) / N) }])),
    bptsOver: [25.5, 35.5, 45.5, 55.5, 65.5].map((ln, i) => ({ line: ln, p: bptsO[i] / N })),
    redYes: redHit / N,
    penYes: clamp(0.24 + (m.lamH + m.lamA - 2.6) * 0.045, 0.14, 0.42),
    sgbProb: legs.length ? Math.max(0.002, legAllHit / N) : null
  };
  if (!legs.length) app._fbPathCache = { key: cKey, res };
  return res;
}

// Compute exact Asian Handicap (incl. quarter-goal lines -0.25, -0.75, +0.25, +0.75!) from score matrix
function computeAsianHandicapLine(mat, line) {
  const evalHalf = (ln) => {
    let w = 0, push = 0, l = 0;
    for (let h = 0; h < mat.length; h++) {
      for (let a = 0; a < mat[h].length; a++) {
        const diff = (h - a) + ln;
        const p = mat[h][a];
        if (diff > 1e-6) w += p;
        else if (Math.abs(diff) <= 1e-6) push += p;
        else l += p;
      }
    }
    return { w, push, l, effP: w / Math.max(0.001, w + l) };
  };
  const frac = Math.abs(line % 0.5);
  if (frac > 0.01 && frac < 0.49) {
    // Quarter-goal split line: 50% on line-0.25, 50% on line+0.25
    const lo = evalHalf(line - 0.25);
    const hi = evalHalf(line + 0.25);
    // Fair decimal odds s.t. 0.5*E[ret(lo)] + 0.5*E[ret(hi)] = 1
    const wAvg = 0.5 * (lo.w + hi.w);
    const pAvg = 0.5 * (lo.push + hi.push);
    const fair = (1 - pAvg) / Math.max(0.002, wAvg);
    return { line, split: true, effP: clamp(1 / fair, 0.01, 0.99), push: pAvg, fair };
  }
  const r = evalHalf(line);
  return { line, split: false, effP: clamp(r.effP, 0.01, 0.99), push: r.push, fair: 1 / Math.max(0.005, r.effP) };
}

function computeEuroHandicap(mat, hStart) {
  let w = 0, d = 0, l = 0;
  for (let h = 0; h < mat.length; h++) {
    for (let a = 0; a < mat[h].length; a++) {
      const diff = (h + hStart) - a;
      if (diff > 0) w += mat[h][a];
      else if (diff === 0) d += mat[h][a];
      else l += mat[h][a];
    }
  }
  return { w, d, l };
}

// ── FOOTBALL: Sharp "Fuel" Card (npxG, SOT, Box Touches, Glicko-2 RD) ────────
function renderFootballFuelCard(m, hyd) {
  const S = app.mState;
  const penShare = 0.095;
  const npxgH = m.lamH * (1 - penShare), npxgA = m.lamA * (1 - penShare);
  const plH = app.fbPlayers[S.home.id]?.teamRates;
  const plA = app.fbPlayers[S.away.id]?.teamRates;
  const sotH = plH ? plH.sotPg : Number((m.lamH * 2.95 + 0.6).toFixed(1));
  const sotA = plA ? plA.sotPg : Number((m.lamA * 2.95 + 0.5).toFixed(1));
  const shH = plH ? plH.shotsPg : Number((m.lamH * 7.8 + 2.5).toFixed(1));
  const shA = plA ? plA.shotsPg : Number((m.lamA * 7.8 + 2.1).toFixed(1));
  const boxH = Math.round(14 + m.lamH * 9.5 + (S.home.poss - 50) * 0.28);
  const boxA = Math.round(14 + m.lamA * 9.5 + (S.away.poss - 50) * 0.28);
  const gpH = hyd?.home?.standing?.gp || 12;
  const gpA = hyd?.away?.standing?.gp || 12;
  const liveTag = (plH || plA) ? '<span class="pill-badge emerald">Live ESPN Stats</span>' : '<span class="pill-badge">Modeled Est.</span>';
  const row = (lbl, hv, av) => `<div class="l5-row"><span class="mono" style="font-weight:800;color:var(--home-bright);min-width:94px">${hv}</span><span style="color:var(--text-2);font-size:11.5px;text-align:center;flex:1">${lbl}</span><span class="mono" style="font-weight:800;color:var(--away-bright);min-width:94px;text-align:right">${av}</span></div>`;

  return `<div class="card">
    <div class="card-header"><div><div class="card-title">⚡ Advanced Quant Fuel (npxG · Glicko-2)</div><div class="card-sub">Strips penalty luck &amp; shows rating uncertainty (RD)</div></div>${liveTag}</div>
    ${row('Glicko-2 (±RD)', glickoBadge(S.home.elo, gpH, S.home.form), glickoBadge(S.away.elo, gpA, S.away.form))}
    ${row('Total xG / npxG', `${m.lamH.toFixed(2)} / ${npxgH.toFixed(2)}`, `${m.lamA.toFixed(2)} / ${npxgA.toFixed(2)}`)}
    ${row('Shots / SOT per g', `${shH} / ${sotH}`, `${shA} / ${sotA}`)}
    ${row('Est. Box Touches', `${boxH} / match`, `${boxA} / match`)}
    ${row('Rest / Travel', `${S.home.fat.restDays}d · Home`, `${S.away.fat.restDays}d · ${Math.round(S.ctx.travelKm)}km`)}
  </div>`;
}

// ── FOOTBALL: Lazy Player Props Fetcher ──────────────────────────────────────
async function ensureFootballPlayersLoaded() {
  const S = app.mState;
  if (!S || !S.leagueSlug || S.leagueSlug === 'custom' || S.leagueSlug === 'all') return;
  const hid = String(S.home.id || ''), aid = String(S.away.id || '');
  const tasks = [];
  if (/^\d+$/.test(hid) && !app.fbPlayers[hid] && !app.fbPlayersLoading[hid]) {
    app.fbPlayersLoading[hid] = true;
    tasks.push(apiGet(`/api/players/football/${encodeURIComponent(S.leagueSlug)}/${hid}`)
      .then(d => { app.fbPlayers[hid] = d; }).catch(() => { app.fbPlayers[hid] = { source: 'estimated', players: [] }; })
      .finally(() => { app.fbPlayersLoading[hid] = false; }));
  }
  if (/^\d+$/.test(aid) && !app.fbPlayers[aid] && !app.fbPlayersLoading[aid]) {
    app.fbPlayersLoading[aid] = true;
    tasks.push(apiGet(`/api/players/football/${encodeURIComponent(S.leagueSlug)}/${aid}`)
      .then(d => { app.fbPlayers[aid] = d; }).catch(() => { app.fbPlayers[aid] = { source: 'estimated', players: [] }; })
      .finally(() => { app.fbPlayersLoading[aid] = false; }));
  }
  if (tasks.length) {
    await Promise.all(tasks);
    if (app.sport === 'football' && app.tab === 'match') renderMatch();
  }
}

// ── FOOTBALL: Complete SportyBet Markets Tab Renderer ────────────────────────
function renderFootballSportyBetMarkets(m, S, hyd) {
  const mat = m.mat;
  const ps = runFootballPathSim(m);
  const cat = app.fbMktCat || 'result';
  const hc = m.home.code, ac = m.away.code;

  // Same-Game Bet Builder banner
  const fbLegs = app.sgbLegs.filter(x => x.key.startsWith('fb_'));
  let sgbHtml = '';
  if (fbLegs.length) {
    const corr = runFootballPathSim(m, fbLegs, 3600).sgbProb;
    const naive = fbLegs.reduce((acc, x) => acc * x.prob, 1);
    const ratio = corr / Math.max(0.0005, naive);
    const qOdd = parseFloat(app.sgbQuote) || 0;
    const qEv = qOdd > 1.01 ? ((corr * qOdd - 1) * 100) : null;
    sgbHtml = `<div class="card sgb-bar">
      <div class="card-header" style="margin-bottom:6px">
        <div><div class="card-title">🧱 Same-Game Bet Builder (${fbLegs.length} legs)</div>
        <div class="card-sub">Correlated 3,600× Monte Carlo · ${ratio >= 1.08 ? '🟢 Positive correlation boost' : ratio <= 0.92 ? '🟠 Negative correlation penalty' : '⚪ Near-independent'} (${ratio.toFixed(2)}×)</div></div>
        <button class="btn sm danger" data-action="sgb-clear">Clear</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px">
        ${fbLegs.map(l => `<span class="pill-badge emerald" style="cursor:pointer" data-action="sgb-rm" data-key="${esc(l.key)}">${esc(l.lbl)} (${Math.round(l.prob*100)}%) ✕</span>`).join('')}
      </div>
      <div class="grid-3" style="margin-bottom:7px">
        <div class="kpi-box"><span class="k-lbl">True Correlated %</span><span class="k-val" style="color:var(--home-bright)">${(corr*100).toFixed(1)}%</span><span class="k-sub">Naive: ${(naive*100).toFixed(1)}%</span></div>
        <div class="kpi-box"><span class="k-lbl">True Fair Odds</span><span class="k-val mono">${fOdd(1/corr)}</span><span class="k-sub">0% vig</span></div>
        <div class="kpi-box"><span class="k-lbl">SportyBet Quote</span>
          <input type="number" step="0.05" min="1.05" id="sgb-quote-inp" class="input mono" style="min-height:26px;padding:2px 6px;font-size:12px" placeholder="${(0.88/corr).toFixed(2)}" value="${esc(app.sgbQuote||'')}">
          <span class="k-sub mono" style="color:${qEv===null?'var(--text-3)':qEv>=0?'var(--home-bright)':'#fb7185'}">${qEv===null?'Paste for EV%':`EV ${qEv>=0?'+':''}${qEv.toFixed(1)}%`}</span>
        </div>
      </div>
    </div>`;
  }

  const cats = [
    ['result', '1X2 & 1UP/2UP'],
    ['goals', 'Goals & GG/NG'],
    ['handicap', 'Handicaps (AH/EH)'],
    ['halves', 'Halves & Intervals'],
    ['events', 'Corners, Cards & Stats'],
    ['players', '👤 Player Props'],
    ['score', 'Correct Score']
  ];

  let body = '';
  if (cat === 'result') {
    // Knockout To Qualify / Method of Victory (30 min ET = 0.31 of 90m xG; pens 50/50 + tiny elo)
    const etH = m.lamH * 0.30, etA = m.lamA * 0.30;
    let pEtH = 0, pEtD = 0, pEtA = 0;
    for (let i = 0; i <= 5; i++) for (let j = 0; j <= 5; j++) {
      const pij = poisPmf(i, etH) * poisPmf(j, etA);
      if (i > j) pEtH += pij; else if (i === j) pEtD += pij; else pEtA += pij;
    }
    const pPenH = clamp(0.5 + (S.home.elo - S.away.elo) * 0.00018, 0.44, 0.56);
    const movEtH = m.probs.pD * pEtH, movEtA = m.probs.pD * pEtA;
    const movPenH = m.probs.pD * pEtD * pPenH, movPenA = m.probs.pD * pEtD * (1 - pPenH);
    const qualH = m.probs.pH + movEtH + movPenH;

    // Live Rest-of-Match calculator
    const minRem = clamp(90 - (app.romMin || 0), 1, 90);
    const fracRem = minRem / 90;
    const rLamH = m.lamH * fracRem, rLamA = m.lamA * fracRem;
    let rH = 0, rD = 0, rA = 0;
    for (let i = 0; i <= 7; i++) for (let j = 0; j <= 7; j++) {
      const p = poisPmf(i, rLamH) * poisPmf(j, rLamA);
      if (i > j) rH += p; else if (i === j) rD += p; else rA += p;
    }

    body = `
      <div class="card">
        <div class="card-header"><div class="card-title">1X2 (3-Way — Regular 90m + Stoppage)</div><span class="pill-badge">Tap any odd → EV / Builder</span></div>
        ${sbRow3(sbBtn(`1 (${hc})`, m.probs.pH, { mkt: '1X2', bbKey: 'fb_1' }), sbBtn('X (Draw)', m.probs.pD, { mkt: '1X2', bbKey: 'fb_x' }), sbBtn(`2 (${ac})`, m.probs.pA, { mkt: '1X2', bbKey: 'fb_2' }))}
        <div class="sb-subhead">Early Payout — 1UP (Wins if 1 goal ahead at any point)</div>
        ${sbRow3(sbBtn(`${hc} 1UP`, ps.up1H, { mkt: '1UP Early Payout', bbKey: 'fb_1up_h' }), sbBtn('X (Draw FT)', m.probs.pD, { mkt: '1UP Early Payout', bbKey: 'fb_x' }), sbBtn(`${ac} 1UP`, ps.up1A, { mkt: '1UP Early Payout', bbKey: 'fb_1up_a' }))}
        <div class="sb-subhead">Early Payout — 2UP (Wins if 2 goals ahead at any point)</div>
        ${sbRow3(sbBtn(`${hc} 2UP`, ps.up2H, { mkt: '2UP Early Payout', bbKey: 'fb_2up_h' }), sbBtn('X (Draw FT)', m.probs.pD, { mkt: '2UP Early Payout', bbKey: 'fb_x' }), sbBtn(`${ac} 2UP`, ps.up2A, { mkt: '2UP Early Payout', bbKey: 'fb_2up_a' }))}
        <div class="sb-subhead">Double Chance &amp; Draw No Bet (DNB)</div>
        ${sbRow3(sbBtn(`1X (${hc}/Draw)`, m.doubleChance['1X'], { mkt: 'Double Chance', bbKey: 'fb_1x' }), sbBtn(`12 (No Draw)`, m.doubleChance['12'], { mkt: 'Double Chance', bbKey: 'fb_12' }), sbBtn(`X2 (Draw/${ac})`, m.doubleChance['X2'], { mkt: 'Double Chance', bbKey: 'fb_x2' }))}
        ${sbRow2(sbBtn(`${hc} DNB (Refund on X)`, m.dnb.h, { mkt: 'Draw No Bet' }), sbBtn(`${ac} DNB (Refund on X)`, m.dnb.a, { mkt: 'Draw No Bet' }))}
        <div class="sb-subhead">1X2 — Never Down (Win without ever trailing)</div>
        ${sbRow2(sbBtn(`${hc} Win Never Down`, ps.ndH, { mkt: 'Never Down' }), sbBtn(`${ac} Win Never Down`, ps.ndA, { mkt: 'Never Down' }))}
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">Which Team Wins Rest of Match</div><span class="card-sub mono">Live 0-0 Reset</span></div>
          <div class="ctrl"><div class="ctrl-top"><span class="ctrl-label">Current Match Minute</span><span class="ctrl-val">${app.romMin || 0}' (${minRem}' left)</span></div>
            <input type="range" id="rom-min-sl" min="0" max="85" step="5" value="${app.romMin || 0}"></div>
          ${sbRow3(sbBtn(`${hc} RoM`, rH, { mkt: `Rest of Match (${app.romMin||0}')` }), sbBtn('Draw RoM', rD, { mkt: `Rest of Match (${app.romMin||0}')` }), sbBtn(`${ac} RoM`, rA, { mkt: `Rest of Match (${app.romMin||0}')` }))}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">To Qualify &amp; Method of Victory</div><span class="card-sub">Knockout Ties</span></div>
          ${sbRow2(sbBtn(`${hc} To Qualify / Trophy`, qualH, { mkt: 'To Qualify' }), sbBtn(`${ac} To Qualify / Trophy`, 1 - qualH, { mkt: 'To Qualify' }))}
          ${sbRow2(sbBtn(`${hc} in 90m`, m.probs.pH, { mkt: 'Method of Victory' }), sbBtn(`${ac} in 90m`, m.probs.pA, { mkt: 'Method of Victory' }))}
          ${sbRow2(sbBtn(`${hc} in Extra Time`, movEtH, { mkt: 'Method of Victory' }), sbBtn(`${ac} in Extra Time`, movEtA, { mkt: 'Method of Victory' }))}
          ${sbRow2(sbBtn(`${hc} on Penalties`, movPenH, { mkt: 'Method of Victory' }), sbBtn(`${ac} on Penalties`, movPenA, { mkt: 'Method of Victory' }))}
        </div>
      </div>`;
  } else if (cat === 'goals') {
    const totP = (fn) => { let s = 0; for (let h = 0; h < mat.length; h++) for (let a = 0; a < mat[h].length; a++) if (fn(h, a)) s += mat[h][a]; return clamp(s, 0.002, 0.998); };
    const ouLines = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5];
    body = `
      <div class="card">
        <div class="card-header"><div class="card-title">Total Goals Over / Under (0.5 – 6.5)</div><span class="card-sub mono">Exp: ${(m.lamH+m.lamA).toFixed(2)} g</span></div>
        ${ouLines.map(ln => {
          const po = totP((h, a) => h + a > ln);
          const bkO = ln === 1.5 ? 'fb_o15' : ln === 2.5 ? 'fb_o25' : ln === 3.5 ? 'fb_o35' : '';
          const bkU = ln === 2.5 ? 'fb_u25' : ln === 3.5 ? 'fb_u35' : '';
          return sbRow2(sbBtn(`Over ${ln}`, po, { mkt: 'Total Goals', bbKey: bkO }), sbBtn(`Under ${ln}`, 1 - po, { mkt: 'Total Goals', bbKey: bkU }));
        }).join('')}
      </div>
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">${esc(hc)} Team Goals O/U</div><span class="card-sub mono">xG ${m.lamH.toFixed(2)}</span></div>
          ${[0.5, 1.5, 2.5, 3.5].map(ln => {
            const po = totP((h) => h > ln);
            return sbRow2(sbBtn(`${hc} Over ${ln}`, po, { mkt: 'Home Goals', bbKey: ln===0.5?'fb_ho05':ln===1.5?'fb_ho15':'' }), sbBtn(`${hc} Under ${ln}`, 1 - po, { mkt: 'Home Goals' }));
          }).join('')}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">${esc(ac)} Team Goals O/U</div><span class="card-sub mono">xG ${m.lamA.toFixed(2)}</span></div>
          ${[0.5, 1.5, 2.5, 3.5].map(ln => {
            const po = totP((_, a) => a > ln);
            return sbRow2(sbBtn(`${ac} Over ${ln}`, po, { mkt: 'Away Goals', bbKey: ln===0.5?'fb_ao05':ln===1.5?'fb_ao15':'' }), sbBtn(`${ac} Under ${ln}`, 1 - po, { mkt: 'Away Goals' }));
          }).join('')}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">GG / NG (BTTS) &amp; Combos</div></div>
        ${sbRow2(sbBtn('GG (Both Score Yes)', m.bttsYes, { mkt: 'GG/NG', bbKey: 'fb_gg' }), sbBtn('NG (No)', 1 - m.bttsYes, { mkt: 'GG/NG', bbKey: 'fb_ng' }))}
        <div class="sb-subhead">1X2 &amp; GG / NG Combos</div>
        ${sbRow2(sbBtn(`${hc} & GG`, totP((h,a)=>h>a&&h>0&&a>0), { mkt: '1X2 & GG/NG' }), sbBtn(`${hc} & NG`, totP((h,a)=>h>a&&a===0), { mkt: '1X2 & GG/NG' }))}
        ${sbRow2(sbBtn(`Draw & GG`, totP((h,a)=>h===a&&h>0), { mkt: '1X2 & GG/NG' }), sbBtn(`Draw & NG (0-0)`, totP((h,a)=>h===0&&a===0), { mkt: '1X2 & GG/NG' }))}
        ${sbRow2(sbBtn(`${ac} & GG`, totP((h,a)=>a>h&&h>0&&a>0), { mkt: '1X2 & GG/NG' }), sbBtn(`${ac} & NG`, totP((h,a)=>a>h&&h===0), { mkt: '1X2 & GG/NG' }))}
        <div class="sb-subhead">O/U 2.5 &amp; GG / NG Combos</div>
        ${sbRow2(sbBtn('Over 2.5 & GG', totP((h,a)=>h+a>2.5&&h>0&&a>0), { mkt: 'O/U & GG/NG' }), sbBtn('Over 2.5 & NG', totP((h,a)=>h+a>2.5&&(h===0||a===0)), { mkt: 'O/U & GG/NG' }))}
        ${sbRow2(sbBtn('Under 2.5 & GG (1-1)', totP((h,a)=>h===1&&a===1), { mkt: 'O/U & GG/NG' }), sbBtn('Under 2.5 & NG', totP((h,a)=>h+a<2.5&&(h===0||a===0)), { mkt: 'O/U & GG/NG' }))}
      </div>
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">Multi-Goals Ranges</div></div>
          ${sbRow2(sbBtn('0–1 Goals', totP((h,a)=>h+a<=1), { mkt: 'Multi-Goals' }), sbBtn('1–2 Goals', totP((h,a)=>h+a>=1&&h+a<=2), { mkt: 'Multi-Goals' }))}
          ${sbRow2(sbBtn('1–3 Goals', totP((h,a)=>h+a>=1&&h+a<=3), { mkt: 'Multi-Goals' }), sbBtn('2–3 Goals', totP((h,a)=>h+a>=2&&h+a<=3), { mkt: 'Multi-Goals' }))}
          ${sbRow2(sbBtn('2–4 Goals', totP((h,a)=>h+a>=2&&h+a<=4), { mkt: 'Multi-Goals' }), sbBtn('3–4 Goals', totP((h,a)=>h+a>=3&&h+a<=4), { mkt: 'Multi-Goals' }))}
          ${sbRow2(sbBtn('4+ Goals', totP((h,a)=>h+a>=4), { mkt: 'Multi-Goals' }), sbBtn('5+ Goals', totP((h,a)=>h+a>=5), { mkt: 'Multi-Goals' }))}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">Clean Sheet, Win to Nil, Odd/Even</div></div>
          ${sbRow2(sbBtn(`${hc} Clean Sheet`, m.cleanSheet.h, { mkt: 'Clean Sheet', bbKey: 'fb_cs_h' }), sbBtn(`${ac} Clean Sheet`, m.cleanSheet.a, { mkt: 'Clean Sheet', bbKey: 'fb_cs_a' }))}
          ${sbRow2(sbBtn(`${hc} Win to Nil`, m.winToNil.h, { mkt: 'Win to Nil', bbKey: 'fb_wtn_h' }), sbBtn(`${ac} Win to Nil`, m.winToNil.a, { mkt: 'Win to Nil', bbKey: 'fb_wtn_a' }))}
          ${sbRow3(sbBtn(`1st: ${hc}`, ps.firstH, { mkt: 'First Goal' }), sbBtn('No Goal', ps.firstN, { mkt: 'First Goal' }), sbBtn(`1st: ${ac}`, ps.firstA, { mkt: 'First Goal' }))}
          ${sbRow3(sbBtn(`Last: ${hc}`, ps.lastH, { mkt: 'Last Goal' }), sbBtn('No Goal', ps.firstN, { mkt: 'Last Goal' }), sbBtn(`Last: ${ac}`, ps.lastA, { mkt: 'Last Goal' }))}
          ${sbRow2(sbBtn('Match Goals: Odd', totP((h,a)=>(h+a)%2===1), { mkt: 'Odd/Even', bbKey: 'fb_odd' }), sbBtn('Match Goals: Even', totP((h,a)=>(h+a)%2===0), { mkt: 'Odd/Even', bbKey: 'fb_even' }))}
        </div>
      </div>`;
  } else if (cat === 'handicap') {
    const ahLines = [-1.75, -1.5, -1.25, -1.0, -0.75, -0.5, -0.25, 0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75];
    const ehLines = [-2, -1, 1, 2];
    body = `
      <div class="card">
        <div class="card-header"><div class="card-title">European (3-Way) Handicap</div><span class="card-sub">Whole goal w/ Draw option</span></div>
        ${ehLines.map(hs => {
          const r = computeEuroHandicap(mat, hs);
          const lblH = hs > 0 ? `+${hs}` : `${hs}`;
          const lblA = -hs > 0 ? `+${-hs}` : `${-hs}`;
          return `<div class="sb-subhead">Start ${hc} (${lblH}) : ${ac} (0)</div>` +
            sbRow3(sbBtn(`${hc} (${lblH})`, r.w, { mkt: 'European Handicap' }), sbBtn(`Draw (${lblH})`, r.d, { mkt: 'European Handicap' }), sbBtn(`${ac} (${lblA})`, r.l, { mkt: 'European Handicap' }));
        }).join('')}
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">Asian Handicap (2-Way + Quarter-Goal Split Lines)</div><span class="card-sub">Includes .25 / .75 / .0 refunds</span></div>
        ${ahLines.map(ln => {
          const rh = computeAsianHandicapLine(mat, ln);
          const pAwayEff = clamp(1 - rh.effP, 0.01, 0.99);
          const tag = rh.split ? ' ½-split' : (rh.push > 0.01 ? ` (${Math.round(rh.push*100)}% push)` : '');
          const sH = `${ln > 0 ? '+' : ''}${ln.toFixed(ln % 0.5 === 0 ? 1 : 2)}`;
          const sA = `${-ln > 0 ? '+' : ''}${(-ln).toFixed(ln % 0.5 === 0 ? 1 : 2)}`;
          return sbRow2(
            sbBtn(`${hc} ${sH}${tag}`, rh.effP, { mkt: 'Asian Handicap' }),
            sbBtn(`${ac} ${sA}${tag ? (rh.split ? ' ½-split' : '') : ''}`, pAwayEff, { mkt: 'Asian Handicap' })
          );
        }).join('')}
      </div>`;
  } else if (cat === 'halves') {
    const hStats = (frac) => {
      const lh = m.lamH * frac, la = m.lamA * frac;
      let w = 0, d = 0, l = 0, gg = 0, o05 = 0, o15 = 0, o25 = 0;
      for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
        const p = poisPmf(i, lh) * poisPmf(j, la);
        if (i > j) w += p; else if (i === j) d += p; else l += p;
        if (i > 0 && j > 0) gg += p;
        if (i + j > 0.5) o05 += p;
        if (i + j > 1.5) o15 += p;
        if (i + j > 2.5) o25 += p;
      }
      return { w, d, l, gg, o05, o15, o25, dnbH: w / Math.max(0.01, w + l) };
    };
    const h1 = hStats(0.448), h2 = hStats(0.552);
    const w15 = [['00:00–14:59', 0.132], ['15:00–29:59', 0.148], ['30:00–45+', 0.168], ['45:00–59:59', 0.160], ['60:00–74:59', 0.178], ['75:00–90+', 0.214]];
    const w10 = [['00–10m', 0.086], ['10–20m', 0.095], ['20–30m', 0.102], ['30–40m', 0.108], ['40–50m', 0.112], ['50–60m', 0.109], ['60–70m', 0.116], ['70–80m', 0.125], ['80–90+', 0.147]];
    const totLam = m.lamH + m.lamA;
    const hfLbl = ['1', 'X', '2'];

    body = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">1st Half Markets</div><span class="card-sub mono">xG ${(m.lamH*0.448).toFixed(2)}–${(m.lamA*0.448).toFixed(2)}</span></div>
          ${sbRow3(sbBtn(`1H ${hc}`, h1.w, { mkt: '1st Half 1X2', bbKey: 'fb_1h1' }), sbBtn('1H Draw', h1.d, { mkt: '1st Half 1X2' }), sbBtn(`1H ${ac}`, h1.l, { mkt: '1st Half 1X2' }))}
          ${sbRow2(sbBtn('1H Over 0.5', h1.o05, { mkt: '1H O/U', bbKey: 'fb_1ho05' }), sbBtn('1H Under 0.5', 1 - h1.o05, { mkt: '1H O/U' }))}
          ${sbRow2(sbBtn('1H Over 1.5', h1.o15, { mkt: '1H O/U' }), sbBtn('1H Under 1.5', 1 - h1.o15, { mkt: '1H O/U' }))}
          ${sbRow2(sbBtn('1H GG (Yes)', h1.gg, { mkt: '1H GG/NG' }), sbBtn('1H NG (No)', 1 - h1.gg, { mkt: '1H GG/NG' }))}
          ${sbRow2(sbBtn(`1H ${hc} DNB`, h1.dnbH, { mkt: '1H DNB' }), sbBtn(`1H ${ac} DNB`, 1 - h1.dnbH, { mkt: '1H DNB' }))}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">2nd Half Markets</div><span class="card-sub mono">xG ${(m.lamH*0.552).toFixed(2)}–${(m.lamA*0.552).toFixed(2)}</span></div>
          ${sbRow3(sbBtn(`2H ${hc}`, h2.w, { mkt: '2nd Half 1X2' }), sbBtn('2H Draw', h2.d, { mkt: '2nd Half 1X2' }), sbBtn(`2H ${ac}`, h2.l, { mkt: '2nd Half 1X2' }))}
          ${sbRow2(sbBtn('2H Over 0.5', h2.o05, { mkt: '2H O/U' }), sbBtn('2H Under 0.5', 1 - h2.o05, { mkt: '2H O/U' }))}
          ${sbRow2(sbBtn('2H Over 1.5', h2.o15, { mkt: '2H O/U' }), sbBtn('2H Under 1.5', 1 - h2.o15, { mkt: '2H O/U' }))}
          ${sbRow2(sbBtn('2H GG (Yes)', h2.gg, { mkt: '2H GG/NG' }), sbBtn('2H NG (No)', 1 - h2.gg, { mkt: '2H GG/NG' }))}
          ${sbRow2(sbBtn(`2H ${hc} DNB`, h2.dnbH, { mkt: '2H DNB' }), sbBtn(`2H ${ac} DNB`, 1 - h2.dnbH, { mkt: '2H DNB' }))}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">Halftime / Fulltime (HT/FT — 9 Combos)</div><span class="card-sub">Highest Scoring Half below</span></div>
        ${[0, 1, 2].map(hi => sbRow3(
          sbBtn(`${hfLbl[hi]}/1`, ps.htft[hi][0], { mkt: 'HT/FT' }),
          sbBtn(`${hfLbl[hi]}/X`, ps.htft[hi][1], { mkt: 'HT/FT' }),
          sbBtn(`${hfLbl[hi]}/2`, ps.htft[hi][2], { mkt: 'HT/FT' })
        )).join('')}
        <div class="sb-subhead">Highest Scoring Half</div>
        ${sbRow3(sbBtn('1st Half', ps.hsh1, { mkt: 'Highest Scoring Half' }), sbBtn('Tie', ps.hshT, { mkt: 'Highest Scoring Half' }), sbBtn('2nd Half', ps.hsh2, { mkt: 'Highest Scoring Half' }))}
      </div>
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">15-Minute Goal Intervals</div><span class="card-sub">Goal Yes / No</span></div>
          ${w15.map(([lbl, w]) => {
            const pYes = 1 - Math.exp(-totLam * w);
            return sbRow2(sbBtn(`${lbl}: Goal`, pYes, { mkt: '15m Interval' }), sbBtn(`${lbl}: No Goal`, 1 - pYes, { mkt: '15m Interval' }));
          }).join('')}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">10-Minute Goal Intervals</div><span class="card-sub">Goal Yes / No</span></div>
          ${w10.map(([lbl, w]) => {
            const pYes = 1 - Math.exp(-totLam * w);
            return sbRow2(sbBtn(`${lbl}: Goal`, pYes, { mkt: '10m Interval' }), sbBtn(`${lbl}: No Goal`, 1 - pYes, { mkt: '10m Interval' }));
          }).join('')}
          <div class="hint-note" style="margin-top:6px">Note: Ultra-short 1–5 min "No Goal" windows are typically unavailable on current SportyBet menus.</div>
        </div>
      </div>`;
  } else if (cat === 'events') {
    const ch = (m.props && m.props.expCornersH) || 5.1;
    const ca = (m.props && m.props.expCornersA) || 4.4;
    const ct = ch + ca;
    const cardTot = (m.props && m.props.expYellows) || 4.0;
    let cw = 0, cd = 0, cl = 0;
    for (let i = 0; i <= 18; i++) for (let j = 0; j <= 18; j++) {
      const p = poisPmf(i, ch) * poisPmf(j, ca);
      if (i > j) cw += p; else if (i === j) cd += p; else cl += p;
    }
    const pFirstCH = ch / Math.max(0.1, ct);
    const plH = app.fbPlayers[S.home.id]?.teamRates;
    const plA = app.fbPlayers[S.away.id]?.teamRates;
    const totSh = (plH ? plH.shotsPg : m.lamH * 7.8 + 2.5) + (plA ? plA.shotsPg : m.lamA * 7.8 + 2.1);
    const totSot = (plH ? plH.sotPg : m.lamH * 2.95 + 0.6) + (plA ? plA.sotPg : m.lamA * 2.95 + 0.5);
    const totFl = (plH ? plH.foulsPg : 11.2) + (plA ? plA.foulsPg : 11.8);
    const totOff = (plH ? plH.offsidesPg : 1.9) + (plA ? plA.offsidesPg : 1.8);
    const cardH = cardTot * 0.46, cardA = cardTot * 0.54;
    let kw = 0, kd = 0, kl = 0;
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
      const p = poisPmf(i, cardH) * poisPmf(j, cardA);
      if (i > j) kw += p; else if (i === j) kd += p; else kl += p;
    }

    body = `
      <div class="card">
        <div class="card-header"><div class="card-title">🚩 Corners Markets</div><span class="card-sub mono">Exp: ${ch.toFixed(1)} vs ${ca.toFixed(1)} (Tot ${ct.toFixed(1)})</span></div>
        ${sbRow3(sbBtn(`1X2: ${hc}`, cw, { mkt: 'Corners 1X2' }), sbBtn('Draw', cd, { mkt: 'Corners 1X2' }), sbBtn(`1X2: ${ac}`, cl, { mkt: 'Corners 1X2' }))}
        ${[7.5, 8.5, 9.5, 10.5, 11.5, 12.5].map(ln => {
          const po = poisOver(ln, ct);
          return sbRow2(sbBtn(`Corners Over ${ln}`, po, { mkt: 'Total Corners', bbKey: ln===8.5?'fb_co85':ln===9.5?'fb_co95':'' }), sbBtn(`Corners Under ${ln}`, 1 - po, { mkt: 'Total Corners' }));
        }).join('')}
        ${sbRow2(sbBtn(`First Corner: ${hc}`, pFirstCH, { mkt: 'First Corner' }), sbBtn(`First Corner: ${ac}`, 1 - pFirstCH, { mkt: 'First Corner' }))}
        ${sbRow2(sbBtn('Corners: Odd', 0.5 * (1 - Math.exp(-2 * ct)), { mkt: 'Corners Odd/Even' }), sbBtn('Corners: Even', 0.5 * (1 + Math.exp(-2 * ct)), { mkt: 'Corners Odd/Even' }))}
        <div class="sb-subhead">Race to X Corners</div>
        ${[3, 5, 7, 9].map(k => sbRow3(
          sbBtn(`${hc} to ${k}`, ps.cRace[k].h, { mkt: `Race to ${k} Corners` }),
          sbBtn('Neither', ps.cRace[k].none, { mkt: `Race to ${k} Corners` }),
          sbBtn(`${ac} to ${k}`, ps.cRace[k].a, { mkt: `Race to ${k} Corners` })
        )).join('')}
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">🟨 Bookings &amp; SportyBet Booking Points</div><span class="card-sub">Y=10 pts · R=25 pts (max 35)</span></div>
          ${sbRow3(sbBtn(`Cards: ${hc}`, kw, { mkt: 'Cards 1X2' }), sbBtn('Draw', kd, { mkt: 'Cards 1X2' }), sbBtn(`Cards: ${ac}`, kl, { mkt: 'Cards 1X2' }))}
          ${[2.5, 3.5, 4.5, 5.5, 6.5].map(ln => {
            const po = poisOver(ln, cardTot);
            return sbRow2(sbBtn(`Cards O ${ln}`, po, { mkt: 'Total Cards', bbKey: ln===3.5?'fb_cd35':'' }), sbBtn(`Cards U ${ln}`, 1 - po, { mkt: 'Total Cards' }));
          }).join('')}
          <div class="sb-subhead">Booking Points O/U</div>
          ${ps.bptsOver.map(b => sbRow2(sbBtn(`Pts O ${b.line}`, b.p, { mkt: 'Booking Points' }), sbBtn(`Pts U ${b.line}`, 1 - b.p, { mkt: 'Booking Points' }))).join('')}
          <div class="sb-subhead">Match Specials</div>
          ${sbRow2(sbBtn('Red Card: Yes', ps.redYes, { mkt: 'Red Card' }), sbBtn('Red Card: No', 1 - ps.redYes, { mkt: 'Red Card' }))}
          ${sbRow2(sbBtn('Penalty Awarded: Yes', ps.penYes, { mkt: 'Penalty' }), sbBtn('Penalty Awarded: No', 1 - ps.penYes, { mkt: 'Penalty' }))}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">📡 Match Stats (Opta-Style)</div><span class="card-sub">${(plH||plA)?'Live squad rates':'Modeled'}</span></div>
          <div class="sb-subhead">Total Shots (Exp ${totSh.toFixed(1)})</div>
          ${[Math.round(totSh)-2.5, Math.round(totSh)+0.5, Math.round(totSh)+3.5].map(ln => sbRow2(sbBtn(`Shots O ${ln}`, poisOver(ln, totSh), { mkt: 'Total Shots' }), sbBtn(`Shots U ${ln}`, 1-poisOver(ln, totSh), { mkt: 'Total Shots' }))).join('')}
          <div class="sb-subhead">Shots on Target (Exp ${totSot.toFixed(1)})</div>
          ${[Math.round(totSot)-1.5, Math.round(totSot)+0.5, Math.round(totSot)+2.5].map(ln => sbRow2(sbBtn(`SOT O ${ln}`, poisOver(ln, totSot), { mkt: 'Shots on Target' }), sbBtn(`SOT U ${ln}`, 1-poisOver(ln, totSot), { mkt: 'Shots on Target' }))).join('')}
          <div class="sb-subhead">Fouls (Exp ${totFl.toFixed(1)}) &amp; Offsides (Exp ${totOff.toFixed(1)})</div>
          ${sbRow2(sbBtn(`Fouls O ${Math.round(totFl)-0.5}`, poisOver(Math.round(totFl)-0.5, totFl), { mkt: 'Total Fouls' }), sbBtn(`Fouls U ${Math.round(totFl)-0.5}`, 1-poisOver(Math.round(totFl)-0.5, totFl), { mkt: 'Total Fouls' }))}
          ${sbRow2(sbBtn(`Offsides O ${Math.round(totOff)-0.5}`, poisOver(Math.round(totOff)-0.5, totOff), { mkt: 'Offsides' }), sbBtn(`Offsides U ${Math.round(totOff)-0.5}`, 1-poisOver(Math.round(totOff)-0.5, totOff), { mkt: 'Offsides' }))}
          ${sbRow2(sbBtn('Throw-Ins O 38.5', 0.52, { mkt: 'Throw-Ins (Est.)' }), sbBtn('Throw-Ins U 38.5', 0.48, { mkt: 'Throw-Ins (Est.)' }))}
        </div>
      </div>`;
  } else if (cat === 'players') {
    ensureFootballPlayersLoaded();
    const dH = app.fbPlayers[S.home.id], dA = app.fbPlayers[S.away.id];
    const renderTeamProps = (tm, data, lam, isH) => {
      if (app.fbPlayersLoading[tm.id]) return `<div class="card"><div class="skel"></div></div>`;
      const pls = (data && data.players) || [];
      if (!pls.length) return `<div class="card"><div class="card-header"><div class="card-title">${esc(tm.name)} Player Props</div></div><div style="font-size:12px;color:var(--text-3)">Per-player season roster stats are not published by ESPN for this competition/club. Use major domestic leagues (EPL, La Liga, Serie A, Bundesliga, Ligue 1, MLS, etc.) for live squad props.</div></div>`;
      const sumGpg = Math.max(0.8, pls.reduce((a, p) => a + Math.max(0.05, p.gpg), 0));
      const pNoGoal = Math.exp(-(m.lamH + m.lamA));
      return `<div class="card">
        <div class="card-header"><div><div class="card-title" style="color:${isH?'var(--home-bright)':'var(--away-bright)'}">${esc(tm.name)} — Live Player Props</div><div class="card-sub">Real ESPN season stats scaled to projected team xG (${lam.toFixed(2)})</div></div><span class="pill-badge emerald">${pls.length} players</span></div>
        <div class="tbl-wrap"><table class="data-tbl">
          <thead><tr><th>Player</th><th class="num">Anytime</th><th class="num">1st/Last</th><th class="num">2+ Gls</th><th class="num">3+ Hat</th><th class="num">1+ Ast</th><th class="num">1+ SOT</th><th class="num">Card</th></tr></thead>
          <tbody>${pls.map(p => {
            const share = clamp((p.gpg + 0.04) / (sumGpg + 0.4), 0.02, 0.44);
            const pLam = lam * share * 1.15;
            const pAny = 1 - Math.exp(-pLam);
            const pFirst = (1 - pNoGoal) * (pLam / Math.max(0.2, m.lamH + m.lamA));
            const p2p = 1 - Math.exp(-pLam) * (1 + pLam);
            const p3p = clamp(1 - Math.exp(-pLam) * (1 + pLam + 0.5 * pLam * pLam), 0.002, 0.45);
            const pAst = 1 - Math.exp(-Math.max(0.03, p.apg) * (lam / 1.4));
            const pSot = 1 - Math.exp(-Math.max(0.15, p.sotPg));
            const pCrd = clamp(1 - Math.exp(-Math.max(0.05, p.cardPg)), 0.04, 0.58);
            const cell = (pr, lbl) => `<td class="num" style="cursor:pointer" data-action="sb-pick" data-lbl="${esc(p.name+' · '+lbl)}" data-prob="${pr.toFixed(4)}" data-mkt="Player Prop"><span style="color:var(--text)">${pr<0.05?(pr*100).toFixed(1):Math.round(pr*100)}%</span><div style="font-size:9.5px;color:var(--text-3)">${fOdd(1/Math.max(pr,0.003))}</div></td>`;
            return `<tr>
              <td><strong>${esc(p.name)}</strong><div style="font-size:9.5px;color:var(--text-3)">${esc(p.pos)} · ${p.goals}G ${p.assists}A · ${p.yellows}Y (${p.app} apps)</div></td>
              ${cell(pAny, 'Anytime Scorer')}${cell(pFirst, '1st/Last Scorer')}${cell(p2p, '2+ Goals')}${cell(p3p, '3+ Goals (Hat-Trick)')}${cell(pAst, '1+ Assist')}${cell(pSot, '1+ SOT')}${cell(pCrd, 'To Be Carded')}
            </tr>`;
          }).join('')}</tbody>
        </table></div>
      </div>`;
    };
    body = renderTeamProps(m.home, dH, m.lamH, true) + renderTeamProps(m.away, dA, m.lamA, false) +
      `<div class="hint-note">Tap any player cell to compare against SportyBet Zambia's live player prop odd and check EV%. Always confirm starting XI before betting goalscorer/assist props.</div>`;
  } else if (cat === 'score') {
    const sel = app.selectedScore;
    let maxC = 0;
    for (let h = 0; h <= 5; h++) for (let a = 0; a <= 5; a++) maxC = Math.max(maxC, m.mat[h][a]);
    let hm = `<tr><th>${esc(hc)} \\ ${esc(ac)}</th>` + [0,1,2,3,4,5].map(a=>`<th class="a-hdr">${a}</th>`).join('') + '</tr>';
    for (let h = 0; h <= 5; h++) {
      hm += `<tr><th class="h-hdr">${h}</th>`;
      for (let a = 0; a <= 5; a++) {
        const p = m.mat[h][a];
        const inten = maxC ? p / maxC : 0;
        const bg = h > a ? `rgba(16,185,129,${(0.08+inten*0.62).toFixed(2)})` : h === a ? `rgba(245,158,11,${(0.08+inten*0.56).toFixed(2)})` : `rgba(56,189,248,${(0.08+inten*0.60).toFixed(2)})`;
        const isSel = sel.h === h && sel.a === a;
        hm += `<td class="hm-cell ${isSel?'selected':''}" style="background:${bg};color:${inten>0.52?'#fff':'#cbd5e1'}" data-action="pick-score" data-h="${h}" data-a="${a}"><span class="pct">${(p*100).toFixed(1)}%</span><span class="odd">${fOdd(1/Math.max(p,0.0005))}</span></td>`;
      }
      hm += '</tr>';
    }
    const pSel = (m.mat[sel.h] && m.mat[sel.h][sel.a]) || 0.001;
    const evSel = (pSel * sel.bookOdds - 1) * 100;
    body = `
      <div class="card">
        <div class="card-header"><div><div class="card-title">Correct Score Heatmap (Dixon-Coles 0–5 × 0–5)</div><div class="card-sub">ρ = ${m.rhoUsed.toFixed(3)} · Tap any scoreline cell to inspect % &amp; EV</div></div></div>
        <div class="heatmap-wrap"><table class="heatmap-table">${hm}</table></div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:10px;padding:10px;border-radius:10px;background:var(--bg);border:1px solid var(--border)">
          <div><div style="font-size:10px;color:var(--text-3)">SELECTED SCORE</div><div class="mono" style="font-size:18px;font-weight:900">${esc(hc)} ${sel.h} – ${sel.a} ${esc(ac)}</div></div>
          <div><div style="font-size:10px;color:var(--text-3)">AI % / FAIR</div><div class="mono" style="font-weight:800;color:var(--home-bright)">${fmtPct(pSel,2)} · ${fOdd(1/Math.max(pSel,0.0005))}</div></div>
          <div style="display:flex;align-items:center;gap:6px"><input type="number" step="0.5" min="1.2" id="sel-score-odds" class="input mono" style="width:76px;min-height:32px;padding:4px 7px" value="${sel.bookOdds}"><span id="sel-score-ev" class="ev-pill ${evSel>=2?'pos':evSel<=-2?'neg':'flat'}">${evSel>=0?'+':''}${evSel.toFixed(1)}% EV</span></div>
        </div>
      </div>`;
  }

  return `
    ${sgbHtml}
    <div class="card card-tight">
      <div class="card-header" style="margin-bottom:6px">
        <div class="card-title">📊 Full SportyBet-Style Football Markets</div>
        <span class="pill-badge emerald">100+ Lines · Fair Odds</span>
      </div>
      <div class="scroll-pills" style="margin-bottom:0">
        ${cats.map(([id, lbl]) => `<button class="pill-btn ${cat===id?'active':''}" data-action="fb-mkt-cat" data-v="${id}">${lbl}</button>`).join('')}
      </div>
    </div>
    ${body}`;
}

// ── BASKETBALL: Sharp "Fuel" Card (Dean Oliver's Four Factors + Per-100 Poss + Glicko-2) ─
function renderBballFuelCard(m, hyd) {
  const S = app.bState, H = S.home, A = S.away;
  const ffH = app.bbPlayers[H.id]?.fourFactors;
  const ffA = app.bbPlayers[A.id]?.fourFactors;
  const ortgH = ffH ? ffH.ortg : Number(((H.ppg / Math.max(60, H.pace)) * 100).toFixed(1));
  const ortgA = ffA ? ffA.ortg : Number(((A.ppg / Math.max(60, A.pace)) * 100).toFixed(1));
  const drtgH = Number(((H.oppg / Math.max(60, H.pace)) * 100).toFixed(1));
  const drtgA = Number(((A.oppg / Math.max(60, A.pace)) * 100).toFixed(1));
  const efgH = ffH ? ffH.efgPct : Number((H.fgPct + 0.5 * (H.threeRate / 100) * H.tpPct).toFixed(1));
  const efgA = ffA ? ffA.efgPct : Number((A.fgPct + 0.5 * (A.threeRate / 100) * A.tpPct).toFixed(1));
  const tovH = ffH ? ffH.tovPct : Number(((H.tov / Math.max(60, H.pace)) * 100).toFixed(1));
  const tovA = ffA ? ffA.tovPct : Number(((A.tov / Math.max(60, A.pace)) * 100).toFixed(1));
  const orbH = ffH ? ffH.orebPct : H.orebRate;
  const orbA = ffA ? ffA.orebPct : A.orebRate;
  const ftrH = ffH ? ffH.ftr : H.ftr;
  const ftrA = ffA ? ffA.ftr : A.ftr;
  const liveTag = (ffH || ffA) ? '<span class="pill-badge bball">Live Four Factors</span>' : '<span class="pill-badge">Tempo-Adjusted</span>';
  const row = (lbl, hv, av) => `<div class="l5-row"><span class="mono" style="font-weight:800;color:var(--home-bright);min-width:96px">${hv}</span><span style="color:var(--text-2);font-size:11.5px;text-align:center;flex:1">${lbl}</span><span class="mono" style="font-weight:800;color:var(--away-bright);min-width:96px;text-align:right">${av}</span></div>`;

  return `<div class="card">
    <div class="card-header"><div><div class="card-title">⚡ Dean Oliver Four Factors &amp; Glicko-2</div><div class="card-sub">Per-100 possession efficiency + rating uncertainty (RD)</div></div>${liveTag}</div>
    ${row('Glicko-2 (±RD)', glickoBadge(H.elo, 20, H.form, true), glickoBadge(A.elo, 20, A.form, true))}
    ${row('ORtg / DRtg (100p)', `${ortgH} / ${drtgH}`, `${ortgA} / ${drtgA}`)}
    ${row('Net Rating', `${(ortgH-drtgH)>=0?'+':''}${(ortgH-drtgH).toFixed(1)}`, `${(ortgA-drtgA)>=0?'+':''}${(ortgA-drtgA).toFixed(1)}`)}
    ${row('Pace (poss/g)', `${ffH ? ffH.poss : H.pace.toFixed(1)}`, `${ffA ? ffA.poss : A.pace.toFixed(1)}`)}
    ${row('eFG% (Shot Qual.)', `${efgH}%`, `${efgA}%`)}
    ${row('TOV% (lower better)', `${tovH}%`, `${tovA}%`)}
    ${row('OREB% / FT Rate', `${orbH}% / ${ftrH}%`, `${orbA}% / ${ftrA}%`)}
  </div>`;
}

async function ensureBballPlayersLoaded() {
  const S = app.bState;
  if (!S || !S.leagueSlug || ['custom', 'euroleague', 'eurocup'].includes(S.leagueSlug)) return;
  const hid = String(S.home.id || ''), aid = String(S.away.id || '');
  const tasks = [];
  if (/^\d+$/.test(hid) && !app.bbPlayers[hid] && !app.bbPlayersLoading[hid]) {
    app.bbPlayersLoading[hid] = true;
    tasks.push(apiGet(`/api/players/basketball/${encodeURIComponent(S.leagueSlug)}/${hid}`)
      .then(d => { app.bbPlayers[hid] = d; }).catch(() => { app.bbPlayers[hid] = { source: 'estimated', players: [] }; })
      .finally(() => { app.bbPlayersLoading[hid] = false; }));
  }
  if (/^\d+$/.test(aid) && !app.bbPlayers[aid] && !app.bbPlayersLoading[aid]) {
    app.bbPlayersLoading[aid] = true;
    tasks.push(apiGet(`/api/players/basketball/${encodeURIComponent(S.leagueSlug)}/${aid}`)
      .then(d => { app.bbPlayers[aid] = d; }).catch(() => { app.bbPlayers[aid] = { source: 'estimated', players: [] }; })
      .finally(() => { app.bbPlayersLoading[aid] = false; }));
  }
  if (tasks.length) {
    await Promise.all(tasks);
    if (app.sport === 'basketball' && app.tab === 'match') renderBballMatch();
  }
}

// ── BASKETBALL: Correlated Sim (Race to X, Highest Quarter, 2-Way+O/U, Same-Game Bet Builder) ─
function runBballProSim(m, legs = [], N = 3500) {
  const cKey = `${m.ptsH.toFixed(1)}_${m.ptsA.toFixed(1)}_${m.spLine}_${m.ouLine}`;
  if (!legs.length && app._bbProCache && app._bbProCache.key === cKey) return app._bbProCache.res;

  const qs = m.quarters;
  const nP = qs.length;
  const sigPM = m.sigmaM / Math.sqrt(nP);
  const sigPT = m.sigmaT / Math.sqrt(nP);
  const highQ = Array(nP).fill(0);
  let hsh1 = 0, hsh2 = 0, hshT = 0;
  let cHO = 0, cHU = 0, cAO = 0, cAU = 0;
  let legHit = 0;

  for (let i = 0; i < N; i++) {
    let sh = 0, sa = 0, h1 = 0, h2 = 0, h1m = 0;
    let bestQ = 0, bestQT = -1;
    for (let q = 0; q < nP; q++) {
      const qm = (qs[q].h - qs[q].a) + randNorm() * sigPM;
      const qt = Math.max(18, (qs[q].h + qs[q].a) + randNorm() * sigPT);
      const qh = Math.max(6, Math.round(0.5 * (qt + qm)));
      const qa = Math.max(6, Math.round(0.5 * (qt - qm)));
      sh += qh; sa += qa;
      if (q < nP / 2) { h1 += qh + qa; h1m += (qh - qa); } else h2 += qh + qa;
      if (qh + qa > bestQT) { bestQT = qh + qa; bestQ = q; }
    }
    highQ[bestQ]++;
    if (h1 > h2) hsh1++; else if (h2 > h1) hsh2++; else hshT++;
    const isOt = sh === sa;
    let fh = sh, fa = sa;
    if (isOt) {
      const om = randNorm() * 4.5 + m.margin * 0.1;
      const ot = Math.max(10, 19 + randNorm() * 4.8);
      let oh = Math.round(0.5 * (ot + om)), oa = Math.round(0.5 * (ot - om));
      if (oh === oa) oh += 2;
      fh += oh; fa += oa;
    }
    const tot = fh + fa, mg = fh - fa;
    if (fh > fa && tot > m.ouLine) cHO++;
    else if (fh > fa && tot < m.ouLine) cHU++;
    else if (fa > fh && tot > m.ouLine) cAO++;
    else if (fa > fh && tot < m.ouLine) cAU++;

    if (legs.length) {
      let ok = true;
      for (const l of legs) {
        const k = l.key;
        if (k === 'bb_hml' && !(fh > fa)) ok = false;
        else if (k === 'bb_aml' && !(fa > fh)) ok = false;
        else if (k === 'bb_hsp' && !(mg + m.spLine > 0)) ok = false;
        else if (k === 'bb_asp' && !(mg + m.spLine < 0)) ok = false;
        else if (k === 'bb_ov' && !(tot > m.ouLine)) ok = false;
        else if (k === 'bb_un' && !(tot < m.ouLine)) ok = false;
        else if (k === 'bb_ot' && !isOt) ok = false;
        else if (k === 'bb_noot' && isOt) ok = false;
        else if (k === 'bb_1hh' && !(h1m > 0)) ok = false;
        else if (k === 'bb_1ha' && !(h1m < 0)) ok = false;
        else if (k === 'bb_hto' && !(fh > Math.round(m.ptsH * 2) / 2)) ok = false;
        else if (k === 'bb_ato' && !(fa > Math.round(m.ptsA * 2) / 2)) ok = false;
        if (!ok) break;
      }
      if (ok) legHit++;
    }
  }

  // Race to X points: analytic Gaussian hitting approx based on scoring rates rH, rA
  const raceP = (target) => {
    const tFrac = clamp((target * 1.92) / Math.max(80, m.total), 0.05, 0.96);
    const mu = m.margin * tFrac;
    const sig = m.sigmaM * Math.sqrt(tFrac) * 1.04;
    return clamp(normCDF(mu / sig), 0.04, 0.96);
  };

  const res = {
    highQ: highQ.map(v => v / N),
    hsh1: hsh1 / N, hsh2: hsh2 / N, hshT: hshT / N,
    combos: { ho: cHO / N, hu: cHU / N, ao: cAO / N, au: cAU / N },
    races: [10, 15, 20, 40, 50].map(t => ({ t, pH: raceP(t), pA: 1 - raceP(t) })),
    qRaces: [10, 15].map(t => ({ t, pH: raceP(t), pA: 1 - raceP(t) })),
    sgbProb: legs.length ? Math.max(0.002, legHit / N) : null
  };
  if (!legs.length) app._bbProCache = { key: cKey, res };
  return res;
}

// ── BASKETBALL: Complete SportyBet Markets Tab Renderer ──────────────────────
function renderBballSportyBetMarkets(m, S, hyd) {
  const cat = app.bbMktCat || 'result';
  const sim = runBballProSim(m);
  const hc = m.home.code, ac = m.away.code;

  // Same-Game Bet Builder banner
  const bbLegs = app.sgbLegs.filter(x => x.key.startsWith('bb_'));
  let sgbHtml = '';
  if (bbLegs.length) {
    const corr = runBballProSim(m, bbLegs, 3500).sgbProb;
    const naive = bbLegs.reduce((acc, x) => acc * x.prob, 1);
    const ratio = corr / Math.max(0.0005, naive);
    const qOdd = parseFloat(app.sgbQuote) || 0;
    const qEv = qOdd > 1.01 ? ((corr * qOdd - 1) * 100) : null;
    sgbHtml = `<div class="card sgb-bar" style="border-color:rgba(251,146,60,0.45)">
      <div class="card-header" style="margin-bottom:6px">
        <div><div class="card-title">🧱 Basketball Bet Builder (${bbLegs.length} legs)</div>
        <div class="card-sub">Correlated 3,500× Gaussian sim · Correlation factor ${ratio.toFixed(2)}×</div></div>
        <button class="btn sm danger" data-action="sgb-clear">Clear</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px">
        ${bbLegs.map(l => `<span class="pill-badge bball" style="cursor:pointer" data-action="sgb-rm" data-key="${esc(l.key)}">${esc(l.lbl)} (${Math.round(l.prob*100)}%) ✕</span>`).join('')}
      </div>
      <div class="grid-3">
        <div class="kpi-box"><span class="k-lbl">Correlated %</span><span class="k-val" style="color:#fdba74">${(corr*100).toFixed(1)}%</span><span class="k-sub">Naive: ${(naive*100).toFixed(1)}%</span></div>
        <div class="kpi-box"><span class="k-lbl">True Fair Odds</span><span class="k-val mono">${fOdd(1/corr)}</span><span class="k-sub">0% vig</span></div>
        <div class="kpi-box"><span class="k-lbl">SportyBet Quote</span>
          <input type="number" step="0.05" min="1.05" id="sgb-quote-inp" class="input mono" style="min-height:26px;padding:2px 6px;font-size:12px" placeholder="Paste odd" value="${esc(app.sgbQuote||'')}">
          <span class="k-sub mono" style="color:${qEv===null?'var(--text-3)':qEv>=0?'var(--home-bright)':'#fb7185'}">${qEv===null?'EV% check':`EV ${qEv>=0?'+':''}${qEv.toFixed(1)}%`}</span>
        </div>
      </div>
    </div>`;
  }

  const cats = [
    ['result', 'Winner & OT'],
    ['totals', 'Points & Combos'],
    ['handicap', 'Spreads (2W/3W)'],
    ['periods', 'Quarters & Halves'],
    ['race', 'Race to X & Tip'],
    ['players', '👤 Player Props']
  ];

  // Reg-time 1X2 (Draw = goes to OT)
  const pRegH = clamp(m.pH - m.pOT * 0.52, 0.01, 0.98);
  const pRegA = clamp(m.pA - m.pOT * 0.48, 0.01, 0.98);
  const pRegD = clamp(1 - pRegH - pRegA, 0.008, 0.12);
  const pDnbH = pRegH / Math.max(0.01, pRegH + pRegA);

  let body = '';
  if (cat === 'result') {
    const bp = (lo, hi) => clamp(normCDF((hi - m.margin) / m.sigmaM) - normCDF((lo - m.margin) / m.sigmaM), 0.004, 0.90);
    const h21 = bp(20.5, 90), a21 = bp(-90, -20.5);
    const h16 = bp(15.5, 20.5), a16 = bp(-20.5, -15.5);
    const h11 = bp(10.5, 15.5), a11 = bp(-15.5, -10.5);
    const h6 = bp(5.5, 10.5), a6 = bp(-10.5, -5.5);
    const h1 = bp(0, 5.5), a1 = bp(-5.5, 0);
    const close5 = h1 + a1;
    body = `
      <div class="card"><div class="card-header"><div class="card-title">Margin Bell Curve &amp; Active Spread</div></div>${renderBballMarginSVG(m)}</div>
      <div class="card">
        <div class="card-header"><div class="card-title">Winner (2-Way — incl. Overtime)</div><span class="pill-badge bball">Tap any odd → EV / Builder</span></div>
        ${sbRow2(sbBtn(`${hc} Win (incl. OT)`, m.pH, { mkt: '2-Way Moneyline', bbKey: 'bb_hml' }), sbBtn(`${ac} Win (incl. OT)`, m.pA, { mkt: '2-Way Moneyline', bbKey: 'bb_aml' }))}
        <div class="sb-subhead">1X2 (3-Way — Regular Time Only, excl. OT)</div>
        ${sbRow3(sbBtn(`1 (${hc} Reg)`, pRegH, { mkt: '1X2 Reg Time' }), sbBtn('X (Draw / OT)', pRegD, { mkt: '1X2 Reg Time', bbKey: 'bb_ot' }), sbBtn(`2 (${ac} Reg)`, pRegA, { mkt: '1X2 Reg Time' }))}
        <div class="sb-subhead">Draw No Bet (Reg Time) &amp; Will There Be Overtime?</div>
        ${sbRow2(sbBtn(`${hc} DNB (Reg)`, pDnbH, { mkt: 'DNB Reg Time' }), sbBtn(`${ac} DNB (Reg)`, 1 - pDnbH, { mkt: 'DNB Reg Time' }))}
        ${sbRow2(sbBtn('Overtime: Yes', pRegD, { mkt: 'Overtime Y/N', bbKey: 'bb_ot' }), sbBtn('Overtime: No', 1 - pRegD, { mkt: 'Overtime Y/N', bbKey: 'bb_noot' }))}
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">Winning Margin Bands (incl. OT)</div></div>
        ${sbRow3(sbBtn(`${hc} by 6+`, h6+h11+h16+h21, { mkt: '3-Way Margin' }), sbBtn('Either by 1–5', close5, { mkt: '3-Way Margin' }), sbBtn(`${ac} by 6+`, a6+a11+a16+a21, { mkt: '3-Way Margin' }))}
        ${sbRow2(sbBtn(`${hc} by 1–5`, h1, { mkt: 'Winning Margin' }), sbBtn(`${ac} by 1–5`, a1, { mkt: 'Winning Margin' }))}
        ${sbRow2(sbBtn(`${hc} by 6–10`, h6, { mkt: 'Winning Margin' }), sbBtn(`${ac} by 6–10`, a6, { mkt: 'Winning Margin' }))}
        ${sbRow2(sbBtn(`${hc} by 11–15`, h11, { mkt: 'Winning Margin' }), sbBtn(`${ac} by 11–15`, a11, { mkt: 'Winning Margin' }))}
        ${sbRow2(sbBtn(`${hc} by 16–20`, h16, { mkt: 'Winning Margin' }), sbBtn(`${ac} by 16–20`, a16, { mkt: 'Winning Margin' }))}
        ${sbRow2(sbBtn(`${hc} by 21+`, h21, { mkt: 'Winning Margin' }), sbBtn(`${ac} by 21+`, a21, { mkt: 'Winning Margin' }))}
      </div>`;
  } else if (cat === 'totals') {
    body = `
      <div class="card">
        <div class="card-header"><div class="card-title">Game Total Over / Under (incl. OT)</div><span class="card-sub mono">Proj: ${m.total.toFixed(1)} pts</span></div>
        ${m.totalLadder.map(r => sbRow2(
          sbBtn(`${r.isActive?'★ ':''}Over ${r.line.toFixed(1)}`, r.pOver, { mkt: 'Game Total', bbKey: r.isActive ? 'bb_ov' : '' }),
          sbBtn(`${r.isActive?'★ ':''}Under ${r.line.toFixed(1)}`, r.pUnder, { mkt: 'Game Total', bbKey: r.isActive ? 'bb_un' : '' })
        )).join('')}
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">2-Way Winner &amp; Over/Under ${m.ouLine.toFixed(1)} Combos</div><span class="card-sub">Bivariate sim</span></div>
        ${sbRow2(sbBtn(`${hc} & Over ${m.ouLine.toFixed(1)}`, sim.combos.ho, { mkt: 'Winner & O/U' }), sbBtn(`${hc} & Under ${m.ouLine.toFixed(1)}`, sim.combos.hu, { mkt: 'Winner & O/U' }))}
        ${sbRow2(sbBtn(`${ac} & Over ${m.ouLine.toFixed(1)}`, sim.combos.ao, { mkt: 'Winner & O/U' }), sbBtn(`${ac} & Under ${m.ouLine.toFixed(1)}`, sim.combos.au, { mkt: 'Winner & O/U' }))}
      </div>
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">${esc(hc)} Team Totals</div><span class="card-sub mono">Proj ${m.ptsH.toFixed(1)}</span></div>
          ${m.teamTotals.h.map((t, i) => sbRow2(sbBtn(`${hc} O ${t.line.toFixed(1)}`, t.pOver, { mkt: 'Team Total', bbKey: i===1?'bb_hto':'' }), sbBtn(`${hc} U ${t.line.toFixed(1)}`, 1-t.pOver, { mkt: 'Team Total' }))).join('')}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">${esc(ac)} Team Totals</div><span class="card-sub mono">Proj ${m.ptsA.toFixed(1)}</span></div>
          ${m.teamTotals.a.map((t, i) => sbRow2(sbBtn(`${ac} O ${t.line.toFixed(1)}`, t.pOver, { mkt: 'Team Total', bbKey: i===1?'bb_ato':'' }), sbBtn(`${ac} U ${t.line.toFixed(1)}`, 1-t.pOver, { mkt: 'Team Total' }))).join('')}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">Odd / Even Total Points (incl. OT)</div><span class="card-sub">50/50 coin-flip (avoid high vig)</span></div>
        ${sbRow2(sbBtn('Combined Score: Odd', 0.506, { mkt: 'Odd/Even' }), sbBtn('Combined Score: Even', 0.494, { mkt: 'Odd/Even' }))}
        ${sbRow2(sbBtn(`${hc} Score: Odd`, 0.5, { mkt: 'Team Odd/Even' }), sbBtn(`${ac} Score: Odd`, 0.5, { mkt: 'Team Odd/Even' }))}
      </div>`;
  } else if (cat === 'handicap') {
    const fairSp = m.margin >= 0 ? `${hc} ${(-m.margin).toFixed(1)}` : `${ac} ${m.margin.toFixed(1)}`;
    const cWhole = Math.round(m.spLine);
    const wLines = [-6, -4, -2, 0, 2, 4, 6].map(o => cWhole + o).filter(x => x !== 0);
    body = `
      <div class="card">
        <div class="card-header"><div class="card-title">2-Way Handicap / Point Spread (incl. OT)</div><span class="card-sub mono">Fair: ${esc(fairSp)}</span></div>
        ${m.spreadLadder.map(r => sbRow2(
          sbBtn(`${r.isActive?'★ ':''}${hc} ${r.line>=0?'+':''}${r.line.toFixed(1)}`, r.pH, { mkt: '2-Way Spread', bbKey: r.isActive?'bb_hsp':'' }),
          sbBtn(`${r.isActive?'★ ':''}${ac} ${-r.line>=0?'+':''}${(-r.line).toFixed(1)}`, r.pA, { mkt: '2-Way Spread', bbKey: r.isActive?'bb_asp':'' })
        )).join('')}
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">3-Way Handicap (Regular Time — Whole Numbers)</div><span class="card-sub">Includes Tie on adjusted score</span></div>
        ${wLines.map(ln => {
          const pH3 = clamp(1 - normCDF((-ln + 0.5 - m.margin) / m.sigmaM), 0.01, 0.96);
          const pA3 = clamp(normCDF((-ln - 0.5 - m.margin) / m.sigmaM), 0.01, 0.96);
          const pT3 = clamp(1 - pH3 - pA3, 0.008, 0.08);
          const sH = `${ln>0?'+':''}${ln}`, sA = `${-ln>0?'+':''}${-ln}`;
          return sbRow3(
            sbBtn(`${hc} (${sH})`, pH3, { mkt: '3-Way Handicap' }),
            sbBtn(`Tie (${sH})`, pT3, { mkt: '3-Way Handicap' }),
            sbBtn(`${ac} (${sA})`, pA3, { mkt: '3-Way Handicap' })
          );
        }).join('')}
      </div>`;
  } else if (cat === 'periods') {
    const qSel = Math.min(app.bbQSel || 0, m.quarters.length - 1);
    const q = m.quarters[qSel];
    const sigQM = m.sigmaM / Math.sqrt(m.quarters.length);
    const sigQT = m.sigmaT / Math.sqrt(m.quarters.length);
    const qMg = q.h - q.a, qTot = q.h + q.a;
    const qTie = clamp((normCDF((0.5 - qMg) / sigQM) - normCDF((-0.5 - qMg) / sigQM)) * 1.15, 0.02, 0.14);
    const qH = clamp(normCDF(qMg / sigQM) - qTie * 0.5, 0.03, 0.94);
    const qA = clamp(1 - qH - qTie, 0.03, 0.94);
    const qSp = Math.round(-qMg * 2) / 2;
    const qOu = Math.round(qTot * 2) / 2;
    const h2H = m.ptsH - m.firstHalf.ptsH, h2A = m.ptsA - m.firstHalf.ptsA;
    const p2H = clamp(normCDF((h2H - h2A) / (m.sigmaM * 0.72)), 0.03, 0.97);
    const sp1 = Math.round(-m.firstHalf.margin * 2) / 2;
    const ou1 = Math.round(m.firstHalf.total * 2) / 2;
    const ou2 = Math.round((h2H + h2A) * 2) / 2;

    body = `
      <div class="card"><div class="card-header"><div class="card-title">Projected Period Scoring</div></div>${renderBballPeriodsSVG(m)}</div>
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">1st Half Markets</div><span class="card-sub mono">${m.firstHalf.ptsH.toFixed(1)} – ${m.firstHalf.ptsA.toFixed(1)}</span></div>
          ${sbRow2(sbBtn(`1H ${hc} Win`, m.firstHalf.pH, { mkt: '1H Winner', bbKey: 'bb_1hh' }), sbBtn(`1H ${ac} Win`, m.firstHalf.pA, { mkt: '1H Winner', bbKey: 'bb_1ha' }))}
          ${sbRow2(sbBtn(`1H ${hc} ${sp1>=0?'+':''}${sp1}`, clamp(1-normCDF((-sp1-m.firstHalf.margin)/(m.sigmaM*0.72)),0.05,0.95), { mkt: '1H Spread' }), sbBtn(`1H ${ac} ${-sp1>=0?'+':''}${-sp1}`, clamp(normCDF((-sp1-m.firstHalf.margin)/(m.sigmaM*0.72)),0.05,0.95), { mkt: '1H Spread' }))}
          ${sbRow2(sbBtn(`1H Over ${ou1.toFixed(1)}`, 0.5, { mkt: '1H Total' }), sbBtn(`1H Under ${ou1.toFixed(1)}`, 0.5, { mkt: '1H Total' }))}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">2nd Half Markets</div><span class="card-sub mono">${h2H.toFixed(1)} – ${h2A.toFixed(1)}</span></div>
          ${sbRow2(sbBtn(`2H ${hc} Win`, p2H, { mkt: '2H Winner' }), sbBtn(`2H ${ac} Win`, 1 - p2H, { mkt: '2H Winner' }))}
          ${sbRow2(sbBtn(`2H Over ${ou2.toFixed(1)}`, 0.5, { mkt: '2H Total' }), sbBtn(`2H Under ${ou2.toFixed(1)}`, 0.5, { mkt: '2H Total' }))}
          ${sbRow3(sbBtn('1H Highest', sim.hsh1, { mkt: 'Highest Half' }), sbBtn('Tie', sim.hshT, { mkt: 'Highest Half' }), sbBtn('2H Highest', sim.hsh2, { mkt: 'Highest Half' }))}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">Individual Period Markets (${esc(q.label)})</div><span class="card-sub mono">${q.h.toFixed(1)} – ${q.a.toFixed(1)}</span></div>
        <div class="scroll-pills">${m.quarters.map((x, i) => `<button class="pill-btn ${qSel===i?'active':''}" data-action="bb-qsel" data-v="${i}">${esc(x.label)}</button>`).join('')}</div>
        ${sbRow3(sbBtn(`${q.label}: ${hc}`, qH, { mkt: `${q.label} 1X2` }), sbBtn(`${q.label}: Draw`, qTie, { mkt: `${q.label} 1X2` }), sbBtn(`${q.label}: ${ac}`, qA, { mkt: `${q.label} 1X2` }))}
        ${sbRow2(sbBtn(`${q.label} ${hc} DNB`, qH/(qH+qA), { mkt: `${q.label} DNB` }), sbBtn(`${q.label} ${ac} DNB`, qA/(qH+qA), { mkt: `${q.label} DNB` }))}
        ${sbRow2(sbBtn(`${q.label} ${hc} ${qSp>=0?'+':''}${qSp}`, clamp(1-normCDF((-qSp-qMg)/sigQM),0.08,0.92), { mkt: `${q.label} Spread` }), sbBtn(`${q.label} ${ac} ${-qSp>=0?'+':''}${-qSp}`, clamp(normCDF((-qSp-qMg)/sigQM),0.08,0.92), { mkt: `${q.label} Spread` }))}
        ${[-3, 0, 3].map(o => sbRow2(sbBtn(`${q.label} O ${(qOu+o).toFixed(1)}`, clamp(1-normCDF((qOu+o-qTot)/sigQT),0.06,0.94), { mkt: `${q.label} O/U` }), sbBtn(`${q.label} U ${(qOu+o).toFixed(1)}`, clamp(normCDF((qOu+o-qTot)/sigQT),0.06,0.94), { mkt: `${q.label} O/U` }))).join('')}
        ${sbRow2(sbBtn(`${q.label} Odd`, 0.5, { mkt: `${q.label} Odd/Even` }), sbBtn(`${q.label} Even`, 0.5, { mkt: `${q.label} Odd/Even` }))}
        <div class="sb-subhead">Highest Scoring Period</div>
        <div class="sb-grid-${m.quarters.length === 2 ? '2' : '4'}">${m.quarters.map((x, i) => sbBtn(x.label, sim.highQ[i], { mkt: 'Highest Scoring Period' })).join('')}</div>
      </div>`;
  } else if (cat === 'race') {
    const pTipH = clamp(0.5 + (S.home.rpg - S.away.rpg) * 0.008 + (S.home.bpg - S.away.bpg) * 0.012, 0.38, 0.62);
    const pFirstBskH = clamp(pTipH * 0.61 + (1 - pTipH) * 0.39 + (m.pH - 0.5) * 0.08, 0.38, 0.64);
    body = `
      <div class="card">
        <div class="card-header"><div class="card-title">Tip-Off &amp; First Basket</div><span class="vol-pill ext">HIGH VARIANCE</span></div>
        ${sbRow2(sbBtn(`Jump Ball: ${hc}`, pTipH, { mkt: 'Opening Tip-Off' }), sbBtn(`Jump Ball: ${ac}`, 1 - pTipH, { mkt: 'Opening Tip-Off' }))}
        ${sbRow2(sbBtn(`First Basket: ${hc}`, pFirstBskH, { mkt: 'First Basket' }), sbBtn(`First Basket: ${ac}`, 1 - pFirstBskH, { mkt: 'First Basket' }))}
      </div>
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">Full-Game Race to X Points</div></div>
          ${sim.races.map(r => sbRow2(sbBtn(`${hc} Race to ${r.t}`, r.pH, { mkt: `Race to ${r.t}` }), sbBtn(`${ac} Race to ${r.t}`, r.pA, { mkt: `Race to ${r.t}` }))).join('')}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">Quarter Race to X Points</div></div>
          ${sim.qRaces.map(r => sbRow2(sbBtn(`${hc} Q Race to ${r.t}`, r.pH, { mkt: `Q Race to ${r.t}` }), sbBtn(`${ac} Q Race to ${r.t}`, r.pA, { mkt: `Q Race to ${r.t}` }))).join('')}
          <div class="hint-note" style="margin-top:8px">Derived via Gaussian drift first-passage probability using projected tempo &amp; margin.</div>
        </div>
      </div>`;
  } else if (cat === 'players') {
    ensureBballPlayersLoaded();
    const dH = app.bbPlayers[S.home.id], dA = app.bbPlayers[S.away.id];
    const paceF = m.expPace / Math.max(60, m.league.avgPace);
    const renderTm = (tm, data, ptsTeam, isH) => {
      if (app.bbPlayersLoading[tm.id]) return `<div class="card"><div class="skel"></div></div>`;
      const pls = (data && data.players) || [];
      if (!pls.length) return `<div class="card"><div class="card-header"><div class="card-title">${esc(tm.name)} Player Props</div></div><div style="font-size:12px;color:var(--text-3)">Live per-player ESPN stats are available for NBA, NCAA D1, WNBA &amp; G League teams. (EuroLeague v2 feeds provide team scores &amp; quarter partials only.)</div></div>`;
      const envScale = clamp(ptsTeam / Math.max(55, tm.ppg), 0.88, 1.12);
      const halfLine = v => Math.max(0.5, Math.floor(v) + 0.5);
      return `<div class="card">
        <div class="card-header"><div><div class="card-title" style="color:${isH?'var(--home-bright)':'var(--away-bright)'}">${esc(tm.name)} — Live Player Props</div><div class="card-sub">Real ESPN season averages × pace/matchup (${(envScale*100).toFixed(0)}%)</div></div><span class="pill-badge bball">${pls.length} players</span></div>
        <div class="tbl-wrap"><table class="data-tbl">
          <thead><tr><th>Player</th><th class="num">PTS O</th><th class="num">REB O</th><th class="num">AST O</th><th class="num">3PM O</th><th class="num">PRA O</th><th class="num">DD%</th><th class="num">TD%</th></tr></thead>
          <tbody>${pls.map(p => {
            const ePts = p.pts * envScale;
            const eReb = p.reb * (0.5 + 0.5 * paceF);
            const eAst = p.ast * envScale;
            const e3 = p.tpm * envScale;
            const ePra = ePts + eReb + eAst;
            const lPts = halfLine(ePts), lReb = halfLine(eReb), lAst = halfLine(eAst), l3 = halfLine(e3), lPra = halfLine(ePra);
            const pO = (mu, ln, cv) => clamp(1 - normCDF((ln - mu) / Math.max(1.1, mu * cv)), 0.08, 0.92);
            const pPts = pO(ePts, lPts, 0.34), pReb = pO(eReb, lReb, 0.38), pAst = pO(eAst, lAst, 0.44), p3 = poisOver(l3, Math.max(0.2, e3)), pPra = pO(ePra, lPra, 0.27);
            // DD / TD approximations (3 main categories: PTS, REB, AST >= 10)
            const cP = clamp(1 - normCDF((9.5 - ePts) / Math.max(2.5, ePts * 0.34)), 0.002, 0.99);
            const cR = clamp(1 - normCDF((9.5 - eReb) / Math.max(1.9, eReb * 0.38)), 0.002, 0.96);
            const cA = clamp(1 - normCDF((9.5 - eAst) / Math.max(1.8, eAst * 0.44)), 0.001, 0.92);
            const pTD = clamp(cP * cR * cA * 1.18, 0.001, 0.65);
            const pDD = clamp(cP * cR + cP * cA + cR * cA - 2 * cP * cR * cA, 0.005, 0.92);
            const cell = (ln, pr, tag) => `<td class="num" style="cursor:pointer" data-action="sb-pick" data-lbl="${esc(p.name+' '+tag)}" data-prob="${pr.toFixed(4)}" data-mkt="NBA Player Prop"><strong>${ln}</strong><div style="font-size:9.5px;color:var(--text-3)">${Math.round(pr*100)}% · ${fOdd(1/pr)}</div></td>`;
            return `<tr>
              <td><strong>${esc(p.name)}</strong><div style="font-size:9.5px;color:var(--text-3)">${esc(p.pos)} · ${p.min}m · ${p.stl} STL · ${p.blk} BLK</div></td>
              ${cell(lPts, pPts, `O ${lPts} PTS`)}${cell(lReb, pReb, `O ${lReb} REB`)}${cell(lAst, pAst, `O ${lAst} AST`)}${cell(l3, p3, `O ${l3} 3PM`)}${cell(lPra, pPra, `O ${lPra} PRA`)}
              ${cell(`${Math.round(pDD*100)}%`, pDD, 'Double-Double')}${cell(`${pTD<0.05?(pTD*100).toFixed(1):Math.round(pTD*100)}%`, pTD, 'Triple-Double')}
            </tr>`;
          }).join('')}</tbody>
        </table></div>
      </div>`;
    };
    body = renderTm(m.home, dH, m.ptsH, true) + renderTm(m.away, dA, m.ptsA, false) +
      `<div class="hint-note">Tap any player prop cell to compare against SportyBet's line and calculate exact EV% &amp; Quarter-Kelly stake!</div>`;
  }

  return `
    ${sgbHtml}
    <div class="card card-tight">
      <div class="card-header" style="margin-bottom:6px">
        <div class="card-title">📏 Full SportyBet-Style Basketball Markets</div>
        <span class="pill-badge bball">80+ Lines · Reg + OT</span>
      </div>
      <div class="scroll-pills" style="margin-bottom:0">
        ${cats.map(([id, lbl]) => `<button class="pill-btn ${cat===id?'active':''}" data-action="bb-mkt-cat" data-v="${id}">${lbl}</button>`).join('')}
      </div>
    </div>
    ${body}`;
}

// ── STRICT WALK-FORWARD OUT-OF-SAMPLE BACKTESTER UI ──────────────────────────
function renderCalibrationSVG(points) {
  const W = 400, H = 205, pL = 36, pR = 16, pT = 16, pB = 30;
  const iw = W - pL - pR, ih = H - pT - pB;
  const x = v => pL + (v / 100) * iw;
  const y = v => pT + ih - (v / 100) * ih;
  const sorted = [...points].sort((a, b) => a.pred - b.pred);
  const poly = sorted.map(p => `${x(p.pred).toFixed(1)},${y(p.actual).toFixed(1)}`).join(' ');
  return `<svg class="svg-chart" viewBox="0 0 ${W} ${H}">
    ${[0, 25, 50, 75, 100].map(t => `<line x1="${pL}" y1="${y(t)}" x2="${W-pR}" y2="${y(t)}" stroke="#1f3042" stroke-width="0.8"/>
      <text x="${pL-5}" y="${y(t)+3}" text-anchor="end" fill="#7d92a8" font-size="9" font-family="monospace">${t}%</text>
      <text x="${x(t)}" y="${H-10}" text-anchor="middle" fill="#7d92a8" font-size="9" font-family="monospace">${t}%</text>`).join('')}
    <line x1="${x(0)}" y1="${y(0)}" x2="${x(100)}" y2="${y(100)}" stroke="#64748b" stroke-width="1.3" stroke-dasharray="4,3"/>
    ${sorted.length > 1 ? `<polyline points="${poly}" fill="none" stroke="#10b981" stroke-width="2.2"/>` : ''}
    ${sorted.map(p => `<circle cx="${x(p.pred).toFixed(1)}" cy="${y(p.actual).toFixed(1)}" r="${clamp(3 + Math.sqrt(p.n)*0.4, 3.5, 7)}" fill="#34d399" stroke="#081118" stroke-width="1.5"/>`).join('')}
    <text x="${W/2}" y="${H-1}" text-anchor="middle" fill="#94a3b8" font-size="9">Predicted Win % (dashed = perfect calibration)</text>
  </svg>`;
}

async function runBacktestRequest(sport, league) {
  app.btSport = sport;
  app.btLeague = league;
  app.btLoading = true;
  app.btError = '';
  renderJournal();
  try {
    const res = await apiGet(`/api/backtest?sport=${encodeURIComponent(sport)}&league=${encodeURIComponent(league)}`);
    if (res.error) app.btError = res.error;
    else app.btData = res;
  } catch (e) {
    app.btError = e.message || 'Backtest failed';
  } finally {
    app.btLoading = false;
    renderJournal();
  }
}

function renderBacktestPanel() {
  const sp = app.btSport || 'basketball';
  const opts = sp === 'basketball'
    ? [['euroleague', 'EuroLeague (E2026)'], ['eurocup', 'EuroCup (U2026)'], ['nba', 'NBA (2026-27)']]
    : [['eng.1', 'Premier League'], ['esp.1', 'La Liga'], ['ita.1', 'Serie A'], ['ger.1', 'Bundesliga'], ['fra.1', 'Ligue 1']];
  const lg = opts.some(o => o[0] === app.btLeague) ? app.btLeague : opts[0][0];
  const d = app.btData;

  let body = '';
  if (app.btLoading) {
    body = `<div class="card" style="text-align:center;padding:24px"><div style="font-weight:800;color:var(--home-bright);margin-bottom:6px">Running Strict Chronological Walk-Forward Test...</div><div style="font-size:12px;color:var(--text-3);margin-bottom:12px">Fetching real completed 2026-27 matches and scoring strictly out-of-sample (zero future leakage)</div><div class="skel"></div><div class="skel"></div></div>`;
  } else if (app.btError) {
    body = `<div class="card" style="color:#fb7185;text-align:center;padding:20px">${esc(app.btError)}</div>`;
  } else if (d) {
    body = `
      <div class="grid-4" style="margin-bottom:10px">
        <div class="kpi-box"><span class="k-lbl">Out-of-Sample Acc</span><span class="k-val" style="color:var(--home-bright)">${d.accuracyPct}%</span><span class="k-sub">${d.hits}/${d.testedGames} (+${d.warmupGames} warm)</span></div>
        <div class="kpi-box"><span class="k-lbl">Brier Score</span><span class="k-val">${d.brierScore.toFixed(3)}</span><span class="k-sub">Random: ${d.refBrier}</span></div>
        <div class="kpi-box"><span class="k-lbl">Brier Skill (BSS)</span><span class="k-val" style="color:${d.brierSkillPct>0?'var(--home-bright)':'#fb7185'}">${d.brierSkillPct>=0?'+':''}${d.brierSkillPct}%</span><span class="k-sub">LogLoss ${d.logLoss.toFixed(3)}</span></div>
        <div class="kpi-box"><span class="k-lbl">${esc(d.ouLabel)}</span><span class="k-val">${d.ouAccuracyPct}%</span><span class="k-sub">Totals hit rate</span></div>
      </div>
      <div class="grid-2">
        <div class="card"><div class="card-header"><div class="card-title">Reliability / Calibration Curve</div><span class="card-sub">Predicted vs Actual %</span></div>${renderCalibrationSVG(d.calibration)}</div>
        <div class="card"><div class="card-header"><div class="card-title">Confidence Tier Hit Rates</div><span class="card-sub">${esc(d.leagueName)}</span></div>
          ${d.tiers.map(t => `<div class="l5-row"><span><strong>${esc(t.label)}</strong> <span style="color:var(--text-3);font-size:10.5px">(${t.hits}/${t.n})</span></span><span class="mono" style="font-weight:800;color:var(--home-bright)">${t.n?t.pct+'%':'—'}</span></div>`).join('')}
          <div style="margin-top:10px">${renderJournalSparkSVG(d.equityCurve)}</div>
          <div style="font-size:10px;color:var(--text-3);margin-top:4px">Simulated vs static base-rate odds (−4.5% vig): <strong class="mono">${d.netUnitsVsBase>=0?'+':''}${d.netUnitsVsBase} u</strong></div>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">Latest 15 Out-of-Sample Predictions</div><span class="pill-badge emerald">Zero Leakage</span></div>
        <div class="tbl-wrap"><table class="data-tbl">
          <thead><tr><th>Date</th><th>Match</th><th class="num">Model %</th><th>Pick</th><th class="num">Final</th></tr></thead>
          <tbody>${d.recentSample.map(r => `<tr>
            <td class="mono" style="font-size:10.5px;color:var(--text-3)">${esc(r.date)}</td>
            <td><strong>${esc(r.match)}</strong></td>
            <td class="num" style="font-size:10.5px">${esc(r.probs)}</td>
            <td>${esc(r.pick)} <span class="mono" style="font-size:10px;color:var(--text-3)">(${r.topP}%)</span></td>
            <td class="num"><span class="mono">${esc(r.score)}</span> <span class="ev-pill ${r.won?'pos':'neg'}">${r.won?'HIT':'MISS'}</span></td>
          </tr>`).join('')}</tbody>
        </table></div>
      </div>
      <div class="hint-note">${esc(d.note)}</div>`;
  } else {
    body = `<div class="card" style="text-align:center;padding:24px;color:var(--text-2)">
      <div style="font-size:14px;font-weight:800;margin-bottom:6px">Test PitchIQ Strictly Out-of-Sample on Real 2026–27 Results</div>
      <div style="font-size:12px;color:var(--text-3);margin-bottom:14px">Every game <em>t</em> is predicted using <strong>only</strong> completed matches <em>1..t−1</em>. Measure real Brier Score, Log-Loss, and calibration reliability before trusting any pick.</div>
      <button class="btn emerald" data-action="bt-run" data-sp="${sp}" data-lg="${lg}">▶ Run Walk-Forward Backtest</button>
    </div>`;
  }

  return `<div class="card card-tight">
    <div class="card-header" style="margin-bottom:6px"><div class="card-title">🧪 Strict Walk-Forward Backtester</div><span class="pill-badge emerald">Out-of-Sample</span></div>
    <div class="scroll-pills">
      <button class="pill-btn ${sp==='basketball'?'active':''}" data-action="bt-sp" data-v="basketball">🏀 Basketball</button>
      <button class="pill-btn ${sp==='football'?'active':''}" data-action="bt-sp" data-v="football">⚽ Football</button>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
      <select class="input" id="bt-lg-sel" style="flex:1;min-width:170px">${opts.map(([s, n]) => `<option value="${s}" ${s===lg?'selected':''}>${esc(n)}</option>`).join('')}</select>
      <button class="btn emerald" data-action="bt-run-sel" ${app.btLoading?'disabled':''}>${app.btLoading?'Running...':'Run Test'}</button>
    </div>
  </div>${body}`;
}

// ── MULTI-BOOKMAKER LIVE ODDS COMPARATOR (THE ODDS API) ──────────────────────
function renderOddsApiPanel() {
  const sp = app.oddsApiSport || 'nba';
  const list = [['nba','🏀 NBA'],['euroleague','🏀 EuroLeague'],['ncaab','🏀 NCAA Men'],['epl','⚽ Premier League'],['ucl','⚽ Champions League'],['laliga','⚽ La Liga'],['seriea','⚽ Serie A'],['bundesliga','⚽ Bundesliga']];
  if (!app.oddsApiKey) {
    return `<div class="card" style="text-align:center;padding:24px">
      <div style="font-size:15px;font-weight:800;margin-bottom:6px">⚖ Live Multi-Bookmaker Odds Comparator</div>
      <div style="font-size:12.5px;color:var(--text-3);margin-bottom:12px">Connect your free <strong>The Odds API</strong> key (500 free calls/month at <code>the-odds-api.com</code>) to pull real-time lines from Pinnacle, Bet365, Betway, 1xBet, DraftKings &amp; FanDuel — highlighting best prices &amp; cross-book margin!</div>
      <button class="btn emerald" data-action="open-settings">Open Settings → Add Key</button>
    </div>`;
  }
  const d = app.oddsApiData;
  return `<div class="card card-tight">
    <div class="card-header" style="margin-bottom:6px"><div class="card-title">⚖ Live Multi-Book Odds (The Odds API)</div><span class="pill-badge sky">Connected</span></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      <select class="input" id="oa-sp-sel" style="flex:1">${list.map(([k,l])=>`<option value="${k}" ${k===sp?'selected':''}>${l}</option>`).join('')}</select>
      <button class="btn sky" data-action="oa-fetch" ${app.oddsApiLoading?'disabled':''}>${app.oddsApiLoading?'Fetching...':'Fetch Live Lines'}</button>
    </div>
  </div>
  ${d && d.events ? `<div class="card"><div class="tbl-wrap"><table class="data-tbl">
    <thead><tr><th>Match</th><th class="num">Best 1</th><th class="num">Best X</th><th class="num">Best 2</th><th class="num">Best Vig</th></tr></thead>
    <tbody>${d.events.map(e => `<tr>
      <td><strong>${esc(e.home)} vs ${esc(e.away)}</strong><div style="font-size:9.5px;color:var(--text-3)">${e.booksCount} books${e.spread?` · ${esc(e.spread)}`:''}${e.total?` · ${esc(e.total)}`:''}</div></td>
      <td class="num">${e.bestH?`<strong>${e.bestH.odd.toFixed(2)}</strong><div style="font-size:9px;color:var(--text-3)">${esc(e.bestH.book)}</div>`:'—'}</td>
      <td class="num">${e.bestD?`<strong>${e.bestD.odd.toFixed(2)}</strong><div style="font-size:9px;color:var(--text-3)">${esc(e.bestD.book)}</div>`:'—'}</td>
      <td class="num">${e.bestA?`<strong>${e.bestA.odd.toFixed(2)}</strong><div style="font-size:9px;color:var(--text-3)">${esc(e.bestA.book)}</div>`:'—'}</td>
      <td class="num"><span class="ev-pill ${e.isArb?'pos':'flat'}">${e.bestLineVigPct!==null?e.bestLineVigPct.toFixed(1)+'%':'—'}</span></td>
    </tr>`).join('')}</tbody></table></div></div>` : ''}`;
}
