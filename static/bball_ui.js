// PitchIQ Live AI — Basketball UI Views (Fixtures, AI Picks, 12-Factor Match Lab, AI Chat, Leagues & Standings)

const BBALL_FACTOR_META = [
  { id: 'core', num: '01', cat: 'stats', name: 'Core Rating, PPG/OPPG & Elo', desc: 'Season points scored/allowed (shrunk) & team Elo net rating' },
  { id: 'pace', num: '02', cat: 'stats', name: 'Pace & Transition Tempo', desc: 'Possessions per game & fast-break transition efficiency' },
  { id: 'form', num: '03', cat: 'stats', name: 'Recent Form & Venue Splits', desc: 'Last-5 W/L (auto-loaded from live schedule) + Home/Road split' },
  { id: 'injury', num: '04', cat: 'squad', name: 'Injuries & Star Availability', desc: 'Official injury report + star scorer, PG, rim protector & 6th man' },
  { id: 'shooting', num: '05', cat: 'four', name: 'Shooting Efficiency (FG% / 3P%)', desc: 'FG%, 3P% & 3-point volume (higher 3P rate raises margin variance)' },
  { id: 'rebound', num: '06', cat: 'four', name: 'Rebounding & Paint Control', desc: 'Total rebounds, offensive glass % & blocks per game' },
  { id: 'turnovers', num: '07', cat: 'four', name: 'Turnovers, Steals & Ball Security', desc: 'Turnovers committed, steals forced & assist creation' },
  { id: 'freethrows', num: '08', cat: 'four', name: 'Free Throws & Referee Whistle', desc: 'Free-throw attempt rate, FT% & combined foul rate' },
  { id: 'fatigue', num: '09', cat: 'cond', name: 'Back-to-Back (B2B) & Rest Days', desc: 'Exact rest days (auto-calculated!), B2B, 3-in-4 & prev OT' },
  { id: 'venue', num: '10', cat: 'cond', name: 'Home Court, Crowd & Altitude', desc: 'Arena HCA, neutral court, altitude (Denver/Utah) & travel km' },
  { id: 'tactics', num: '11', cat: 'squad', name: 'Coaching, Bench & Style Matrix', desc: 'Pace & Space vs Grind Defense vs Paint Bully + bench & clutch' },
  { id: 'market', num: '12', cat: 'ctx', name: 'Stakes, Live Spread/Total & Steam', desc: 'DraftKings spread, O/U total, moneyline, vig blend & line steam' }
];

function buildBballStateFromHydrated(hyd) {
  const lp = (hyd.league && hyd.league.profile) || { id: 'nba', name: 'NBA', short: 'NBA', avgPts: 114.2, hca: 2.8, sigmaM: 12.1, sigmaT: 17.6, avgPace: 99.5, periods: 4, periodMin: 12 };
  const mkSide = (tm) => {
    const r = tm.rates || { ppg: lp.avgPts, oppg: lp.avgPts, elo: 1620, pace: lp.avgPace, fgPct: 46.5, tpPct: 35.8, rpg: 42.0, apg: 24.0, tov: 13.0, spg: 7.5, bpg: 4.5 };
    const rst = tm.rest || { restDays: 2, b2b: false, games7d: 2 };
    const formRaw = (tm.form && tm.form.length) ? tm.form.slice(-5) : ['W', 'L', 'W', 'L', 'W'];
    while (formRaw.length < 5) formRaw.unshift('W');
    const outCnt = (tm.injuries || []).filter(x => String(x.status || '').toLowerCase().includes('out')).length;
    return {
      id: tm.id || '',
      name: tm.name || 'Team',
      code: (tm.abbr || 'TM').slice(0, 4).toUpperCase(),
      logo: tm.logo || '',
      tag: tm.tag || 'Live Club',
      c1: tm.c1 || '#10b981',
      c2: tm.c2 || '#064e3b',
      elo: r.elo || 1620,
      ppg: r.ppg || lp.avgPts,
      oppg: r.oppg || lp.avgPts,
      pace: r.pace || lp.avgPace,
      transition: 56,
      fgPct: r.fgPct || 46.5,
      tpPct: r.tpPct || 35.8,
      threeRate: lp.periodMin === 12 ? 39 : 36,
      rpg: r.rpg || 40.0,
      orebRate: 25,
      bpg: r.bpg || 4.4,
      apg: r.apg || 22.0,
      tov: r.tov || 13.0,
      spg: r.spg || 7.4,
      ftr: 24,
      ftPct: 77.5,
      style: 'balanced',
      coach: 70,
      bench: 66,
      clutch: 66,
      stakes: 'regular',
      venueSplit: 0.0,
      form: formRaw,
      inj: { starScorer: false, primaryPg: false, rimProtector: false, sixthMan: false, returning: false, totalOut: Math.min(8, outCnt) },
      fat: { restDays: rst.restDays || 2, b2b: !!rst.b2b, games7d: rst.games7d || 2, threeInFour: (rst.games7d || 0) >= 3, otPrev: false }
    };
  };

  const lo = hyd.odds || {};
  const p0 = hyd.prediction || { pH: 0.55, pA: 0.45, margin: 2.5, total: lp.avgPts * 2, spreadLine: -2.5, ouLine: lp.avgPts * 2 };
  const hasBook = !!(lo && (lo.homeSpread !== undefined && lo.homeSpread !== null || (lo.h && lo.a) || lo.ouLine));
  const wPreset = hasBook ? 'balanced' : 'pure';
  const weights = Object.assign({}, BBALL_WEIGHT_PRESETS[wPreset]);

  return {
    sport: 'basketball',
    eventId: hyd.id || '',
    leagueSlug: (hyd.league && hyd.league.slug) || 'nba',
    leagueProfile: lp,
    weightPreset: wPreset,
    weights,
    kellyMult: app.kellyMult,
    home: mkSide(hyd.home),
    away: mkSide(hyd.away),
    ctx: {
      neutralVenue: !!(hyd.venue && hyd.venue.neutral),
      crowd: (hyd.venue && hyd.venue.capacity >= 18000) ? 84 : 74,
      altitude: (hyd.venue && hyd.venue.elevation) || 150,
      travelKm: 650,
      refFoulRate: 40,
      rivalry: false,
      steamPts: 0.0
    },
    odds: {
      provider: lo.provider || (hasBook ? 'Live Book' : 'Estimated Fair+Vig'),
      isLive: hasBook,
      h: lo.h || Number(clamp(1 / Math.max(p0.pH * 1.045, 0.04), 1.05, 18).toFixed(2)),
      a: lo.a || Number(clamp(1 / Math.max(p0.pA * 1.045, 0.04), 1.05, 18).toFixed(2)),
      homeSpread: (lo.homeSpread !== undefined && lo.homeSpread !== null) ? Number(lo.homeSpread) : Number(p0.spreadLine || 0),
      homeSpreadOdds: lo.homeSpreadOdds || 1.91,
      awaySpreadOdds: lo.awaySpreadOdds || 1.91,
      ouLine: (lo.ouLine !== undefined && lo.ouLine !== null) ? Number(lo.ouLine) : Number(p0.ouLine || Math.round(lp.avgPts * 2)),
      overOdds: lo.overOdds || 1.91,
      underOdds: lo.underOdds || 1.91
    }
  };
}

function buildCustomBballState(hName = 'Custom Home BC', hCode = 'HOM', aName = 'Custom Away BC', aCode = 'AWY', lgName = 'Custom Basketball League') {
  const lp = { id: 'custom-bb', name: lgName, short: lgName.slice(0, 6).toUpperCase(), avgPts: 112.0, hca: 2.8, sigmaM: 12.0, sigmaT: 17.2, avgPace: 98.5, periods: 4, periodMin: 12 };
  const fake = {
    id: '', sport: 'basketball', date: new Date().toISOString(),
    league: { slug: 'custom', name: lgName, shortName: lgName, region: 'Global', profile: lp },
    status: { state: 'pre', detail: 'Custom Game' },
    venue: { name: 'Custom Arena', city: '', country: '', elevation: 150, referee: '' },
    home: { id: 'bh', name: hName, abbr: hCode, c1: '#10b981', c2: '#064e3b', form: ['W', 'W', 'L', 'W', 'L'], lastFive: [], injuries: [], rest: { restDays: 2, b2b: false, games7d: 2 }, rates: { ppg: 115.2, oppg: 109.8, elo: 1710, pace: 99.5, fgPct: 47.6, tpPct: 37.1, rpg: 44.0, apg: 26.5, tov: 12.8, spg: 7.8, bpg: 5.1 }, tag: 'Custom Editable', linescores: [] },
    away: { id: 'ba', name: aName, abbr: aCode, c1: '#38bdf8', c2: '#075985', form: ['L', 'W', 'W', 'L', 'L'], lastFive: [], injuries: [], rest: { restDays: 1, b2b: true, games7d: 3 }, rates: { ppg: 110.4, oppg: 112.6, elo: 1645, pace: 97.8, fgPct: 45.8, tpPct: 35.2, rpg: 41.5, apg: 23.8, tov: 13.9, spg: 7.1, bpg: 4.3 }, tag: 'Custom Editable', linescores: [] },
    odds: null, liveStats: [],
    dataBadges: [{ label: 'Custom Basketball Game', ok: true }, { label: 'Edit 12 Factors', ok: true }],
    prediction: { pH: 0.64, pA: 0.36, margin: 4.5, total: 224.0, spreadLine: -4.5, ouLine: 224.0 }
  };
  app.bHydrated = fake;
  app.bState = buildBballStateFromHydrated(fake);
  recomputeBball(true);
  app.bChatMessages = [{
    role: 'ai',
    text: `🏀 Loaded custom game **${hName} vs ${aName}**. Edit real PPG, pace, injuries & back-to-backs in the **12 Factors** tab — or ask me anything below!`
  }];
}

function recomputeBball(runMc = true) {
  if (!app.bState) return;
  app.bState.kellyMult = app.kellyMult;
  app.bModel = computeBballModel(app.bState);
  if (runMc || !app.bMC) app.bMC = runBballMonteCarlo(app.bModel, 4000);
}

// ── Async Loaders ────────────────────────────────────────────────────────────
async function loadBballFixtures(ymd, force = false) {
  app.bFxDate = ymd;
  app.bFxLoading = true;
  app.bFxError = '';
  app.abExtra = null;
  renderFixtures();
  try {
    const q = force ? `&_t=${Date.now()}` : '';
    const d = await apiGet(`/api/bball/fixtures?date=${ymd}&league=all${q}`);
    app.bFxData = d;
    updateCombinedLiveBadges();
    const st = document.getElementById('top-status');
    if (st && app.sport === 'basketball') st.textContent = `${d.totalFixtures} games · ${d.leagues.length} comps`;
  } catch (err) {
    app.bFxError = err.message || 'Failed to load live basketball fixtures';
  } finally {
    app.bFxLoading = false;
    if (app.sport === 'basketball') renderFixtures();
  }
}

async function loadBballPicks(ymd) {
  app.bPicksDate = ymd;
  app.bPicksLoading = true;
  renderPicks();
  try {
    app.bPicksData = await apiGet(`/api/bball/daily-picks?date=${ymd}`);
  } catch (err) {
    showToast('Basketball scanner error: ' + err.message);
  } finally {
    app.bPicksLoading = false;
    if (app.sport === 'basketball') renderPicks();
  }
}

async function loadBballLeaguesCatalog() {
  try {
    const d = await apiGet('/api/bball/leagues');
    app.bLeaguesCatalog = d.leagues || [];
  } catch (e) {}
  if (app.sport === 'basketball' && app.tab === 'leagues') renderLeagues();
}

async function openBballLeagueDetail(slug) {
  app.bActiveLeagueSlug = slug;
  app.bLgLoading = true;
  app.bActiveLeagueFx = null;
  app.bActiveLeagueSt = null;
  renderLeagues();
  try {
    const start = fmtDateYMD(addDays(NOW, -2));
    const end = fmtDateYMD(addDays(NOW, 14));
    const [fx, st] = await Promise.all([
      apiGet(`/api/bball/fixtures?league=${encodeURIComponent(slug)}&date=${start}-${end}`),
      apiGet(`/api/bball/standings/${encodeURIComponent(slug)}`)
    ]);
    app.bActiveLeagueFx = fx;
    app.bActiveLeagueSt = st;
  } catch (err) {
    showToast('Could not load basketball league details');
  } finally {
    app.bLgLoading = false;
    renderLeagues();
  }
}

async function openLiveBballMatch(eventId, leagueSlug = 'nba') {
  app.sport = 'basketball';
  syncSportSwitchUI();
  app.tab = 'match';
  document.querySelectorAll('.tab-panel').forEach(el => el.classList.toggle('active', el.id === 'tab-match'));
  document.querySelectorAll('[data-tab]').forEach(el => el.classList.toggle('active', el.dataset.tab === 'match'));
  window.scrollTo({ top: 0, behavior: 'smooth' });

  app.bMatchLoading = true;
  app.bMatchSubTab = 'report';
  renderMatch();
  try {
    const hyd = await apiGet(`/api/bball/match/${encodeURIComponent(eventId)}?league=${encodeURIComponent(leagueSlug || 'nba')}`);
    app.bHydrated = hyd;
    app.bState = buildBballStateFromHydrated(hyd);
    recomputeBball(true);
    const m = app.bModel;
    const okF = (hyd.dataBadges || []).filter(b => b.ok).map(b => b.label).join(', ');
    app.bChatMessages = [{
      role: 'ai',
      text: `🏀 **Basketball AI Ready — ${m.away.name} @ ${m.home.name}** (${hyd.league.name})\nAuto-hydrated: _${okF || 'Baseline ratings'}_.\n\n**Projected Score:** \`${m.ptsH.toFixed(1)} – ${m.ptsA.toFixed(1)}\` (${m.home.code} \`${fmtPct(m.pH,1)}\` · ${m.away.code} \`${fmtPct(m.pA,1)}\` · Total \`${m.total.toFixed(1)}\`).\nAsk me about spread cover, Over/Under pace, injuries, back-to-back fatigue, or a 30s TikTok script!`
    }];
  } catch (err) {
    showToast('Could not load basketball game: ' + err.message);
  } finally {
    app.bMatchLoading = false;
    renderMatch();
  }
}

// ── Shared Basketball Fixture Card ───────────────────────────────────────────
function renderBballCardHTML(e, opts = {}) {
  const p = e.prediction;
  const st = e.status;
  const isLive = st.state === 'in';
  const isDone = st.state === 'post';
  const statusHtml = isLive
    ? `<span class="fx-status live"><span class="live-dot red"></span>${esc(st.detail)}</span>`
    : isDone
      ? `<span class="fx-status done">${esc(st.detail)}</span>`
      : `<span class="fx-status pre">${esc(opts.showDate ? fmtLocalShortDate(e.date) + ' · ' : '')}${esc(fmtLocalTime(e.date))}</span>`;

  const scH = (isLive || isDone) && e.home.score !== null ? e.home.score : '';
  const scA = (isLive || isDone) && e.away.score !== null ? e.away.score : '';
  const lsH = (isLive || isDone) && e.home.linescores && e.home.linescores.length
    ? `<span class="bb-ls">${e.home.linescores.map(x => `<span>${esc(x)}</span>`).join('')}</span>` : '';
  const lsA = (isLive || isDone) && e.away.linescores && e.away.linescores.length
    ? `<span class="bb-ls">${e.away.linescores.map(x => `<span>${esc(x)}</span>`).join('')}</span>` : '';

  const lineInfo = (e.odds && (e.odds.details || e.odds.ouLine))
    ? `<span style="color:var(--text-3)">${esc(e.odds.details || `${e.home.abbr} ${p.spreadLine>=0?'+':''}${p.spreadLine.toFixed(1)}`)} · O/U ${e.odds.ouLine || p.ouLine}</span>`
    : '';
  const evTxt = (p.bestEv && p.bestEv.evPct >= 2.0)
    ? `<span class="ev-pill pos" style="font-size:9.5px">${esc(p.bestEv.code)} +${p.bestEv.evPct.toFixed(1)}% EV</span>`
    : lineInfo;

  const inAcca = app.accaSlip.some(x => x.id === `bb_${e.id}`);
  const accaBtn = opts.showAcca
    ? `<button class="btn sm ${inAcca?'emerald':''}" style="min-height:24px;padding:2px 8px;font-size:10px" data-action="toggle-acca" data-id="bb_${esc(e.id)}" data-name="🏀 ${esc(e.home.abbr+' vs '+e.away.abbr)}" data-pick="${esc(p.aiPick)}" data-prob="${p.aiPickP}" data-odd="${(1/Math.max(p.aiPickP,0.05)).toFixed(2)}">${inAcca?'✓ In Acca':'+ Acca'}</button>`
    : '';

  const lgTag = opts.showLeague
    ? `<span style="font-size:10px;color:var(--text-3);font-weight:700;max-width:52%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(e.league.shortName || e.league.name)}</span>` : '';

  const spTxt = `${e.home.abbr} ${p.spreadLine >= 0 ? '+' : ''}${p.spreadLine.toFixed(1)}`;
  return `
    <div class="fx-card" role="button" tabindex="0" data-action="open-bball-match" data-id="${esc(e.id)}" data-slug="${esc(e.league.slug)}">
      <div class="fx-top">
        <div style="display:flex;align-items:center;gap:7px;min-width:0;flex:1">${statusHtml}${lgTag}</div>
        <div style="display:flex;align-items:center;gap:5px">${evTxt}${accaBtn}</div>
      </div>
      <div class="fx-main">
        <div class="fx-teams">
          <div class="fx-trow">
            <div class="fx-tinfo">
              ${logoImg(e.home.logo, { code: e.home.abbr, c1: e.home.c1, c2: e.home.c2 }, 21)}
              <span class="tm-name">${esc(e.home.name)}</span>
              ${e.home.record ? `<span class="tm-rec">(${esc(e.home.record)})</span>` : ''}
            </div>
            <div style="display:flex;align-items:center;gap:6px">${lsH}<span class="tm-score" style="${e.home.winner?'color:var(--home-bright)':''}">${scH}</span></div>
          </div>
          <div class="fx-trow">
            <div class="fx-tinfo">
              ${logoImg(e.away.logo, { code: e.away.abbr, c1: e.away.c1, c2: e.away.c2 }, 21)}
              <span class="tm-name">${esc(e.away.name)}</span>
              ${e.away.record ? `<span class="tm-rec">(${esc(e.away.record)})</span>` : ''}
            </div>
            <div style="display:flex;align-items:center;gap:6px">${lsA}<span class="tm-score" style="${e.away.winner?'color:var(--away-bright)':''}">${scA}</span></div>
          </div>
        </div>
        <div class="fx-ai-pill">
          <span class="grade-chip ${p.aiPickType}">AI: ${esc(p.aiPick)}</span>
          <span class="mono" style="font-size:10px;color:var(--text-3)">${fmtPct(p.aiPickP,0)} · Gr ${p.grade}</span>
        </div>
      </div>
      <div class="fx-bar-row">
        <div class="mini-pbar">
          <div class="h" style="width:${(p.pH*100).toFixed(1)}%"></div>
          <div class="a" style="width:${(p.pA*100).toFixed(1)}%"></div>
        </div>
        <div class="fx-foot">
          <span><b style="color:var(--home-bright)">${e.home.abbr} ${Math.round(p.pH*100)}%</b> / <b style="color:var(--away-bright)">${100 - Math.round(p.pH*100)}% ${e.away.abbr}</b></span>
          <span>Proj ${esc(p.topScore)} · Tot ${p.total.toFixed(1)} · ${esc(spTxt)}</span>
        </div>
      </div>
    </div>`;
}

// ── BASKETBALL TAB 1: FIXTURES ───────────────────────────────────────────────
function renderBballFixtures() {
  const root = document.getElementById('tab-fixtures');
  const d = app.bFxData;
  const disc = app.disclaimerDismissed ? '' : `
    <div class="disclaimer-bar" style="border-color:rgba(251,146,60,0.34);background:rgba(251,146,60,0.08)">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fb923c" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
      <div><strong>Live Basketball AI (NBA · EuroLeague · EuroCup · NCAA D1 · G League · NBL).</strong> Tap any game for 12-factor tempo-free Gaussian projections, official injury reports, spreads, O/U &amp; AI chat. <em>Statistical estimates — never guaranteed wins.</em></div>
      <button style="margin-left:auto;color:var(--text-3);font-size:14px" data-action="dismiss-disc">✕</button>
    </div>`;

  let body = '';
  if (app.bFxLoading) {
    body = `<div class="skel"></div><div class="skel"></div><div class="skel"></div><div class="skel"></div>`;
  } else if (app.bFxError) {
    body = `<div class="card" style="text-align:center;padding:24px"><div style="color:#fb7185;font-weight:700;margin-bottom:8px">${esc(app.bFxError)}</div><button class="btn emerald" data-action="bfx-date" data-date="${app.bFxDate}">Retry Feed</button></div>`;
  } else if (d) {
    const q = app.bFxSearch.trim().toLowerCase();
    const filtered = (d.fixtures || []).filter(e => {
      if (app.bFxStatus === 'in' && e.status.state !== 'in') return false;
      if (app.bFxStatus === 'pre' && e.status.state !== 'pre') return false;
      if (app.bFxStatus === 'post' && e.status.state !== 'post') return false;
      if (app.bFxStatus === 'odds' && !e.odds) return false;
      if (app.bFxLeague !== 'all' && e.league.slug !== app.bFxLeague) return false;
      if (q && !`${e.home.name} ${e.home.fullName} ${e.away.name} ${e.away.fullName} ${e.league.name}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const groups = [];
    const gm = {};
    for (const e of filtered) {
      const k = e.league.slug;
      if (!gm[k]) { gm[k] = { key: k, league: e.league, items: [], live: 0 }; groups.push(gm[k]); }
      gm[k].items.push(e);
      if (e.status.state === 'in') gm[k].live++;
    }
    groups.sort((a, b) => (b.live > 0 ? 1 : 0) - (a.live > 0 ? 1 : 0) || a.league.priority - b.league.priority);

    const kpis = `
      <div class="grid-4" style="margin-bottom:10px">
        <div class="kpi-box"><span class="k-lbl">Games Found</span><span class="k-val">${filtered.length}</span><span class="k-sub">of ${d.totalFixtures} live feed</span></div>
        <div class="kpi-box"><span class="k-lbl">Leagues Active</span><span class="k-val">${groups.length}</span><span class="k-sub">NBA, Euro, NCAA…</span></div>
        <div class="kpi-box"><span class="k-lbl">In-Play Live</span><span class="k-val" style="color:${d.liveCount?'#fb7185':'var(--text)'}">${d.liveCount}</span><span class="k-sub">${d.liveCount?'Quarter-by-quarter':'Check tip-off'}</span></div>
        <div class="kpi-box"><span class="k-lbl">With Spread/O-U</span><span class="k-val" style="color:#fb923c">${d.withOddsCount}</span><span class="k-sub">EV% scanned</span></div>
      </div>`;

    const groupsHtml = groups.length ? groups.map(g => {
      const col = !!app.collapsedLeagues['bb_' + g.key];
      const logo = g.league.logo && g.league.logo.startsWith('https://')
        ? `<img class="lg-logo" src="${esc(g.league.logo)}" alt="" loading="lazy" onerror="this.style.display='none'">`
        : `<span style="width:20px;height:20px;border-radius:5px;background:rgba(251,146,60,0.16);display:grid;place-items:center;font-size:11px">🏀</span>`;
      return `
        <div class="league-group">
          <button class="league-group-head" data-action="toggle-lg" data-key="bb_${esc(g.key)}">
            <div class="lg-head-left">
              ${logo}
              <div style="min-width:0">
                <div class="lg-name">${esc(g.league.name)}</div>
                <div class="lg-region">${esc(g.league.region)} · ${g.items.length} ${g.items.length===1?'game':'games'}${g.live?` · ${g.live} LIVE`:''}</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px">
              <span class="pill-badge" style="font-size:9px" data-action="jump-bball-league" data-slug="${esc(g.league.slug)}">Table</span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="color:var(--text-3);transform:${col?'rotate(-90deg)':'rotate(0)'}"><polyline points="6 9 12 15 18 9"/></svg>
            </div>
          </button>
          ${col ? '' : g.items.map(ev => renderBballCardHTML(ev)).join('')}
        </div>`;
    }).join('') : `<div class="card" style="text-align:center;padding:26px;color:var(--text-3)">No basketball games match this filter on <strong>${fmtDateISO(app.bFxDate)}</strong>.<br><br><button class="btn sm emerald" data-action="bfx-clear">Reset Filters</button></div>`;

    const abBlock = app.apiFootballKey
      ? `<div class="card card-tight" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
           <span style="font-size:12px;color:var(--text-2)"><strong>API-Sports Connected:</strong> Pull 400+ extra global basketball leagues (BAL, ACB, CBA, BSL…)</span>
           <button class="btn sm sky" data-action="load-ab-extra">Fetch Extra Leagues</button>
         </div>` : '';
    const abList = app.abExtra
      ? `<div class="card"><div class="card-header"><div class="card-title">API-Basketball Extra Feed (${app.abExtra.count} games)</div></div>
          <div style="max-height:280px;overflow-y:auto">${app.abExtra.fixtures.slice(0,120).map(x => `
            <div class="l5-row"><div style="min-width:0;flex:1"><strong>${esc(x.home)} vs ${esc(x.away)}</strong><div style="font-size:10px;color:var(--text-3)">${esc(x.league)} · ${esc(x.status)}</div></div>
            <button class="btn sm" data-action="open-ab-custom" data-h="${esc(x.home)}" data-a="${esc(x.away)}" data-l="${esc(x.league)}">Analyze →</button></div>`).join('')}</div></div>` : '';

    body = kpis + abBlock + abList + groupsHtml;
  }

  const lgChips = [['all', 'All Leagues'], ['nba', 'NBA'], ['euroleague', 'EuroLeague'], ['mens-college-basketball', 'NCAA Men'], ['eurocup', 'EuroCup'], ['womens-college-basketball', 'NCAA Women'], ['nba-development', 'G League'], ['nbl', 'NBL']];
  root.innerHTML = `
    ${disc}
    <div class="card card-tight">
      <div style="display:flex;align-items:center;gap:7px;margin-bottom:8px">
        <div class="scroll-pills" style="margin-bottom:0;flex:1">${buildDatePills(app.bFxDate, 'bfx-date')}</div>
        <input type="date" id="bfx-datepicker" class="input mono" style="width:132px;min-height:32px;padding:4px 7px;font-size:11.5px;flex-shrink:0" value="${fmtDateISO(app.bFxDate)}">
      </div>
      <div class="search-wrap">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="search" id="bfx-search" class="input" placeholder="Search Lakers, Celtics, Partizan, Barcelona, Duke..." value="${esc(app.bFxSearch)}">
      </div>
      <div class="scroll-pills" style="margin-bottom:6px">
        <button class="pill-btn ${app.bFxStatus==='all'?'active':''}" data-action="bfx-status" data-v="all">All</button>
        <button class="pill-btn ${app.bFxStatus==='in'?'live-active':''}" data-action="bfx-status" data-v="in"><span class="live-dot red"></span> Live Now${d && d.liveCount ? ` (${d.liveCount})` : ''}</button>
        <button class="pill-btn ${app.bFxStatus==='pre'?'active':''}" data-action="bfx-status" data-v="pre">Upcoming</button>
        <button class="pill-btn ${app.bFxStatus==='post'?'active':''}" data-action="bfx-status" data-v="post">Final</button>
        <button class="pill-btn ${app.bFxStatus==='odds'?'active':''}" data-action="bfx-status" data-v="odds">With Lines</button>
      </div>
      <div class="scroll-pills" style="margin-bottom:0">
        ${lgChips.map(([sl, lb]) => `<button class="pill-btn ${app.bFxLeague===sl?'active':''}" data-action="bfx-lg" data-v="${sl}">${lb}</button>`).join('')}
      </div>
    </div>
    ${body}`;

  const dp = document.getElementById('bfx-datepicker');
  if (dp) dp.addEventListener('change', e => { if (e.target.value) loadBballFixtures(e.target.value.replace(/-/g, '')); });
  const si = document.getElementById('bfx-search');
  if (si) si.addEventListener('input', e => { app.bFxSearch = e.target.value; renderBballFixtures(); const n = document.getElementById('bfx-search'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
}

// ── BASKETBALL TAB 2: AI PICKS SCANNER ───────────────────────────────────────
function renderBballPicks(accaHtml) {
  const root = document.getElementById('tab-picks');
  const d = app.bPicksData;
  let body = '';
  if (app.bPicksLoading) {
    body = `<div class="skel"></div><div class="skel"></div><div class="skel"></div>`;
  } else if (d) {
    const map = {
      high: { title: '🏀 Top Basketball Leans', sub: 'Ranked by data signals + win probability edge', items: d.highConfidence },
      value: { title: '📈 Best Value Edges (EV%)', sub: 'Model probabilities exceeding live sportsbook lines', items: d.valueEdges },
      over: { title: '🔥 High-Tempo Over Watch', sub: 'Fastest projected scoring environments', items: d.goalsOver },
      under: { title: '🛡 Grind-Out Under Watch', sub: 'Tightest defensive / slowest projected totals', items: d.goalsUnder },
      upset: { title: '⚡ Live Underdog Radar', sub: 'Dogs (+4.0 or ≥2.40 ML) with strong resistance', items: d.upsetWatch }
    };
    const cur = map[app.bPicksCat] || map.high;
    body = `
      <div class="grid-3" style="margin-bottom:10px">
        <div class="kpi-box"><span class="k-lbl">Games Scanned</span><span class="k-val">${d.scannedTotal}</span><span class="k-sub">${d.scannedPool} active/up</span></div>
        <div class="kpi-box"><span class="k-lbl">With Live Lines</span><span class="k-val" style="color:#fb923c">${d.withOdds}</span><span class="k-sub">Spread &amp; O/U</span></div>
        <div class="kpi-box"><span class="k-lbl">Positive EV Found</span><span class="k-val" style="color:var(--home-bright)">${d.valueEdges.length}</span><span class="k-sub">Verify injuries</span></div>
      </div>
      ${accaHtml}
      <div class="league-group">
        <div class="league-group-head">
          <div style="min-width:0;flex:1"><div class="lg-name">${cur.title} (${cur.items.length})</div><div class="lg-region">${cur.sub}</div></div>
          <span class="pill-badge bball" style="flex-shrink:0">AI Scan</span>
        </div>
        ${cur.items.length ? cur.items.map(e => renderBballCardHTML(e, { showLeague: true, showAcca: true })).join('') : `<div style="padding:24px;text-align:center;color:var(--text-3)">No games qualified on ${fmtDateISO(app.bPicksDate)}. Try <strong>Tomorrow</strong> or <strong>Thu/Sat</strong> for big NBA &amp; NCAA slates!</div>`}
      </div>
      <div class="hint-note">${esc(d.disclaimer)} Note: you can mix <strong>⚽ Football + 🏀 Basketball</strong> legs inside the same Acca Reality Check above!</div>`;
  }

  root.innerHTML = `
    <div class="card card-tight">
      <div class="card-header" style="margin-bottom:6px">
        <div class="card-title">🏀 Global Basketball AI Scanner</div>
        <span class="pill-badge bball">Gaussian Model</span>
      </div>
      <div class="scroll-pills">${buildDatePills(app.bPicksDate, 'bpicks-date')}</div>
      <div class="scroll-pills" style="margin-bottom:0">
        <button class="pill-btn ${app.bPicksCat==='high'?'active':''}" data-action="bpicks-cat" data-v="high">Top Leans</button>
        <button class="pill-btn ${app.bPicksCat==='value'?'active':''}" data-action="bpicks-cat" data-v="value">Value EV%</button>
        <button class="pill-btn ${app.bPicksCat==='over'?'active':''}" data-action="bpicks-cat" data-v="over">Over Totals</button>
        <button class="pill-btn ${app.bPicksCat==='under'?'active':''}" data-action="bpicks-cat" data-v="under">Under Totals</button>
        <button class="pill-btn ${app.bPicksCat==='upset'?'active':''}" data-action="bpicks-cat" data-v="upset">Underdogs</button>
      </div>
    </div>
    ${body}`;
}

// ── BASKETBALL TAB 3: DEEP 12-FACTOR MATCH AI LAB ────────────────────────────
function fmtBSlider(path, v) {
  if (path.endsWith('.elo') || path === 'ctx.altitude' || path === 'ctx.travelKm') return Math.round(v) + (path.endsWith('altitude') ? ' m' : path.endsWith('travelKm') ? ' km' : '');
  if (path.endsWith('Pct') || path.endsWith('Rate') && !path.includes('Foul')) return v.toFixed(1) + '%';
  if (path === 'ctx.crowd') return Math.round(v) + '%';
  if (path === 'weights.eloWeight' || path === 'weights.marketBlend') return Math.round(v * 100) + '%';
  if (path.endsWith('.venueSplit') || path === 'ctx.steamPts') return `${v >= 0 ? '+' : ''}${v.toFixed(1)} pt`;
  if (path.endsWith('.restDays')) return `${Math.round(v)}d`;
  if (path.endsWith('.games7d')) return `${Math.round(v)} gms`;
  if (path.endsWith('.totalOut')) return `${Math.round(v)} out`;
  if (path.endsWith('.coach') || path.endsWith('.bench') || path.endsWith('.clutch') || path.endsWith('.transition')) return `${Math.round(v)}/100`;
  if (path === 'ctx.refFoulRate') return `${Math.round(v)} fouls`;
  return v.toFixed(1);
}

function buildBballFactorBody(id) {
  const S = app.bState, H = S.home, A = S.away, C = S.ctx, W = S.weights, lp = S.leagueProfile;
  const loP = Math.round(lp.avgPts * 0.65), hiP = Math.round(lp.avgPts * 1.35);
  const loPc = Math.round(lp.avgPace * 0.84), hiPc = Math.round(lp.avgPace * 1.18);
  const sr = (p, l, v, mn, mx, st, c = '') => sliderRow(p, l, v, mn, mx, st, fmtBSlider(p, v), c);
  const tg = (p, l, on, c = 'on') => `<button class="chip-toggle ${on?c:''}" data-action="btoggle-bool" data-path="${p}">${on?'● ':'○ '}${l}</button>`;

  if (id === 'core') {
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title"><span>${esc(H.name)}</span><span class="mono">${Math.round(H.elo)} Elo</span></div>${sr('home.elo','Team Elo Rating',H.elo,1250,2100,5)}${sr('home.ppg','Points Scored / g',H.ppg,loP,hiP,0.5)}${sr('home.oppg','Points Allowed / g',H.oppg,loP,hiP,0.5)}</div>
      <div class="side-panel away"><div class="side-panel-title"><span>${esc(A.name)}</span><span class="mono">${Math.round(A.elo)} Elo</span></div>${sr('away.elo','Team Elo Rating',A.elo,1250,2100,5,'away-range')}${sr('away.ppg','Points Scored / g',A.ppg,loP,hiP,0.5,'away-range')}${sr('away.oppg','Points Allowed / g',A.oppg,loP,hiP,0.5,'away-range')}</div>
    </div><div class="side-panel neutral" style="margin-top:8px">${sr('weights.eloWeight','Elo Blend Weight',W.eloWeight,0,0.6,0.02,'amber-range')}</div>`;
  }
  if (id === 'pace') {
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)}</div>${sr('home.pace','Pace (poss/g)',H.pace,loPc,hiPc,0.5)}${sr('home.transition','Transition Attack',H.transition,20,95,1)}</div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)}</div>${sr('away.pace','Pace (poss/g)',A.pace,loPc,hiPc,0.5,'away-range')}${sr('away.transition','Transition Attack',A.transition,20,95,1,'away-range')}</div>
    </div>`;
  }
  if (id === 'form') {
    const mk = (sd, arr) => arr.map((r, i) => `<button class="wdl-btn ${r}" data-action="bcycle-wl" data-side="${sd}" data-idx="${i}">${r}</button>`).join('');
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.code)} Last 5 (Old→New)</div><div class="wdl-row" style="margin-bottom:8px">${mk('home',H.form)}</div>${sr('home.venueSplit','Home Split (pts)',H.venueSplit,-4,4,0.2)}</div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.code)} Last 5 (Old→New)</div><div class="wdl-row" style="margin-bottom:8px">${mk('away',A.form)}</div>${sr('away.venueSplit','Road Split (pts)',A.venueSplit,-4,4,0.2,'away-range')}</div>
    </div>`;
  }
  if (id === 'injury') {
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)} Absences</div><div class="toggle-grid">${tg('home.inj.starScorer','Star Scorer Out',H.inj.starScorer)}${tg('home.inj.primaryPg','Primary PG Out',H.inj.primaryPg)}${tg('home.inj.rimProtector','Rim Protector Out',H.inj.rimProtector)}${tg('home.inj.sixthMan','6th Man Out',H.inj.sixthMan)}${tg('home.inj.returning','Star Returning',H.inj.returning,'on-good')}</div><div style="margin-top:8px">${sr('home.inj.totalOut','Total Players Out',H.inj.totalOut,0,10,1)}</div></div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)} Absences</div><div class="toggle-grid">${tg('away.inj.starScorer','Star Scorer Out',A.inj.starScorer)}${tg('away.inj.primaryPg','Primary PG Out',A.inj.primaryPg)}${tg('away.inj.rimProtector','Rim Protector Out',A.inj.rimProtector)}${tg('away.inj.sixthMan','6th Man Out',A.inj.sixthMan)}${tg('away.inj.returning','Star Returning',A.inj.returning,'on-good')}</div><div style="margin-top:8px">${sr('away.inj.totalOut','Total Players Out',A.inj.totalOut,0,10,1,'away-range')}</div></div>
    </div>`;
  }
  if (id === 'shooting') {
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)}</div>${sr('home.fgPct','Field Goal %',H.fgPct,34,58,0.2)}${sr('home.tpPct','3-Point %',H.tpPct,24,46,0.2)}${sr('home.threeRate','3P Attempt Rate',H.threeRate,18,56,1)}</div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)}</div>${sr('away.fgPct','Field Goal %',A.fgPct,34,58,0.2,'away-range')}${sr('away.tpPct','3-Point %',A.tpPct,24,46,0.2,'away-range')}${sr('away.threeRate','3P Attempt Rate',A.threeRate,18,56,1,'away-range')}</div>
    </div>`;
  }
  if (id === 'rebound') {
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)}</div>${sr('home.rpg','Rebounds / g',H.rpg,24,56,0.5)}${sr('home.orebRate','Off. Rebound %',H.orebRate,14,38,0.5)}${sr('home.bpg','Blocks / g',H.bpg,1,10,0.2)}</div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)}</div>${sr('away.rpg','Rebounds / g',A.rpg,24,56,0.5,'away-range')}${sr('away.orebRate','Off. Rebound %',A.orebRate,14,38,0.5,'away-range')}${sr('away.bpg','Blocks / g',A.bpg,1,10,0.2,'away-range')}</div>
    </div>`;
  }
  if (id === 'turnovers') {
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)}</div>${sr('home.tov','Turnovers / g (lower better)',H.tov,7,22,0.2)}${sr('home.spg','Steals / g',H.spg,3,14,0.2)}${sr('home.apg','Assists / g',H.apg,8,34,0.5)}</div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)}</div>${sr('away.tov','Turnovers / g (lower better)',A.tov,7,22,0.2,'away-range')}${sr('away.spg','Steals / g',A.spg,3,14,0.2,'away-range')}${sr('away.apg','Assists / g',A.apg,8,34,0.5,'away-range')}</div>
    </div>`;
  }
  if (id === 'freethrows') {
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)}</div>${sr('home.ftr','FT Rate (FTA/FGA %)',H.ftr,12,42,0.5)}${sr('home.ftPct','Free Throw %',H.ftPct,60,88,0.5)}</div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)}</div>${sr('away.ftr','FT Rate (FTA/FGA %)',A.ftr,12,42,0.5,'away-range')}${sr('away.ftPct','Free Throw %',A.ftPct,60,88,0.5,'away-range')}</div>
    </div><div class="side-panel neutral" style="margin-top:8px">${sr('ctx.refFoulRate','Crew Avg Fouls / g',C.refFoulRate,28,54,1,'amber-range')}</div>`;
  }
  if (id === 'fatigue') {
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)}</div>${sr('home.fat.restDays','Days Rest',H.fat.restDays,1,10,1)}${sr('home.fat.games7d','Games Last 7d',H.fat.games7d,0,5,1)}<div class="toggle-grid">${tg('home.fat.b2b','Back-to-Back (B2B)',H.fat.b2b)}${tg('home.fat.threeInFour','3-in-4 Nights',H.fat.threeInFour)}${tg('home.fat.otPrev','OT Last Game',H.fat.otPrev)}</div></div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)}</div>${sr('away.fat.restDays','Days Rest',A.fat.restDays,1,10,1,'away-range')}${sr('away.fat.games7d','Games Last 7d',A.fat.games7d,0,5,1,'away-range')}<div class="toggle-grid">${tg('away.fat.b2b','Road B2B',A.fat.b2b)}${tg('away.fat.threeInFour','3-in-4 Nights',A.fat.threeInFour)}${tg('away.fat.otPrev','OT Last Game',A.fat.otPrev)}</div></div>
    </div>`;
  }
  if (id === 'venue') {
    return `<div class="side-panel neutral" style="margin-top:8px"><div class="toggle-grid" style="margin-bottom:8px">${tg('ctx.neutralVenue','Neutral Court',C.neutralVenue,'on-amber')}</div>${sr('ctx.crowd','Arena Crowd Energy',C.crowd,20,100,1,'amber-range')}${sr('ctx.altitude','Arena Altitude (Denver 1609m)',C.altitude,0,2600,50,'amber-range')}${sr('ctx.travelKm','Away Travel Distance',C.travelKm,0,6000,50,'amber-range')}</div>`;
  }
  if (id === 'tactics') {
    const so = sel => Object.entries(BBALL_STYLES).map(([k, v]) => `<option value="${k}" ${k===sel?'selected':''}>${esc(v)}</option>`).join('');
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)}</div><div class="ctrl"><div class="field-label">System</div><select class="input" data-bb-sel="home.style">${so(H.style)}</select></div>${sr('home.coach','Coaching Rating',H.coach,35,98,1)}${sr('home.bench','Bench Depth',H.bench,30,96,1)}${sr('home.clutch','Clutch Execution',H.clutch,30,96,1)}</div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)}</div><div class="ctrl"><div class="field-label">System</div><select class="input" data-bb-sel="away.style">${so(A.style)}</select></div>${sr('away.coach','Coaching Rating',A.coach,35,98,1,'away-range')}${sr('away.bench','Bench Depth',A.bench,30,96,1,'away-range')}${sr('away.clutch','Clutch Execution',A.clutch,30,96,1,'away-range')}</div>
    </div>`;
  }
  if (id === 'market') {
    const ko = sel => Object.entries(BBALL_STAKES).map(([k, v]) => `<option value="${k}" ${k===sel?'selected':''}>${esc(v.label)}</option>`).join('');
    return `<div class="side-panel neutral" style="margin-top:8px">
      <div class="dual-col" style="margin-top:0">
        <div class="ctrl"><div class="field-label">${esc(H.code)} Stakes</div><select class="input" data-bb-sel="home.stakes">${ko(H.stakes)}</select></div>
        <div class="ctrl"><div class="field-label">${esc(A.code)} Stakes</div><select class="input" data-bb-sel="away.stakes">${ko(A.stakes)}</select></div>
      </div>
      <div class="toggle-grid" style="margin-bottom:8px">${tg('ctx.rivalry','Conference Rivalry / Playoff Intensity',C.rivalry,'on-amber')}</div>
      <div class="grid-4" style="margin-bottom:8px">
        <div><div class="field-label">${esc(H.code)} Spread</div><input type="number" step="0.5" class="input mono" data-bb-odd="homeSpread" value="${S.odds.homeSpread}"></div>
        <div><div class="field-label">O/U Total</div><input type="number" step="0.5" class="input mono" data-bb-odd="ouLine" value="${S.odds.ouLine}"></div>
        <div><div class="field-label">${esc(H.code)} ML</div><input type="number" step="0.01" class="input mono" data-bb-odd="h" value="${S.odds.h}"></div>
        <div><div class="field-label">${esc(A.code)} ML</div><input type="number" step="0.01" class="input mono" data-bb-odd="a" value="${S.odds.a}"></div>
      </div>
      ${sr('weights.marketBlend','Market Blend (0%=Pure)',W.marketBlend,0,0.85,0.05,'amber-range')}
      ${sr('ctx.steamPts','Pre-Tip Steam (pts)',C.steamPts,-4,4,0.2,'amber-range')}
    </div>`;
  }
  return '';
}

function buildBballCaption(m, style) {
  const fairSp = m.margin >= 0 ? `${m.home.code} ${(-m.margin).toFixed(1)}` : `${m.away.code} ${m.margin.toFixed(1)}`;
  const drv = [...m.impacts].sort((a, b) => Math.abs(b.ptsNet) - Math.abs(a.ptsNet))[0];
  const who = drv.ptsNet >= 0 ? m.home.name : m.away.name;
  if (style === 'tiktok') {
    return `[30s BASKETBALL AI PREVIEW SCRIPT]\n\nHOOK (0-4s):\n"${m.away.name} at ${m.home.name} — here's what our 12-factor basketball AI projects."\n\nNUMBERS (4-15s):\n"Model score is ${Math.round(m.ptsH)} to ${Math.round(m.ptsA)} (${m.home.code} ${fmtPct(m.pH,1)} vs ${m.away.code} ${fmtPct(m.pA,1)}). Combined total sits at ${m.total.toFixed(1)} at ${m.expPace.toFixed(1)} pace."\n\nSPREAD & TOTAL (15-24s):\n"Fair spread is ${fairSp}. Against ${m.home.code} ${m.spLine>=0?'+':''}${m.spLine.toFixed(1)}, ${m.pHomeCover>=0.5?m.home.code:m.away.code} covers ${fmtPct(Math.max(m.pHomeCover,m.pAwayCover),0)}. Total ${m.ouLine.toFixed(1)} leans ${m.pOver>=0.5?'Over':'Under'} (${fmtPct(Math.max(m.pOver,m.pUnder),0)}). Top driver: ${drv.name} (${who})."\n\nOUTRO (24-30s):\n"Clarity ${m.confidenceScore}/100 — 3-point variance is real, nothing is guaranteed. Who covers?"`;
  }
  if (style === 'thread') {
    return `🏀 ${m.away.name} @ ${m.home.name} (${m.league.name}) — PitchIQ Live AI\n\nProjected Score: ${m.ptsH.toFixed(1)} – ${m.ptsA.toFixed(1)} (Total ${m.total.toFixed(1)})\nWin Prob (incl. OT): ${m.home.code} ${fmtPct(m.pH,1)} (Fair ${fOdd(1/m.pH)}) | ${m.away.code} ${fmtPct(m.pA,1)} (Fair ${fOdd(1/m.pA)})\nFair Spread: ${fairSp} | Active ${m.home.code} ${m.spLine>=0?'+':''}${m.spLine.toFixed(1)} (${fmtPct(m.pHomeCover,1)} cover)\nTotal O/U ${m.ouLine.toFixed(1)}: Over ${fmtPct(m.pOver,1)} | Under ${fmtPct(m.pUnder,1)}\nPace: ${m.expPace.toFixed(1)} | OT Chance: ${fmtPct(m.pOT,1)} | Top Band: ${m.topBand.label}\nTop Driver: ${drv.name} → ${who} (+${Math.abs(drv.ptsNet).toFixed(1)} pts)\n\n⚠️ Statistical Gaussian probabilities — verify injuries before tip-off, never guaranteed.`;
  }
  return `🏀 *${m.away.name} @ ${m.home.name}* (${m.league.name})\n🤖 *AI Score:* ${Math.round(m.ptsH)} – ${Math.round(m.ptsA)} (Total ${m.total.toFixed(1)})\n\n🟢 ${m.home.code}: *${fmtPct(m.pH,1)}* (Fair ${fOdd(1/m.pH)})\n🔵 ${m.away.code}: *${fmtPct(m.pA,1)}* (Fair ${fOdd(1/m.pA)})\n\n• Fair Line: *${fairSp}* · Active ${m.spLine>=0?'+':''}${m.spLine.toFixed(1)} (${fmtPct(m.pHomeCover,0)} cover)\n• O/U ${m.ouLine.toFixed(1)}: *${m.pOver>=0.5?'Over':'Under'} ${fmtPct(Math.max(m.pOver,m.pUnder),0)}*\n• Pace: ${m.expPace.toFixed(1)} · OT: ${fmtPct(m.pOT,1)}\n\n_PitchIQ Live AI — statistical preview, not a guarantee._`;
}

function updateBballHeroLive() {
  const m = app.bModel;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('bb-ptsh', m.ptsH.toFixed(1));
  set('bb-ptsa', m.ptsA.toFixed(1));
  set('bb-ph', fmtPct(m.pH, 1));
  set('bb-pa', fmtPct(m.pA, 1));
  set('bb-oh', `Fair ${fOdd(1/m.pH)}`);
  set('bb-oa', `Fair ${fOdd(1/m.pA)}`);
  set('bb-tot', `Tot ${m.total.toFixed(1)} · OT ${fmtPct(m.pOT,1)}`);
  const bh = document.getElementById('bb-bar-h'), ba = document.getElementById('bb-bar-a');
  if (bh) bh.style.width = `${(m.pH*100).toFixed(1)}%`;
  if (ba) ba.style.width = `${(m.pA*100).toFixed(1)}%`;
  for (const imp of m.impacts) {
    const el = document.querySelector(`[data-bdelta="${imp.id}"]`);
    if (!el) continue;
    const a = Math.abs(imp.ptsNet);
    el.className = `delta-badge ${a < 0.25 ? 'n' : imp.ptsNet > 0 ? 'h' : 'a'}`;
    el.textContent = a < 0.25 ? 'EVEN' : `${imp.ptsNet > 0 ? m.home.code : m.away.code} +${a.toFixed(1)}pt`;
  }
}

function renderBballMatch() {
  const root = document.getElementById('tab-match');
  if (app.bMatchLoading) {
    root.innerHTML = `<div class="card" style="text-align:center;padding:24px"><div style="font-weight:800;margin-bottom:6px;color:#fb923c">Hydrating Live 12-Factor Basketball Game...</div><div style="font-size:12px;color:var(--text-3);margin-bottom:14px">Loading live standings, official injury report, Last-5 schedule, B2B rest days, boxscore &amp; spreads</div><div class="skel"></div><div class="skel"></div></div>`;
    return;
  }
  if (!app.bState || !app.bModel) buildCustomBballState();

  const hyd = app.bHydrated, S = app.bState, m = app.bModel, mc = app.bMC;
  const fav = m.pH >= m.pA ? 'h' : 'a';
  const isLiveOrDone = hyd && hyd.status && hyd.status.state !== 'pre';
  const liveChip = isLiveOrDone && hyd.home.score !== null
    ? `<span class="pill-badge ${hyd.status.state==='in'?'danger':''}">${hyd.status.state==='in'?'● LIVE':'FINAL'}: ${hyd.home.score} – ${hyd.away.score} (${esc(hyd.status.detail)})</span>`
    : `<span class="pill-badge">${esc(fmtLocalShortDate(hyd.date))} · ${esc(fmtLocalTime(hyd.date))}</span>`;
  const badges = (hyd.dataBadges || []).map(b => `<span class="h-badge ${b.ok?'ok':''}">${b.ok?'✓ ':'○ '}${esc(b.label)}</span>`).join('');
  const venueLine = hyd.venue && hyd.venue.name ? `${esc(hyd.venue.name)}${hyd.venue.city ? ` · ${esc(hyd.venue.city)}` : ''}${hyd.venue.capacity ? ` · Cap ${Number(hyd.venue.capacity).toLocaleString()}` : ''}` : '';
  const formDots = arr => arr.map(r => `<span class="f-dot ${r}">${r}</span>`).join('');
  const fairSp = m.margin >= 0 ? `${m.home.code} ${(-m.margin).toFixed(1)}` : `${m.away.code} ${m.margin.toFixed(1)}`;
  const grade = m.confidenceScore >= 74 && Math.max(m.pH, m.pA) >= 0.60 ? 'A' : m.confidenceScore >= 60 ? 'B' : m.confidenceScore >= 48 ? 'C' : 'D';
  const confTone = m.confidenceScore >= 72 ? 'emerald' : m.confidenceScore >= 54 ? 'amber' : 'danger';

  // Quarter linescore strip if live/FT
  let lsStrip = '';
  if (isLiveOrDone && ((hyd.home.linescores && hyd.home.linescores.length) || (hyd.away.linescores && hyd.away.linescores.length))) {
    const nq = Math.max(hyd.home.linescores.length, hyd.away.linescores.length);
    const hdrs = Array.from({ length: nq }, (_, i) => i < m.league.periods ? (m.league.periods === 2 ? `H${i+1}` : `Q${i+1}`) : `OT${i - m.league.periods + 1}`);
    lsStrip = `<div style="overflow-x:auto;margin-bottom:10px"><table class="data-tbl" style="min-width:260px;font-size:11.5px;background:rgba(8,13,18,0.55);border-radius:9px">
      <thead><tr><th>Team</th>${hdrs.map(h=>`<th class="num">${h}</th>`).join('')}<th class="num">T</th></tr></thead>
      <tbody>
        <tr><td><strong style="color:var(--home-bright)">${esc(m.home.code)}</strong></td>${hdrs.map((_,i)=>`<td class="num">${esc(hyd.home.linescores[i]||'—')}</td>`).join('')}<td class="num" style="font-weight:900">${hyd.home.score??'—'}</td></tr>
        <tr><td><strong style="color:var(--away-bright)">${esc(m.away.code)}</strong></td>${hdrs.map((_,i)=>`<td class="num">${esc(hyd.away.linescores[i]||'—')}</td>`).join('')}<td class="num" style="font-weight:900">${hyd.away.score??'—'}</td></tr>
      </tbody></table></div>`;
  }

  let subHtml = '';
  if (app.bMatchSubTab === 'report') {
    const dynHead = m.pH >= 0.64 ? `AI projects ${m.home.name} as a strong home favorite (${fmtPct(m.pH,1)})`
      : m.pA >= 0.64 ? `AI projects ${m.away.name} as a road favorite (${fmtPct(m.pA,1)})`
      : Math.abs(m.margin) >= 2.5 ? `Moderate edge to ${m.margin >= 0 ? m.home.name : m.away.name} (${fairSp})`
      : `Coin-flip matchup — ${m.home.code} ${fmtPct(m.pH,1)} vs ${m.away.code} ${fmtPct(m.pA,1)}`;
    const dynSum = `Our 12-factor tempo-free Gaussian model projects ${m.home.name} ${m.ptsH.toFixed(1)} – ${m.ptsA.toFixed(1)} ${m.away.name} (total ${m.total.toFixed(1)} pts at ${m.expPace.toFixed(1)} pace). Fair line is ${fairSp} (σ = ${m.sigmaM.toFixed(1)} pts, OT chance ${fmtPct(m.pOT,1)}).${S.odds.isLive ? ` Anchored ${Math.round(S.weights.marketBlend*100)}% to live ${S.odds.provider} line (${m.home.code} ${m.spLine>=0?'+':''}${m.spLine.toFixed(1)}, O/U ${m.ouLine.toFixed(1)}).` : ''}`;

    const injList = (arr, color) => arr && arr.length
      ? arr.map(x => `<div class="l5-row"><span><strong>${esc(x.name)}</strong> <span style="color:var(--text-3);font-size:10px">${esc(x.pos)}${x.type ? ` · ${esc(x.type)}` : ''}</span></span><span class="pill-badge ${String(x.status).toLowerCase().includes('out')?'danger':'amber'}" style="font-size:9px">${esc(x.status)}</span></div>`).join('')
      : `<div style="font-size:11.5px;color:var(--text-3)">No official injuries listed in feed.</div>`;

    const l5List = (arr, color) => arr && arr.length
      ? arr.map(g => `<div class="l5-row"><span class="f-dot ${g.result}" style="flex-shrink:0">${g.result}</span><span style="flex:1;margin-left:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(g.atVs)} <strong>${esc(g.opp)}</strong></span><span class="mono" style="font-weight:700;color:${color}">${esc(g.score)}</span><span class="mono" style="font-size:10px;color:var(--text-3)">${esc(g.date.slice(5,10))}</span></div>`).join('')
      : `<div style="font-size:11.5px;color:var(--text-3)">Recent game log unavailable for this club.</div>`;

    const bxCard = (hyd.liveStats && hyd.liveStats.length)
      ? `<div class="card"><div class="card-header"><div class="card-title">${isLiveOrDone?'Live / Final Boxscore Stats':'Season Team Stats Comparison'}</div></div>
          ${hyd.liveStats.map(s => `<div class="l5-row"><span class="mono" style="font-weight:800;color:var(--home-bright);min-width:50px">${esc(s.home)}</span><span style="color:var(--text-2)">${esc(s.label)}</span><span class="mono" style="font-weight:800;color:var(--away-bright);min-width:50px;text-align:right">${esc(s.away)}</span></div>`).join('')}</div>` : '';

    subHtml = `
      <div class="ai-report-card" style="border-color:rgba(251,146,60,0.38)">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:10px">
          <div>
            <div class="pill-badge bball" style="margin-bottom:6px">🏀 PitchIQ Basketball AI Report</div>
            <div style="font-size:15.5px;font-weight:800;line-height:1.25">${esc(dynHead)}</div>
          </div>
          <div class="ai-grade-circle ${grade}"><span style="font-size:18px">${grade}</span><span style="font-size:8.5px;opacity:0.8">GRADE</span></div>
        </div>
        <p style="font-size:12.5px;color:var(--text-2);margin:0 0 11px;line-height:1.5">${esc(dynSum)}</p>
        <div class="grid-4" style="margin-bottom:10px">
          <div class="kpi-box"><span class="k-lbl">Moneyline Lean</span><span class="k-val" style="font-size:13px;color:${m.pH>=m.pA?'var(--home-bright)':'var(--away-bright)'}">${esc(m.pH>=m.pA?m.home.code:m.away.code)} ML</span><span class="k-sub mono">${fmtPct(Math.max(m.pH,m.pA),1)} · Fair ${fOdd(1/Math.max(m.pH,m.pA))}</span></div>
          <div class="kpi-box"><span class="k-lbl">Spread Cover</span><span class="k-val" style="font-size:13px">${m.pHomeCover>=0.5?`${esc(m.home.code)} ${m.spLine>=0?'+':''}${m.spLine.toFixed(1)}`:`${esc(m.away.code)} ${-m.spLine>=0?'+':''}${(-m.spLine).toFixed(1)}`}</span><span class="k-sub mono">${fmtPct(Math.max(m.pHomeCover,m.pAwayCover),1)} · Fair ${esc(fairSp)}</span></div>
          <div class="kpi-box"><span class="k-lbl">Game Total O/U</span><span class="k-val" style="font-size:13px">${m.pOver>=0.5?'Over':'Under'} ${m.ouLine.toFixed(1)}</span><span class="k-sub mono">${fmtPct(Math.max(m.pOver,m.pUnder),1)} · Proj ${m.total.toFixed(1)}</span></div>
          <div class="kpi-box"><span class="k-lbl">Pace / OT%</span><span class="k-val" style="font-size:13px">${m.expPace.toFixed(1)} / ${fmtPct(m.pOT,1)}</span><span class="k-sub mono">Band: ${esc(m.topBand.label)}</span></div>
        </div>
        <div class="btn-row">
          <button class="btn sm emerald" data-action="bquick-save" data-type="ml">★ Log ML Pick</button>
          <button class="btn sm" data-action="bquick-save" data-type="spread">+ Log Spread</button>
          <button class="btn sm" data-action="bquick-save" data-type="total">+ Log O/U</button>
          <button class="btn sm sky" data-action="bmatch-sub" data-v="share">Share Card</button>
        </div>
      </div>

      <!-- Interactive Basketball AI Chat -->
      <div class="card">
        <div class="card-header"><div><div class="card-title">Ask PitchIQ AI — Basketball Analyst ${app.openAiKey?'<span class="pill-badge violet">OpenAI + Quant</span>':'<span class="pill-badge bball">Live Quant AI</span>'}</div><div class="card-sub">Grounded in your live 12-factor spread, total, injury &amp; B2B state</div></div></div>
        <div class="chat-box" id="bb-chat-box">${app.bChatMessages.map(msg => `<div class="chat-msg ${msg.role}">${mdSafe(msg.text)}</div>`).join('')}</div>
        <div class="scroll-pills" style="margin-bottom:7px">
          <button class="pill-btn" data-action="bai-q" data-q="Why does the AI favor this team?">Why this pick?</button>
          <button class="pill-btn" data-action="bai-q" data-q="Analyze the point spread cover & margin">Spread cover?</button>
          <button class="pill-btn" data-action="bai-q" data-q="Analyze Over/Under total points and pace">Over/Under &amp; pace</button>
          <button class="pill-btn" data-action="bai-q" data-q="Check injuries, rest days and back-to-back fatigue">Injuries &amp; B2B</button>
          <button class="pill-btn" data-action="bai-q" data-q="What are the upset and 3-point variance risks?">Upset risks?</button>
          <button class="pill-btn" data-action="bai-q" data-q="Is there positive EV value vs bookmaker odds?">Value / Odds?</button>
          <button class="pill-btn" data-action="bai-q" data-q="Write a 30-second TikTok preview script">TikTok script</button>
        </div>
        <div class="chat-input-row">
          <input type="text" id="bb-chat-inp" class="input" placeholder="Ask about ${esc(m.home.code)} vs ${esc(m.away.code)}...">
          <button class="btn emerald" data-action="bai-send" ${app.chatSending?'disabled':''}>${app.chatSending?'...':'Ask'}</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="card"><div class="card-header"><div class="card-title">Margin Distribution Bell Curve</div><span class="card-sub mono">σ = ${m.sigmaM.toFixed(1)} pts</span></div>${renderBballMarginSVG(m)}</div>
        <div class="card"><div class="card-header"><div class="card-title">Projected Period Scoring</div><span class="card-sub mono">1H: ${m.firstHalf.ptsH.toFixed(1)}–${m.firstHalf.ptsA.toFixed(1)}</span></div>${renderBballPeriodsSVG(m)}</div>
      </div>

      <div class="grid-2">
        <div class="card"><div class="card-header"><div class="card-title">Key Drivers &amp; Risk Notes</div></div>${m.insights.map(x => `<div class="insight-item"><span class="insight-tag ${x.type}">${esc(x.tag)}</span><div>${x.text}</div></div>`).join('')}</div>
        <div class="card"><div class="card-header"><div class="card-title">6-Axis Basketball Radar</div><span class="card-sub">0–100 index</span></div>${renderRadarSVG(m)}</div>
      </div>

      <div class="grid-2">
        <div class="card"><div class="card-header"><div class="card-title">🏥 ${esc(m.home.name)} Injury Report</div><span class="card-sub mono">${(hyd.home.injuries||[]).length} listed</span></div>${injList(hyd.home.injuries, 'var(--home-bright)')}</div>
        <div class="card"><div class="card-header"><div class="card-title">🏥 ${esc(m.away.name)} Injury Report</div><span class="card-sub mono">${(hyd.away.injuries||[]).length} listed</span></div>${injList(hyd.away.injuries, 'var(--away-bright)')}</div>
      </div>

      <div class="grid-2">
        <div class="card"><div class="card-header"><div class="card-title">${esc(m.home.name)} — Last 5</div><span class="card-sub mono">Rest: ${S.home.fat.restDays}d${S.home.fat.b2b?' · B2B!':''}</span></div>${l5List(hyd.home.lastFive, 'var(--home-bright)')}</div>
        <div class="card"><div class="card-header"><div class="card-title">${esc(m.away.name)} — Last 5</div><span class="card-sub mono">Rest: ${S.away.fat.restDays}d${S.away.fat.b2b?' · B2B!':''}</span></div>${l5List(hyd.away.lastFive, 'var(--away-bright)')}</div>
      </div>

      ${bxCard}

      <div class="card">
        <div class="card-header"><div class="card-title">Monte Carlo Game Simulator (${mc.n.toLocaleString()}×)</div><span class="card-sub mono">80% Total Range: ${Math.round(mc.totalP10)}–${Math.round(mc.totalP90)}</span></div>
        <div class="btn-row">
          <button class="btn sm emerald" data-action="bsim-10k">Run 10,000 Sims</button>
          <button class="btn sm sky" data-action="bsim-single">Simulate 1 Full Game (Q1–Q4)</button>
        </div>
        <div class="grid-4" style="margin-top:9px">
          <div class="kpi-box"><span class="k-lbl">Sim ${esc(m.home.code)} Win</span><span class="k-val" style="color:var(--home-bright)">${fmtPct(mc.pH,1)}</span></div>
          <div class="kpi-box"><span class="k-lbl">Sim ${esc(m.away.code)} Win</span><span class="k-val" style="color:var(--away-bright)">${fmtPct(mc.pA,1)}</span></div>
          <div class="kpi-box"><span class="k-lbl">Sim Spread Cover</span><span class="k-val">${fmtPct(mc.pHomeCover,1)}</span></div>
          <div class="kpi-box"><span class="k-lbl">Sim Over / OT</span><span class="k-val">${fmtPct(mc.pOver,0)} / ${fmtPct(mc.pOT,1)}</span></div>
        </div>
        <div id="bb-single-sim"></div>
      </div>`;
  } else if (app.bMatchSubTab === 'factors') {
    const pBtns = Object.entries(BBALL_WEIGHT_PRESETS).map(([k, p]) => `<button class="pill-btn ${S.weightPreset===k?'active':''}" data-action="bset-wpreset" data-id="${k}">${esc(p.label)}</button>`).join('');
    const cats = [['all','All (12)'],['stats','Core & Pace'],['four','Four Factors'],['squad','Squad & Style'],['cond','B2B & Arena'],['ctx','Lines & Stakes']];
    const vis = app.bFactorFilter === 'all' ? BBALL_FACTOR_META : BBALL_FACTOR_META.filter(f => f.cat === app.bFactorFilter);
    subHtml = `
      <div class="card card-tight">
        <div class="card-header" style="margin-bottom:6px"><div class="card-title">Basketball Weight Profile</div><div style="display:flex;gap:5px"><button class="btn sm" data-action="bexpand-all">Expand All</button><button class="btn sm" data-action="bcollapse-all">Collapse</button></div></div>
        <div class="scroll-pills">${pBtns}</div>
        <div class="scroll-pills" style="margin-bottom:0">${cats.map(([k,l])=>`<button class="pill-btn ${app.bFactorFilter===k?'active':''}" data-action="bset-ffilter" data-id="${k}">${l}</button>`).join('')}</div>
      </div>
      ${vis.map(fm => {
        const imp = m.impacts.find(x => x.id === fm.id) || { ptsNet: 0 };
        const a = Math.abs(imp.ptsNet);
        const cls = a < 0.25 ? 'n' : imp.ptsNet > 0 ? 'h' : 'a';
        const lbl = a < 0.25 ? 'EVEN' : `${imp.ptsNet > 0 ? m.home.code : m.away.code} +${a.toFixed(1)}pt`;
        return `<div class="factor-card ${app.bOpenFactors[fm.id]?'open':''}" data-bfactor="${fm.id}">
          <button class="factor-head" data-action="btoggle-factor" data-id="${fm.id}">
            <div class="factor-head-left"><div class="factor-num" style="color:#fb923c">${fm.num}</div><div><div class="factor-name">${esc(fm.name)}</div><div class="factor-desc">${esc(fm.desc)}</div></div></div>
            <div class="factor-head-right"><span class="delta-badge ${cls}" data-bdelta="${fm.id}">${lbl}</span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"/></svg></div>
          </button>
          <div class="factor-body">${buildBballFactorBody(fm.id)}</div>
        </div>`;
      }).join('')}`;
  } else if (app.bMatchSubTab === 'markets') {
    subHtml = `
      <div class="card"><div class="card-header"><div class="card-title">Margin Bell Curve &amp; Active Spread</div></div>${renderBballMarginSVG(m)}</div>
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">Point Spread Ladder (${esc(m.home.code)})</div><span class="card-sub mono">Fair: ${esc(fairSp)}</span></div>
          ${m.spreadLadder.map(r => mRow(`${r.isActive?'★ ':''}${esc(m.home.code)} ${r.line>=0?'+':''}${r.line.toFixed(1)}`, r.pH, r.isActive?'#fb923c':'#10b981')).join('')}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">Game Total Over / Under Ladder</div><span class="card-sub mono">Proj: ${m.total.toFixed(1)}</span></div>
          ${m.totalLadder.map(r => mRow(`${r.isActive?'★ ':''}Over ${r.line.toFixed(1)}`, r.pOver, r.isActive?'#fb923c':'#38bdf8')).join('')}
        </div>
      </div>
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">Winning Margin Bands</div><span class="card-sub mono">OT: ${fmtPct(m.pOT,1)}</span></div>
          ${m.marginBands.map(b => mRow(esc(b.label), b.p, b.side==='h'?'#10b981':'#38bdf8')).join('')}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">Team Totals &amp; 1st Half</div></div>
          ${m.teamTotals.h.map(t => mRow(`${esc(m.home.code)} Over ${t.line.toFixed(1)}`, t.pOver, '#10b981')).join('')}
          ${m.teamTotals.a.map(t => mRow(`${esc(m.away.code)} Over ${t.line.toFixed(1)}`, t.pOver, '#38bdf8')).join('')}
          ${mRow(`1st Half — ${esc(m.home.code)} Win`, m.firstHalf.pH, '#34d399')}
          ${mRow(`1st Half — ${esc(m.away.code)} Win`, m.firstHalf.pA, '#7dd3fc')}
        </div>
      </div>`;
  } else if (app.bMatchSubTab === 'value') {
    const vig = m.mktML ? `${m.mktML.overround.toFixed(2)}%` : '—';
    subHtml = `
      <div class="card">
        <div class="card-header"><div><div class="card-title">Sportsbook Lines &amp; Vig Remover</div><div class="card-sub">Source: ${esc(S.odds.provider)} ${S.odds.isLive?'(live)':'(editable)'}</div></div><span class="pill-badge amber">ML Vig: ${vig}</span></div>
        <div class="grid-4" style="margin-bottom:8px">
          <div><div class="field-label">${esc(m.home.code)} ML</div><input type="number" step="0.01" class="input mono" data-bodd="h" value="${S.odds.h}"></div>
          <div><div class="field-label">${esc(m.away.code)} ML</div><input type="number" step="0.01" class="input mono" data-bodd="a" value="${S.odds.a}"></div>
          <div><div class="field-label">${esc(m.home.code)} Spread</div><input type="number" step="0.5" class="input mono" data-bodd="homeSpread" value="${S.odds.homeSpread}"></div>
          <div><div class="field-label">O/U Line</div><input type="number" step="0.5" class="input mono" data-bodd="ouLine" value="${S.odds.ouLine}"></div>
        </div>
        <div class="grid-4">
          <div><div class="field-label">H Spread Odds</div><input type="number" step="0.01" class="input mono" data-bodd="homeSpreadOdds" value="${S.odds.homeSpreadOdds}"></div>
          <div><div class="field-label">A Spread Odds</div><input type="number" step="0.01" class="input mono" data-bodd="awaySpreadOdds" value="${S.odds.awaySpreadOdds}"></div>
          <div><div class="field-label">Over Odds</div><input type="number" step="0.01" class="input mono" data-bodd="overOdds" value="${S.odds.overOdds}"></div>
          <div><div class="field-label">Under Odds</div><input type="number" step="0.01" class="input mono" data-bodd="underOdds" value="${S.odds.underOdds}"></div>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">EV% &amp; Fractional Kelly Paper Stake</div><span class="card-sub">Bank: ${fmtMoney(app.bankroll)} (${app.kellyMult}× Kelly, 5% cap)</span></div>
        <div class="tbl-wrap"><table class="data-tbl">
          <thead><tr><th>Market</th><th class="num">AI %</th><th class="num">Fair</th><th class="num">Book</th><th class="num">Edge</th><th class="num">EV %</th><th class="num">Paper Stake</th></tr></thead>
          <tbody>${m.valueRows.map(r => `<tr>
            <td><span style="font-size:10px;color:var(--text-3);display:block">${esc(r.market)}</span><strong>${esc(r.selection)}</strong></td>
            <td class="num">${fmtPct(r.modelP,1)}</td><td class="num">${fOdd(r.fairOdds)}</td><td class="num">${fOdd(r.bookOdds)}</td>
            <td class="num">${r.edgePct>=0?'+':''}${r.edgePct.toFixed(1)}%</td>
            <td class="num"><span class="ev-pill ${r.evPct>=2?'pos':r.evPct<=-2?'neg':'flat'}">${r.evPct>=0?'+':''}${r.evPct.toFixed(1)}%</span></td>
            <td class="num">${r.qKelly>0.05?`${r.qKelly.toFixed(1)}% (${fmtMoney((r.qKelly/100)*app.bankroll)})`:'—'}</td>
          </tr>`).join('')}</tbody>
        </table></div>
      </div>
      <div class="card"><div class="card-header"><div class="card-title">12-Factor Point-Margin Impact Waterfall</div></div>${renderBballWaterfallSVG(m)}</div>`;
  } else if (app.bMatchSubTab === 'share') {
    subHtml = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">Social Post &amp; TikTok 30s Script</div></div>
          <div class="scroll-pills">
            <button class="pill-btn ${app.captionStyle==='whatsapp'?'active':''}" data-action="cap-style" data-id="whatsapp">WhatsApp / FB</button>
            <button class="pill-btn ${app.captionStyle==='tiktok'?'active':''}" data-action="cap-style" data-id="tiktok">TikTok 30s</button>
            <button class="pill-btn ${app.captionStyle==='thread'?'active':''}" data-action="cap-style" data-id="thread">Full Thread</button>
          </div>
          <textarea class="input" id="cap-text" rows="12" style="font-size:12px">${esc(buildBballCaption(m, app.captionStyle))}</textarea>
          <button class="btn emerald full" style="margin-top:8px" data-action="copy-cap">Copy Preview Text</button>
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">HD Basketball Poster (1080×1350 PNG)</div></div>
          <img id="bb-poster-img" class="poster-img" alt="Basketball match preview card">
          <button class="btn sky full" style="margin-top:10px" data-action="dl-bposter">Download PNG Card</button>
        </div>
      </div>`;
  }

  root.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap">
      <button class="btn sm" data-tab="fixtures">← Basketball Fixtures</button>
      <div style="display:flex;gap:6px">
        <button class="btn sm" data-action="open-rename">✎ Rename</button>
        <button class="btn sm" data-action="bswap-match">⇄ Swap Court</button>
      </div>
    </div>
    <div class="hydrate-strip">${badges}</div>
    <div class="hero-card" style="border-color:rgba(251,146,60,0.4)">
      <div class="hero-meta">
        <span class="pill-badge bball">🏀 ${esc(m.league.name)}</span>
        ${liveChip}
        <span class="pill-badge ${confTone}">Clarity ${m.confidenceScore}/100</span>
      </div>
      <div class="hero-duel">
        <div class="team-side">
          ${logoImg(m.home.logo, m.home, 54, 'hero-crest-img')}
          <div class="team-name">${esc(m.home.name)}</div>
          <div class="team-sub">${esc(m.home.tag)} · HOME</div>
          <div class="form-dots">${formDots(m.home.form)}</div>
        </div>
        <div class="hero-center">
          <div class="xg-label">AI Projected Score</div>
          <div class="xg-score" style="font-size:22px"><span class="h" id="bb-ptsh">${m.ptsH.toFixed(1)}</span><span class="sep">:</span><span class="a" id="bb-ptsa">${m.ptsA.toFixed(1)}</span></div>
          <div class="top-score-chip mono" id="bb-tot">Tot ${m.total.toFixed(1)} · OT ${fmtPct(m.pOT,1)}</div>
        </div>
        <div class="team-side">
          ${logoImg(m.away.logo, m.away, 54, 'hero-crest-img')}
          <div class="team-name">${esc(m.away.name)}</div>
          <div class="team-sub">${esc(m.away.tag)} · AWAY</div>
          <div class="form-dots">${formDots(m.away.form)}</div>
        </div>
      </div>
      ${venueLine ? `<div style="text-align:center;font-size:11px;color:var(--text-3);margin-bottom:9px">${venueLine}</div>` : ''}
      ${lsStrip}
      <div class="prob-bar">
        <div class="prob-seg h" id="bb-bar-h" style="width:${(m.pH*100).toFixed(1)}%"></div>
        <div class="prob-seg a" id="bb-bar-a" style="width:${(m.pA*100).toFixed(1)}%"></div>
      </div>
      <div class="grid-2" style="grid-template-columns:1fr 1fr;gap:8px">
        <div class="p-box h ${fav==='h'?'fav':''}"><div class="lbl">${esc(m.home.code)} WIN (INCL. OT)</div><div class="val" id="bb-ph">${fmtPct(m.pH,1)}</div><div class="odds" id="bb-oh">Fair ${fOdd(1/m.pH)} · ${esc(m.home.code)} ${m.spLine>=0?'+':''}${m.spLine.toFixed(1)} (${fmtPct(m.pHomeCover,0)})</div><div class="ci">CI ${Math.round(mc.ciH[0]*100)}–${Math.round(mc.ciH[1]*100)}%</div></div>
        <div class="p-box a ${fav==='a'?'fav':''}"><div class="lbl">${esc(m.away.code)} WIN (INCL. OT)</div><div class="val" id="bb-pa">${fmtPct(m.pA,1)}</div><div class="odds" id="bb-oa">Fair ${fOdd(1/m.pA)} · ${esc(m.away.code)} ${-m.spLine>=0?'+':''}${(-m.spLine).toFixed(1)} (${fmtPct(m.pAwayCover,0)})</div><div class="ci">CI ${Math.round(mc.ciA[0]*100)}–${Math.round(mc.ciA[1]*100)}%</div></div>
      </div>
    </div>

    <div class="subtabs">
      <button class="pill-btn ${app.bMatchSubTab==='report'?'active':''}" data-action="bmatch-sub" data-v="report">🤖 AI Report &amp; Chat</button>
      <button class="pill-btn ${app.bMatchSubTab==='factors'?'active':''}" data-action="bmatch-sub" data-v="factors">⚙ 12 Factors</button>
      <button class="pill-btn ${app.bMatchSubTab==='markets'?'active':''}" data-action="bmatch-sub" data-v="markets">📏 Spreads &amp; Totals</button>
      <button class="pill-btn ${app.bMatchSubTab==='value'?'active':''}" data-action="bmatch-sub" data-v="value">📈 Value EV &amp; Impact</button>
      <button class="pill-btn ${app.bMatchSubTab==='share'?'active':''}" data-action="bmatch-sub" data-v="share">↗ Share Card</button>
    </div>
    ${subHtml}`;

  if (app.bMatchSubTab === 'report') {
    const cb = document.getElementById('bb-chat-box');
    if (cb) cb.scrollTop = cb.scrollHeight;
    const ci = document.getElementById('bb-chat-inp');
    if (ci) ci.addEventListener('keydown', e => { if (e.key === 'Enter') sendBballAiChat(ci.value); });
  } else if (app.bMatchSubTab === 'factors') {
    root.querySelectorAll('input[type="range"][data-bind]').forEach(inp => {
      inp.addEventListener('input', e => {
        const p = e.target.dataset.bind, v = parseFloat(e.target.value);
        setByPath(app.bState, p, v);
        const lb = root.querySelector(`[data-val-for="${p}"]`);
        if (lb) lb.textContent = fmtBSlider(p, v);
        recomputeBball(false);
        updateBballHeroLive();
      });
      inp.addEventListener('change', () => { app.bMC = runBballMonteCarlo(app.bModel, 4000); });
    });
    root.querySelectorAll('select[data-bb-sel]').forEach(sel => {
      sel.addEventListener('change', e => { setByPath(app.bState, e.target.dataset.bbSel, e.target.value); recomputeBball(true); renderBballMatch(); });
    });
    root.querySelectorAll('input[data-bb-odd]').forEach(inp => {
      inp.addEventListener('change', e => { const v = parseFloat(e.target.value); if (isFinite(v)) { app.bState.odds[e.target.dataset.bbOdd] = v; recomputeBball(false); updateBballHeroLive(); } });
    });
  } else if (app.bMatchSubTab === 'value') {
    root.querySelectorAll('input[data-bodd]').forEach(inp => {
      inp.addEventListener('change', e => { const v = parseFloat(e.target.value); if (isFinite(v)) { app.bState.odds[e.target.dataset.bodd] = v; recomputeBball(false); renderBballMatch(); } });
    });
  } else if (app.bMatchSubTab === 'share') {
    try {
      const im = document.getElementById('bb-poster-img');
      if (im) im.src = generateBballPosterDataURL(m, mc);
    } catch (e) {}
  }
}

async function sendBballAiChat(question) {
  const q = (question || '').trim();
  if (!q || app.chatSending || !app.bModel) return;
  app.bChatMessages.push({ role: 'user', text: q });
  app.chatSending = true;
  renderBballMatch();
  const m = app.bModel, S = app.bState, hyd = app.bHydrated;
  const bestEv = [...m.valueRows].sort((a, b) => b.evPct - a.evPct)[0];
  const ctx = {
    sport: 'basketball',
    homeName: m.home.name, awayName: m.away.name, homeCode: m.home.code, awayCode: m.away.code,
    league: m.league.name, pH: m.pH, pA: m.pA, pOT: m.pOT,
    ptsH: Number(m.ptsH.toFixed(1)), ptsA: Number(m.ptsA.toFixed(1)),
    spreadLine: m.spLine, pHomeCover: m.pHomeCover,
    ouLine: m.ouLine, pOver: m.pOver,
    expPace: Number(m.expPace.toFixed(1)), confidence: m.confidenceScore,
    restH: S.home.fat.restDays, restA: S.away.fat.restDays,
    b2bH: S.home.fat.b2b, b2bA: S.away.fat.b2b,
    injCountH: (hyd.home.injuries || []).length, injCountA: (hyd.away.injuries || []).length,
    topImpacts: [...m.impacts].sort((a, b) => Math.abs(b.ptsNet) - Math.abs(a.ptsNet)).slice(0, 4).map(x => ({ name: x.name, ptsNet: x.ptsNet })),
    bestEv: bestEv ? { selection: bestEv.selection, odds: bestEv.bookOdds, fairOdds: Number(bestEv.fairOdds.toFixed(2)), evPct: Number(bestEv.evPct.toFixed(1)) } : null
  };
  try {
    const hdrs = app.openAiKey ? { 'X-OpenAI-Key': app.openAiKey } : {};
    const res = await apiSend('/api/ai-chat', 'POST', { question: q, context: ctx }, hdrs);
    app.bChatMessages.push({ role: 'ai', text: res.reply });
  } catch (err) {
    app.bChatMessages.push({ role: 'ai', text: 'AI error: ' + err.message });
  } finally {
    app.chatSending = false;
    renderBballMatch();
  }
}

function playSingleBballSim() {
  clearInterval(singleSimTimer);
  const slot = document.getElementById('bb-single-sim');
  if (!slot || !app.bModel) return;
  const m = app.bModel;
  const res = simulateSingleBballGame(m);
  slot.innerHTML = `<div class="sim-box">
    <div class="sim-scoreboard"><div style="font-size:12px;font-weight:800;color:var(--home-bright)">${esc(m.home.code)}</div><div><div class="sim-score" id="bsim-sc">0 – 0</div><div class="mono" style="font-size:10px;color:#fb923c" id="bsim-clk">TIP-OFF</div></div><div style="font-size:12px;font-weight:800;color:var(--away-bright)">${esc(m.away.code)}</div></div>
    <div class="sim-timeline"><div class="sim-progress" id="bsim-prog"></div></div>
    <div class="sim-events" id="bsim-evs"></div>
  </div>`;
  let idx = 0;
  singleSimTimer = setInterval(() => {
    const sc = document.getElementById('bsim-sc');
    if (!sc || idx >= res.frames.length) { clearInterval(singleSimTimer); return; }
    const fr = res.frames[idx++];
    sc.textContent = `${fr.totH} – ${fr.totA}`;
    document.getElementById('bsim-prog').style.width = `${(idx / res.frames.length) * 100}%`;
    document.getElementById('bsim-clk').textContent = idx === res.frames.length ? (res.hadOT ? 'FINAL / OT' : 'FINAL') : `END ${fr.label}`;
    const d = document.createElement('div');
    d.className = `sim-ev ${fr.type}`;
    d.innerHTML = `<span class="mono" style="font-weight:800;color:#fb923c;min-width:34px">${esc(fr.label)}</span><span>${esc(fr.text)}</span>`;
    document.getElementById('bsim-evs').prepend(d);
    if (idx >= res.frames.length) clearInterval(singleSimTimer);
  }, 420);
}

// ── BASKETBALL TAB 4: LEAGUES & LIVE STANDINGS ───────────────────────────────
function renderBballLeagues() {
  const root = document.getElementById('tab-leagues');
  if (app.bActiveLeagueSlug) {
    const info = app.bLeaguesCatalog.find(x => x.slug === app.bActiveLeagueSlug) || { name: app.bActiveLeagueSlug, region: '', slug: app.bActiveLeagueSlug };
    let body = '';
    if (app.bLgLoading) {
      body = `<div class="skel"></div><div class="skel"></div><div class="skel"></div>`;
    } else if (app.bActiveLeagueView === 'fixtures') {
      const fxs = (app.bActiveLeagueFx && app.bActiveLeagueFx.fixtures) || [];
      body = `<div class="league-group"><div class="league-group-head"><div class="lg-name">Games (−2d to +14d) · ${fxs.length} found</div></div>
        ${fxs.length ? fxs.map(e => renderBballCardHTML(e, { showDate: true })).join('') : `<div style="padding:24px;text-align:center;color:var(--text-3)">No scheduled games in this window (off-season or break).</div>`}</div>`;
    } else {
      const groups = (app.bActiveLeagueSt && app.bActiveLeagueSt.groups) || [];
      body = groups.length ? groups.map(g => `
        <div class="card">
          <div class="card-header"><div class="card-title">${esc(g.name)}</div><span class="card-sub">Live Standings + AI Elo</span></div>
          <div class="tbl-wrap"><table class="data-tbl">
            <thead><tr><th>#</th><th>Team</th><th class="num">W-L</th><th class="num">PCT</th><th class="num">PPG</th><th class="num">OPPG</th><th class="num">DIFF</th><th class="num">STRK</th><th class="num">Elo</th></tr></thead>
            <tbody>${g.rows.map(r => `<tr>
              <td class="mono" style="font-weight:800;${r.noteColor?`border-left:3px solid ${esc(r.noteColor)};padding-left:6px`:''}">${r.rank}</td>
              <td><div style="display:flex;align-items:center;gap:6px">${logoImg(r.logo,{code:r.abbr,c1:'#fb923c',c2:'#1e293b'},18)}<strong>${esc(r.name)}</strong></div></td>
              <td class="num">${r.w}-${r.l}</td>
              <td class="num">${Number(r.wpct).toFixed(3).replace(/^0/,'')}</td>
              <td class="num">${Number(r.ppg).toFixed(1)}</td>
              <td class="num">${Number(r.oppg).toFixed(1)}</td>
              <td class="num" style="color:${r.diff>0?'var(--home-bright)':r.diff<0?'#fb7185':'var(--text-3)'}">${r.diff>0?'+':''}${Number(r.diff).toFixed(1)}</td>
              <td class="num" style="font-size:11px">${esc(r.streak)}</td>
              <td class="num" style="color:var(--away-bright)">${r.eloEst}</td>
            </tr>`).join('')}</tbody>
          </table></div>
        </div>`).join('') : `<div class="card" style="text-align:center;padding:24px;color:var(--text-3)">Standings table unavailable for this tournament.</div>`;
    }
    root.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
        <button class="btn sm" data-action="bclose-league">← All Basketball Leagues</button>
        <span class="pill-badge bball">${esc(info.region || 'Global')}</span>
      </div>
      <div class="card card-tight" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:10px">
          ${info.logo ? `<img class="lg-logo" style="width:32px;height:32px" src="${esc(info.logo)}" alt="" onerror="this.style.display='none'">` : `<span style="font-size:22px">🏀</span>`}
          <div><div style="font-size:16px;font-weight:800">${esc(info.name)}</div><div style="font-size:11px;color:var(--text-3)" class="mono">${info.avgPts} avg PPG · ${info.periods}×${info.periodMin}m</div></div>
        </div>
        <div style="display:flex;gap:6px">
          <button class="pill-btn ${app.bActiveLeagueView==='fixtures'?'active':''}" data-action="blg-view" data-v="fixtures">Games &amp; AI</button>
          <button class="pill-btn ${app.bActiveLeagueView==='standings'?'active':''}" data-action="blg-view" data-v="standings">Live Table</button>
        </div>
      </div>
      ${body}`;
    return;
  }

  root.innerHTML = `
    <div class="card card-tight">
      <div class="card-header" style="margin-bottom:6px">
        <div class="card-title">🏀 Built-In Basketball Competitions</div>
        <span class="pill-badge bball">${app.bLeaguesCatalog.length} Free Feeds</span>
      </div>
      <div style="font-size:11.5px;color:var(--text-3)">Includes NBA, official EuroLeague &amp; EuroCup (2026-27), full NCAA Men's &amp; Women's D1, G League, NBL Australia, WNBA, FIBA &amp; Olympics. Add a free <strong>API-Sports</strong> key in Settings for <strong>400+ extra minor/national leagues</strong> (BAL Africa, ACB, CBA, BSL, LBA, BBL, B.League…).</div>
    </div>
    <div class="league-dir-grid">
      ${app.bLeaguesCatalog.map(l => `
        <button class="ldir-item" data-action="open-bball-league" data-slug="${esc(l.slug)}">
          <div style="display:flex;align-items:center;gap:9px;min-width:0">
            ${l.logo && l.logo.startsWith('https://') ? `<img class="lg-logo" style="width:26px;height:26px" src="${esc(l.logo)}" alt="" onerror="this.style.display='none'">` : `<span style="width:26px;height:26px;border-radius:6px;background:rgba(251,146,60,0.16);display:grid;place-items:center;font-size:12px">🏀</span>`}
            <div style="min-width:0">
              <div style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(l.name)}</div>
              <div style="font-size:10px;color:var(--text-3)">${esc(l.region)} · ${l.periods}×${l.periodMin}m · avg ${l.avgPts} pts</div>
            </div>
          </div>
          <span style="color:var(--text-3);font-size:12px">→</span>
        </button>`).join('')}
    </div>`;
}
