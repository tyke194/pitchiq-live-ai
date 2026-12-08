// PitchIQ Live AI — Full-Stack Online App Controller

const PREFS_KEY = 'pitchiq_live_prefs_v2';
const safeLS = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
};

function fmtDateYMD(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function fmtDateISO(ymd) {
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

function addDays(base, n) {
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + n);
  return d;
}

function fmtLocalTime(iso) {
  if (!iso) return 'TBD';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return iso.slice(11, 16);
  }
}

function fmtLocalShortDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  } catch (e) {
    return iso.slice(0, 10);
  }
}

function fmtPct(p, dec = 1) { return (clamp(p || 0, 0, 1) * 100).toFixed(dec) + '%'; }

function mdSafe(text) {
  const s = esc(text || '');
  return s
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/(^|\s)_([^_\n]+)_/g, '$1<em>$2</em>');
}

function logoImg(url, teamObj, size = 20, cls = 'tm-logo') {
  if (url && String(url).startsWith('https://')) {
    const fb = encodeURIComponent(renderCrestSVG(teamObj, size));
    return `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" width="${size}" height="${size}" onerror="this.onerror=null;this.src='data:image/svg+xml;utf8,${fb}'">`;
  }
  return renderCrestSVG(teamObj, size);
}

// ── Global App State ─────────────────────────────────────────────────────────
const NOW = new Date();
const TODAY_YMD = fmtDateYMD(NOW);
const TOMORROW_YMD = fmtDateYMD(addDays(NOW, 1));

const prefs = (() => {
  try { return JSON.parse(safeLS.get(PREFS_KEY) || '{}'); } catch (e) { return {}; }
})();

const app = {
  sport: 'football', // 'football' | 'basketball'
  tab: 'fixtures',
  oddsFormat: prefs.oddsFormat || 'decimal',
  currency: prefs.currency || 'UNIT',
  bankroll: prefs.bankroll || 100,
  kellyMult: prefs.kellyMult || 0.25,
  openAiKey: prefs.openAiKey || '',
  apiFootballKey: prefs.apiFootballKey || '',
  oddsApiKey: prefs.oddsApiKey || '',
  disclaimerDismissed: false,

  // Pro SportyBet Markets, Bet Builder & Live Player Stats caches
  fbMktCat: 'result',
  bbMktCat: 'result',
  bbQSel: 0,
  romMin: 0,
  sgbLegs: [],
  sgbQuote: '',
  fbPlayers: {},
  fbPlayersLoading: {},
  bbPlayers: {},
  bbPlayersLoading: {},
  _fbPathCache: null,
  _bbProCache: null,

  // Out-of-Sample Walk-Forward Backtester & Multi-Book Odds Comparator
  journalSubTab: 'journal', // journal | backtest | oddsapi
  btSport: 'basketball',
  btLeague: 'nba',
  btData: null,
  btLoading: false,
  btError: '',
  oddsApiSport: 'nba',
  oddsApiData: null,
  oddsApiLoading: false,

  // Football Fixtures tab
  fxDate: TODAY_YMD,
  fxData: null,
  fxLoading: false,
  fxError: '',
  fxSearch: '',
  fxStatus: 'all', // all | in | pre | post | odds
  fxRegion: 'All',
  collapsedLeagues: {},
  afExtra: null,

  // Basketball Fixtures tab
  bFxDate: TODAY_YMD,
  bFxData: null,
  bFxLoading: false,
  bFxError: '',
  bFxSearch: '',
  bFxStatus: 'all',
  bFxLeague: 'all',
  abExtra: null,

  // AI Picks tab
  picksDate: TOMORROW_YMD,
  picksData: null,
  picksLoading: false,
  picksCat: 'high', // high | value | over | under | upset
  bPicksDate: TODAY_YMD,
  bPicksData: null,
  bPicksLoading: false,
  bPicksCat: 'high',
  accaSlip: [],

  // Leagues directory tab
  leaguesCatalog: [],
  lgSearch: '',
  lgRegion: 'All',
  activeLeagueSlug: null,
  activeLeagueView: 'fixtures', // fixtures | standings
  activeLeagueFx: null,
  activeLeagueSt: null,
  lgDetailLoading: false,

  bLeaguesCatalog: [],
  bActiveLeagueSlug: null,
  bActiveLeagueView: 'fixtures',
  bActiveLeagueFx: null,
  bActiveLeagueSt: null,
  bLgLoading: false,

  // Match AI Lab tab (Football)
  matchLoading: false,
  hydrated: null,
  matchSubTab: 'report', // report | factors | markets | value | share
  mState: null,
  mModel: null,
  mMC: null,
  openFactors: { core: true, injury: true },
  factorFilter: 'all',
  selectedScore: { h: 1, a: 1, bookOdds: 6.5 },
  captionStyle: 'whatsapp',
  chatMessages: [],
  chatSending: false,

  // Match AI Lab tab (Basketball)
  bMatchLoading: false,
  bHydrated: null,
  bMatchSubTab: 'report',
  bState: null,
  bModel: null,
  bMC: null,
  bOpenFactors: { core: true, injury: true },
  bFactorFilter: 'all',
  bChatMessages: [],

  // Journal tab (shared Football + Basketball SQLite)
  journal: [],
  journalFilter: 'all',
  journalLoading: false,
  varSimCfg: { stakePct: 2.0, avgOdds: 2.10, edgePct: -5.0, numBets: 200 },
  varSimRes: null
};

let singleSimTimer = null;

function savePrefs() {
  safeLS.set(PREFS_KEY, JSON.stringify({
    oddsFormat: app.oddsFormat,
    currency: app.currency,
    bankroll: app.bankroll,
    kellyMult: app.kellyMult,
    openAiKey: app.openAiKey,
    apiFootballKey: app.apiFootballKey,
    oddsApiKey: app.oddsApiKey
  }));
}

function fOdd(d) { return formatOdds(d, app.oddsFormat); }
function fmtMoney(v) {
  const cur = CURRENCIES[app.currency] || CURRENCIES.UNIT;
  const s = v < 0 ? '-' : '';
  const a = Math.abs(v);
  return `${s}${cur.symbol}${a >= 100 ? a.toFixed(0) : a.toFixed(2)}${cur.suffix}`;
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2300);
}

async function apiGet(url, extraHeaders = {}) {
  const r = await fetch(url, { headers: Object.assign({ Accept: 'application/json' }, extraHeaders) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

async function apiSend(url, method, body, extraHeaders = {}) {
  const r = await fetch(url, {
    method,
    headers: Object.assign({ 'Content-Type': 'application/json', Accept: 'application/json' }, extraHeaders),
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

// ── Build Interactive 12-Factor Client State from Hydrated Live Match ────────
function buildMatchStateFromHydrated(hyd) {
  const lp = (hyd.league && hyd.league.profile) || { avgGoals: 1.38, homeAdv: 0.155, rho: -0.09, avgCorners: 9.6, avgCards: 4.3 };
  const mkSide = (tm) => {
    const r = tm.rates || { gf: lp.avgGoals, ga: lp.avgGoals, xg: lp.avgGoals, xga: lp.avgGoals, elo: 1600, stakes: 'top4' };
    const form = (tm.form && tm.form.length === 5) ? [...tm.form] : ['D', 'D', 'D', 'D', 'D'];
    const rst = tm.rest || { restDays: 6, games14d: 2 };
    return {
      id: tm.id || '',
      name: tm.name || 'Team',
      code: (tm.abbr || 'TM').slice(0, 4).toUpperCase(),
      logo: tm.logo || '',
      tag: tm.tag || 'Live Club',
      c1: tm.c1 || '#10b981',
      c2: tm.c2 || '#064e3b',
      elo: r.elo,
      gf: r.gf,
      ga: r.ga,
      xg: r.xg,
      xga: r.xga,
      sot: Number(clamp(3.2 + r.gf * 1.15, 2.0, 8.2).toFixed(1)),
      bigChances: Number(clamp(1.1 + r.gf * 0.9, 0.8, 4.6).toFixed(1)),
      form,
      venueSplit: 0.0,
      gkPsxg: 0.02,
      spAttack: 60,
      spDefense: 60,
      penThreat: 56,
      style: 'balanced',
      wingPlay: 62,
      lineHeight: 58,
      managerRating: 70,
      newManager: false,
      crowd: 74,
      altitude: 100,
      foulRate: 52,
      stakes: r.stakes || 'top4',
      inj: { striker: false, playmaker: false, cb: false, gk: false, returning: false, totalOut: 1 },
      fat: { restDays: rst.restDays, games14d: rst.games14d, extraTime: false, rotationRisk: false }
    };
  };

  const wx = hyd.weather || {};
  const lo = hyd.odds || {};
  const p0 = hyd.prediction || { pH: 0.42, pD: 0.28, pA: 0.30, o25: 0.50, btts: 0.50 };
  const hasBook = !!(lo.h && lo.d && lo.a);
  const wPreset = hasBook ? 'balanced' : 'tactical';
  const weights = Object.assign({}, WEIGHT_PRESETS[wPreset], { marketBlend: hasBook ? 0.55 : 0.0 });

  const o25Book = (lo.ouLine === 2.5 && lo.overOdds) ? lo.overOdds : Number(clamp(1 / (p0.o25 * 1.05), 1.15, 8.0).toFixed(2));
  const u25Book = (lo.ouLine === 2.5 && lo.underOdds) ? lo.underOdds : Number(clamp(1 / ((1 - p0.o25) * 1.05), 1.15, 8.0).toFixed(2));

  return {
    eventId: hyd.id || '',
    leagueSlug: (hyd.league && hyd.league.slug) || 'all',
    leagueProfile: Object.assign({ id: (hyd.league && hyd.league.slug) || 'all', name: (hyd.league && hyd.league.name) || 'Football', short: ((hyd.league && hyd.league.name) || 'FTB').slice(0, 6).toUpperCase() }, lp),
    weightPreset: wPreset,
    weights,
    kellyMult: app.kellyMult,
    home: mkSide(hyd.home),
    away: mkSide(hyd.away),
    ctx: {
      lineupsConfirmed: !!(hyd.ctx && hyd.ctx.lineupsConfirmed),
      neutralVenue: !!(hyd.ctx && hyd.ctx.neutralVenue),
      crowd: 75,
      pitch: 'grass',
      altitude: wx.elevation || 100,
      travelKm: 280,
      weather: wx.key || 'clear',
      tempC: typeof wx.tempC === 'number' ? wx.tempC : 16,
      windKmh: typeof wx.windKmh === 'number' ? wx.windKmh : 10,
      h2h: (hyd.h2hChips && hyd.h2hChips.length === 5) ? [...hyd.h2hChips] : ['D', 'D', 'D', 'D', 'D'],
      h2hAvgGoals: hyd.h2hAvgGoals || Number((lp.avgGoals * 2).toFixed(1)),
      psychEdge: 0.0,
      compType: (hyd.ctx && hyd.ctx.compType) || 'league',
      derby: false,
      aggDiff: 0,
      refYellows: lp.avgCards || 4.3,
      refRedRate: 0.16,
      refPenRate: 0.28,
      steamMove: 0.0
    },
    odds: {
      provider: lo.provider || (hasBook ? 'Live Book' : 'Estimated Fair+Vig'),
      isLive: hasBook,
      h: lo.h || Number(clamp(1 / (p0.pH * 1.055), 1.08, 25).toFixed(2)),
      d: lo.d || Number(clamp(1 / (p0.pD * 1.055), 1.80, 15).toFixed(2)),
      a: lo.a || Number(clamp(1 / (p0.pA * 1.055), 1.08, 25).toFixed(2)),
      o25: o25Book,
      u25: u25Book,
      bttsY: Number(clamp(1 / (p0.btts * 1.05), 1.20, 7.0).toFixed(2)),
      bttsN: Number(clamp(1 / ((1 - p0.btts) * 1.05), 1.20, 7.0).toFixed(2))
    }
  };
}

function buildCustomMatchState(hName = 'Custom Home FC', hCode = 'HOM', aName = 'Custom Away FC', aCode = 'AWY', lgName = 'Custom Competition') {
  const fakeHyd = {
    id: '',
    date: new Date().toISOString(),
    league: { slug: 'custom', name: lgName, region: 'Global', profile: { avgGoals: 1.38, homeAdv: 0.155, rho: -0.09, avgCorners: 9.6, avgCards: 4.3 } },
    status: { state: 'pre', detail: 'Custom Match' },
    venue: { name: 'Custom Stadium', city: '', country: '', referee: '' },
    weather: { loaded: false, key: 'clear', label: 'Clear (Editable)', tempC: 18, windKmh: 10, elevation: 100 },
    home: { id: 'ch', name: hName, abbr: hCode, c1: '#10b981', c2: '#065f46', form: ['W', 'D', 'W', 'L', 'W'], rest: { restDays: 6, games14d: 2 }, rates: { gf: 1.55, ga: 1.15, xg: 1.50, xga: 1.18, elo: 1680, stakes: 'top4' }, tag: 'Custom Editable', lastFive: [] },
    away: { id: 'ca', name: aName, abbr: aCode, c1: '#38bdf8', c2: '#075985', form: ['D', 'W', 'L', 'D', 'L'], rest: { restDays: 5, games14d: 3 }, rates: { gf: 1.25, ga: 1.38, xg: 1.28, xga: 1.35, elo: 1610, stakes: 'mid' }, tag: 'Custom Editable', lastFive: [] },
    h2h: [], h2hChips: ['H', 'D', 'A', 'D', 'H'], h2hAvgGoals: 2.5,
    lineups: { confirmed: false, home: [], away: [] },
    liveStats: [], odds: null, ctx: { lineupsConfirmed: false, neutralVenue: false, compType: 'league' },
    dataBadges: [
      { label: 'Manual Custom Match', ok: true },
      { label: 'Edit in 12 Factors', ok: true }
    ],
    prediction: { pH: 0.48, pD: 0.27, pA: 0.25, xgH: 1.52, xgA: 1.04, o25: 0.49, btts: 0.51, grade: 'C', confidence: 56, aiPick: `${hCode} or Draw (1X)`, aiPickP: 0.75 },
    aiReport: {
      headline: `Custom Match AI Ready: ${hName} vs ${aName}`,
      summary: `Adjust any of the 12 football factors (goals, xG, injuries, weather, referee, live odds) to generate instant Dixon-Coles probabilities and ask the AI analyst anything.`,
      grade: 'C', confidence: 56, primaryPick: `${hCode} or Draw (1X)`, primaryProb: 75.0,
      strengths: ['Full 12-factor Dixon-Coles bivariate Poisson + Elo math active.'],
      risks: ['Enter real team goals, form & injuries inside the 12 Factors sub-tab for accurate estimates.'],
      picks: []
    }
  };
  app.hydrated = fakeHyd;
  app.mState = buildMatchStateFromHydrated(fakeHyd);
  recomputeMatch(true);
  app.chatMessages = [{
    role: 'ai',
    text: `🤖 Loaded custom match **${hName} vs ${aName}**. Tune their real stats in the **12 Factors** tab (or ask me anything below!).`
  }];
}

function recomputeMatch(runMc = true) {
  if (!app.mState) return;
  app.mState.kellyMult = app.kellyMult;
  app.mModel = computeMatchModel(app.mState);
  if (runMc || !app.mMC) app.mMC = runMonteCarlo(app.mModel, 4000);
}

// ── Navigation & Sport Switcher ──────────────────────────────────────────────
function syncSportSwitchUI() {
  document.querySelectorAll('[data-action="set-sport"]').forEach(btn => {
    const s = btn.dataset.sport;
    btn.classList.toggle('active-fb', s === 'football' && app.sport === 'football');
    btn.classList.toggle('active-bb', s === 'basketball' && app.sport === 'basketball');
  });
  const sl = document.getElementById('side-leagues-lbl');
  if (sl) sl.textContent = app.sport === 'basketball' ? `${app.bLeaguesCatalog.length || 13} Hoops Comps` : '245+ Leagues';
}

function setSport(sport) {
  if (sport !== 'football' && sport !== 'basketball') return;
  if (app.sport === sport) return;
  clearInterval(singleSimTimer);
  app.sport = sport;
  syncSportSwitchUI();
  const st = document.getElementById('top-status');
  if (st) {
    if (sport === 'basketball' && app.bFxData) st.textContent = `${app.bFxData.totalFixtures} games · ${app.bFxData.leagues.length} comps`;
    else if (sport === 'football' && app.fxData) st.textContent = `${app.fxData.totalFixtures} matches · ${app.fxData.leagues.length} comps live`;
  }
  switchTab(app.tab);
}

function updateCombinedLiveBadges() {
  const fbLive = (app.fxData && app.fxDate === TODAY_YMD) ? (app.fxData.liveCount || 0) : 0;
  const bbLive = (app.bFxData && app.bFxDate === TODAY_YMD) ? (app.bFxData.liveCount || 0) : 0;
  updateLiveCountBadges(app.sport === 'basketball' ? bbLive : fbLive);
  const sw = document.getElementById('bb-sw-sub');
  if (sw && bbLive > 0) sw.textContent = `${bbLive} LIVE`;
}

function switchTab(tab) {
  clearInterval(singleSimTimer);
  app.tab = tab;
  document.querySelectorAll('.tab-panel').forEach(el => el.classList.toggle('active', el.id === `tab-${tab}`));
  document.querySelectorAll('[data-tab]').forEach(el => el.classList.toggle('active', el.dataset.tab === tab));
  updateCombinedLiveBadges();

  if (app.sport === 'basketball') {
    if (tab === 'fixtures') {
      if (!app.bFxData && !app.bFxLoading) loadBballFixtures(app.bFxDate);
      else renderFixtures();
    } else if (tab === 'picks') {
      if (!app.bPicksData && !app.bPicksLoading) loadBballPicks(app.bPicksDate);
      else renderPicks();
    } else if (tab === 'match') {
      if (!app.bState && !app.bMatchLoading) {
        const first = (app.bFxData && app.bFxData.fixtures && app.bFxData.fixtures[0]);
        if (first) openLiveBballMatch(first.id, first.league.slug);
        else { buildCustomBballState(); renderMatch(); }
      } else renderMatch();
    } else if (tab === 'leagues') {
      if (!app.bLeaguesCatalog.length) loadBballLeaguesCatalog();
      else renderLeagues();
    } else if (tab === 'journal') {
      loadJournal();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  if (tab === 'fixtures') {
    if (!app.fxData && !app.fxLoading) loadFixtures(app.fxDate);
    else renderFixtures();
  } else if (tab === 'picks') {
    if (!app.picksData && !app.picksLoading) loadDailyPicks(app.picksDate);
    else renderPicks();
  } else if (tab === 'match') {
    if (!app.mState && !app.matchLoading) {
      // Auto-load top upcoming fixture if available, else custom
      const first = (app.fxData && app.fxData.fixtures && app.fxData.fixtures[0]);
      if (first) openLiveMatch(first.id, first.league.slug);
      else { buildCustomMatchState(); renderMatch(); }
    } else renderMatch();
  } else if (tab === 'leagues') {
    if (!app.leaguesCatalog.length) loadLeaguesCatalog();
    else renderLeagues();
  } else if (tab === 'journal') {
    loadJournal();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateLiveCountBadges(cnt) {
  for (const id of ['mob-live-badge', 'side-live-badge']) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (cnt > 0) { el.style.display = 'inline-flex'; el.textContent = String(cnt); }
    else el.style.display = 'none';
  }
}

// ── Async Loaders ────────────────────────────────────────────────────────────
async function loadFixtures(ymd, force = false) {
  app.fxDate = ymd;
  app.fxLoading = true;
  app.fxError = '';
  app.afExtra = null;
  renderFixtures();
  try {
    const q = force ? `&_t=${Date.now()}` : '';
    const data = await apiGet(`/api/fixtures?date=${ymd}&league=all${q}`);
    app.fxData = data;
    if (ymd === TODAY_YMD) updateLiveCountBadges(data.liveCount || 0);
    const st = document.getElementById('top-status');
    if (st) st.textContent = `${data.totalFixtures} matches · ${data.leagues.length} comps live`;
  } catch (err) {
    app.fxError = err.message || 'Failed to load live fixtures';
  } finally {
    app.fxLoading = false;
    renderFixtures();
  }
}

async function loadDailyPicks(ymd) {
  app.picksDate = ymd;
  app.picksLoading = true;
  renderPicks();
  try {
    app.picksData = await apiGet(`/api/daily-picks?date=${ymd}`);
  } catch (err) {
    showToast('Error scanning AI picks: ' + err.message);
  } finally {
    app.picksLoading = false;
    renderPicks();
  }
}

async function loadLeaguesCatalog() {
  try {
    const d = await apiGet('/api/leagues');
    app.leaguesCatalog = d.leagues || [];
  } catch (err) {
    showToast('Could not load leagues catalog');
  }
  if (app.tab === 'leagues') renderLeagues();
}

async function openLeagueDetail(slug) {
  app.activeLeagueSlug = slug;
  app.lgDetailLoading = true;
  app.activeLeagueFx = null;
  app.activeLeagueSt = null;
  renderLeagues();
  try {
    const start = fmtDateYMD(addDays(NOW, -4));
    const end = fmtDateYMD(addDays(NOW, 21));
    const [fx, st] = await Promise.all([
      apiGet(`/api/fixtures?league=${encodeURIComponent(slug)}&date=${start}-${end}`),
      apiGet(`/api/standings/${encodeURIComponent(slug)}`)
    ]);
    app.activeLeagueFx = fx;
    app.activeLeagueSt = st;
  } catch (err) {
    showToast('Failed to load league details');
  } finally {
    app.lgDetailLoading = false;
    renderLeagues();
  }
}

async function openLiveMatch(eventId, leagueSlug = 'all') {
  app.tab = 'match';
  document.querySelectorAll('.tab-panel').forEach(el => el.classList.toggle('active', el.id === 'tab-match'));
  document.querySelectorAll('[data-tab]').forEach(el => el.classList.toggle('active', el.dataset.tab === 'match'));
  window.scrollTo({ top: 0, behavior: 'smooth' });

  app.matchLoading = true;
  app.matchSubTab = 'report';
  renderMatch();
  try {
    const hyd = await apiGet(`/api/match/${encodeURIComponent(eventId)}?league=${encodeURIComponent(leagueSlug || 'all')}`);
    app.hydrated = hyd;
    app.mState = buildMatchStateFromHydrated(hyd);
    app.sgbLegs = []; app.sgbQuote = '';
    recomputeMatch(true);
    ensureFootballPlayersLoaded();
    const m = app.mModel;
    const okFeeds = (hyd.dataBadges || []).filter(b => b.ok).map(b => b.label).join(', ');
    app.chatMessages = [{
      role: 'ai',
      text: `🤖 **AI Scouting Ready — ${m.home.name} vs ${m.away.name}** (${hyd.league.name})\nAuto-hydrated: _${okFeeds || 'Baseline ratings'}_.\n\n**1X2:** ${m.home.code} \`${fmtPct(m.probs.pH,1)}\` · Draw \`${fmtPct(m.probs.pD,1)}\` · ${m.away.code} \`${fmtPct(m.probs.pA,1)}\` (xG \`${m.lamH.toFixed(2)}–${m.lamA.toFixed(2)}\`).\nAsk me anything about goals, upset risk, fatigue, weather, value odds, or request a TikTok preview script!`
    }];
  } catch (err) {
    showToast('Could not load match details: ' + err.message);
  } finally {
    app.matchLoading = false;
    renderMatch();
  }
}

async function loadJournal() {
  app.journalLoading = true;
  renderJournal();
  try {
    const d = await apiGet('/api/journal');
    app.journal = d.entries || [];
  } catch (err) {
    showToast('Could not load journal');
  } finally {
    app.journalLoading = false;
    renderJournal();
  }
}

// ── Shared Fixture Card Renderer ─────────────────────────────────────────────
function renderFixtureCardHTML(e, opts = {}) {
  const p = e.prediction;
  const st = e.status;
  const isLive = st.state === 'in';
  const isDone = st.state === 'post';
  const statusHtml = isLive
    ? `<span class="fx-status live"><span class="live-dot red"></span>${esc(st.detail)}</span>`
    : isDone
      ? `<span class="fx-status done">${esc(st.detail)}</span>`
      : `<span class="fx-status pre">${esc(opts.showDate ? fmtLocalShortDate(e.date) + ' · ' : '')}${esc(fmtLocalTime(e.date))}</span>`;

  const scoreH = (isLive || isDone) && e.home.score !== null ? e.home.score : '';
  const scoreA = (isLive || isDone) && e.away.score !== null ? e.away.score : '';
  const evTxt = p.bestEv && p.bestEv.evPct >= 1.5
    ? `<span class="ev-pill pos" style="font-size:9.5px">${esc(p.bestEv.code)} +${p.bestEv.evPct.toFixed(1)}% EV</span>`
    : (e.odds && e.odds.h ? `<span style="color:var(--text-3)">Odds ${fOdd(e.odds.h)}/${fOdd(e.odds.d)}/${fOdd(e.odds.a)}</span>` : '');

  const inAcca = app.accaSlip.some(x => x.id === e.id);
  const accaBtn = opts.showAcca
    ? `<button class="btn sm ${inAcca ? 'emerald' : ''}" style="min-height:24px;padding:2px 8px;font-size:10px" data-action="toggle-acca" data-id="${esc(e.id)}" data-name="${esc(e.home.abbr + ' vs ' + e.away.abbr)}" data-pick="${esc(p.aiPick)}" data-prob="${p.aiPickP}" data-odd="${(1 / Math.max(p.aiPickP, 0.05)).toFixed(2)}">${inAcca ? '✓ In Acca' : '+ Acca'}</button>`
    : '';

  const leagueTag = opts.showLeague
    ? `<span style="font-size:10px;color:var(--text-3);font-weight:700;max-width:54%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(e.league.name)}</span>`
    : '';

  return `
    <div class="fx-card" role="button" tabindex="0" data-action="open-match" data-id="${esc(e.id)}" data-slug="${esc(e.league.slug)}">
      <div class="fx-top">
        <div style="display:flex;align-items:center;gap:7px;min-width:0;flex:1">${statusHtml}${leagueTag}</div>
        <div style="display:flex;align-items:center;gap:5px">${evTxt}${accaBtn}</div>
      </div>
      <div class="fx-main">
        <div class="fx-teams">
          <div class="fx-trow">
            <div class="fx-tinfo">
              ${logoImg(e.home.logo, { code: e.home.abbr, c1: e.home.c1, c2: e.home.c2 }, 20)}
              <span class="tm-name">${esc(e.home.name)}</span>
              ${e.home.record ? `<span class="tm-rec">(${esc(e.home.record)})</span>` : ''}
            </div>
            <span class="tm-score" style="${e.home.winner ? 'color:var(--home-bright)' : ''}">${scoreH}</span>
          </div>
          <div class="fx-trow">
            <div class="fx-tinfo">
              ${logoImg(e.away.logo, { code: e.away.abbr, c1: e.away.c1, c2: e.away.c2 }, 20)}
              <span class="tm-name">${esc(e.away.name)}</span>
              ${e.away.record ? `<span class="tm-rec">(${esc(e.away.record)})</span>` : ''}
            </div>
            <span class="tm-score" style="${e.away.winner ? 'color:var(--away-bright)' : ''}">${scoreA}</span>
          </div>
        </div>
        <div class="fx-ai-pill">
          <span class="grade-chip ${p.aiPickType}">AI: ${esc(p.aiPick)}</span>
          <span class="mono" style="font-size:10px;color:var(--text-3)">${fmtPct(p.aiPickP, 0)} · Gr ${p.grade}</span>
        </div>
      </div>
      <div class="fx-bar-row">
        <div class="mini-pbar">
          <div class="h" style="width:${(p.pH*100).toFixed(1)}%"></div>
          <div class="d" style="width:${(p.pD*100).toFixed(1)}%"></div>
          <div class="a" style="width:${(p.pA*100).toFixed(1)}%"></div>
        </div>
        <div class="fx-foot">
          <span><b style="color:var(--home-bright)">${Math.round(p.pH*100)}%</b> / <b style="color:#fbbf24">${Math.round(p.pD*100)}%</b> / <b style="color:var(--away-bright)">${Math.round(p.pA*100)}%</b></span>
          <span>xG ${p.xgH.toFixed(1)}–${p.xgA.toFixed(1)} · O2.5 ${Math.round(p.o25*100)}% · ${esc(p.topScore)}</span>
        </div>
      </div>
    </div>`;
}

// ── TAB 1: GLOBAL LIVE FIXTURES ──────────────────────────────────────────────
function buildDatePills(selectedYmd, actionName) {
  const offsets = [-1, 0, 1, 2, 3, 4, 5, 6];
  return offsets.map(off => {
    const d = addDays(NOW, off);
    const ymd = fmtDateYMD(d);
    const lbl = off === -1 ? 'Yesterday' : off === 0 ? 'Today' : off === 1 ? 'Tomorrow' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
    return `<button class="pill-btn ${selectedYmd === ymd ? 'active' : ''}" data-action="${actionName}" data-date="${ymd}">${esc(lbl)}</button>`;
  }).join('');
}

function renderFixtures() {
  if (app.sport === 'basketball') { renderBballFixtures(); return; }
  const root = document.getElementById('tab-fixtures');
  const d = app.fxData;
  const disc = app.disclaimerDismissed ? '' : `
    <div class="disclaimer-bar">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
      <div><strong>Live Online AI Predictions (245+ Leagues).</strong> Tap any match for full 12-factor Dixon-Coles analysis, real stadium weather, standings, live odds &amp; AI chat. Statistical probabilities — <em>never guaranteed wins.</em></div>
      <button style="margin-left:auto;color:var(--text-3);font-size:14px" data-action="dismiss-disc">✕</button>
    </div>`;

  let bodyHtml = '';
  if (app.fxLoading) {
    bodyHtml = `<div class="skel"></div><div class="skel"></div><div class="skel"></div><div class="skel"></div>`;
  } else if (app.fxError) {
    bodyHtml = `<div class="card" style="text-align:center;padding:24px"><div style="color:#fb7185;font-weight:700;margin-bottom:8px">${esc(app.fxError)}</div><button class="btn emerald" data-action="fx-date" data-date="${app.fxDate}">Retry Live Feed</button></div>`;
  } else if (d) {
    const q = app.fxSearch.trim().toLowerCase();
    const filtered = (d.fixtures || []).filter(e => {
      if (app.fxStatus === 'in' && e.status.state !== 'in') return false;
      if (app.fxStatus === 'pre' && e.status.state !== 'pre') return false;
      if (app.fxStatus === 'post' && e.status.state !== 'post') return false;
      if (app.fxStatus === 'odds' && !(e.odds && e.odds.h)) return false;
      if (app.fxRegion !== 'All' && e.league.region !== app.fxRegion) return false;
      if (q) {
        const hay = `${e.home.name} ${e.home.fullName} ${e.away.name} ${e.away.fullName} ${e.league.name} ${e.league.region}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const preOrIn = (d.fixtures || []).filter(e => e.status.state !== 'post').length;
    const jumpBanner = (app.fxDate === TODAY_YMD && preOrIn <= 5 && d.totalFixtures > 0)
      ? `<div class="jump-banner">
           <span><strong>${d.totalFixtures - preOrIn} of ${d.totalFixtures}</strong> matches today have finished. Want upcoming games with AI predictions?</span>
           <div style="display:flex;gap:6px">
             <button class="btn sm emerald" data-action="fx-date" data-date="${TOMORROW_YMD}">Tomorrow →</button>
             <button class="btn sm" data-action="fx-date" data-date="${fmtDateYMD(addDays(NOW, 5))}">Weekend →</button>
           </div>
         </div>`
      : '';

    // Group by league preserving priority sort
    const groups = [];
    const gMap = {};
    for (const e of filtered) {
      const k = e.league.slug + '|' + e.league.name;
      if (!gMap[k]) {
        gMap[k] = { key: k, league: e.league, items: [], live: 0 };
        groups.push(gMap[k]);
      }
      gMap[k].items.push(e);
      if (e.status.state === 'in') gMap[k].live++;
    }
    groups.sort((a, b) => (b.live > 0 ? 1 : 0) - (a.live > 0 ? 1 : 0) || a.league.priority - b.league.priority || a.league.name.localeCompare(b.league.name));

    const statsStrip = `
      <div class="grid-4" style="margin-bottom:10px">
        <div class="kpi-box"><span class="k-lbl">Matches Found</span><span class="k-val">${filtered.length}</span><span class="k-sub">of ${d.totalFixtures} global</span></div>
        <div class="kpi-box"><span class="k-lbl">Competitions</span><span class="k-val">${groups.length}</span><span class="k-sub">live feed groups</span></div>
        <div class="kpi-box"><span class="k-lbl">In-Play Live</span><span class="k-val" style="color:${d.liveCount ? '#fb7185' : 'var(--text)'}">${d.liveCount}</span><span class="k-sub">${d.liveCount ? 'Auto-updating' : 'Check tomorrow'}</span></div>
        <div class="kpi-box"><span class="k-lbl">With Live Odds</span><span class="k-val" style="color:var(--home-bright)">${d.withOddsCount}</span><span class="k-sub">EV% scanned</span></div>
      </div>`;

    const groupsHtml = groups.length ? groups.map(g => {
      const collapsed = !!app.collapsedLeagues[g.key];
      const logo = g.league.logo && g.league.logo.startsWith('https://')
        ? `<img class="lg-logo" src="${esc(g.league.logo)}" alt="" loading="lazy" onerror="this.style.display='none'">`
        : `<span style="width:20px;height:20px;border-radius:5px;background:var(--card-2);display:grid;place-items:center;font-size:10px;font-weight:800;color:var(--home-bright)">⚽</span>`;
      return `
        <div class="league-group">
          <button class="league-group-head" data-action="toggle-lg" data-key="${esc(g.key)}">
            <div class="lg-head-left">
              ${logo}
              <div style="min-width:0">
                <div class="lg-name">${esc(g.league.name)}</div>
                <div class="lg-region">${esc(g.league.region)} · ${g.items.length} ${g.items.length === 1 ? 'match' : 'matches'}${g.live ? ` · ${g.live} LIVE` : ''}</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:6px">
              ${g.league.slug && g.league.slug !== 'all' ? `<span class="pill-badge" style="font-size:9px" data-action="jump-league" data-slug="${esc(g.league.slug)}">Table</span>` : ''}
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="color:var(--text-3);transform:${collapsed ? 'rotate(-90deg)' : 'rotate(0)'}"><polyline points="6 9 12 15 18 9"/></svg>
            </div>
          </button>
          ${collapsed ? '' : g.items.map(ev => renderFixtureCardHTML(ev)).join('')}
        </div>`;
    }).join('') : `<div class="card" style="text-align:center;padding:28px;color:var(--text-3)">No fixtures match your current filter on <strong>${fmtDateISO(app.fxDate)}</strong>.<br><br><button class="btn sm emerald" data-action="fx-clear">Reset Filters</button></div>`;

    const afBlock = app.apiFootballKey
      ? `<div class="card card-tight" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
           <span style="font-size:12px;color:var(--text-2)"><strong>API-Football Connected:</strong> Load 1,100+ extra minor/regional leagues for ${fmtDateISO(app.fxDate)}</span>
           <button class="btn sm sky" data-action="load-af-extra">Fetch Extra Leagues</button>
         </div>`
      : '';

    const afListHtml = app.afExtra
      ? `<div class="card"><div class="card-header"><div class="card-title">API-Football Extra Feed (${app.afExtra.count} fixtures)</div></div>
          <div style="max-height:300px;overflow-y:auto">${app.afExtra.fixtures.slice(0, 120).map(x => `
            <div class="l5-row">
              <div style="min-width:0;flex:1"><strong>${esc(x.home)} vs ${esc(x.away)}</strong><div style="font-size:10px;color:var(--text-3)">${esc(x.league)} · ${esc(x.status)}</div></div>
              <button class="btn sm" data-action="open-af-custom" data-h="${esc(x.home)}" data-a="${esc(x.away)}" data-l="${esc(x.league)}">Analyze →</button>
            </div>`).join('')}</div></div>`
      : '';

    bodyHtml = jumpBanner + statsStrip + afBlock + afListHtml + groupsHtml;
  }

  const regions = ['All', 'Europe', 'Africa', 'Americas', 'Asia & Oceania', 'International'];
  root.innerHTML = `
    ${disc}
    <div class="card card-tight">
      <div style="display:flex;align-items:center;gap:7px;margin-bottom:8px">
        <div class="scroll-pills" style="margin-bottom:0;flex:1">${buildDatePills(app.fxDate, 'fx-date')}</div>
        <input type="date" id="fx-datepicker" class="input mono" style="width:132px;min-height:32px;padding:4px 7px;font-size:11.5px;flex-shrink:0" value="${fmtDateISO(app.fxDate)}">
      </div>
      <div class="search-wrap">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="search" id="fx-search" class="input" placeholder="Search any team, league, or country (e.g. Arsenal, Nkana, Champions)..." value="${esc(app.fxSearch)}">
      </div>
      <div class="scroll-pills" style="margin-bottom:6px">
        <button class="pill-btn ${app.fxStatus === 'all' ? 'active' : ''}" data-action="fx-status" data-v="all">All</button>
        <button class="pill-btn ${app.fxStatus === 'in' ? 'live-active' : ''}" data-action="fx-status" data-v="in"><span class="live-dot red"></span> Live Now${d && d.liveCount ? ` (${d.liveCount})` : ''}</button>
        <button class="pill-btn ${app.fxStatus === 'pre' ? 'active' : ''}" data-action="fx-status" data-v="pre">Upcoming</button>
        <button class="pill-btn ${app.fxStatus === 'post' ? 'active' : ''}" data-action="fx-status" data-v="post">Finished</button>
        <button class="pill-btn ${app.fxStatus === 'odds' ? 'active' : ''}" data-action="fx-status" data-v="odds">With Odds</button>
      </div>
      <div class="scroll-pills" style="margin-bottom:0">
        ${regions.map(r => `<button class="pill-btn ${app.fxRegion === r ? 'active' : ''}" data-action="fx-region" data-v="${r}">${r}</button>`).join('')}
      </div>
    </div>
    ${bodyHtml}
  `;

  const dp = document.getElementById('fx-datepicker');
  if (dp) dp.addEventListener('change', e => { if (e.target.value) loadFixtures(e.target.value.replace(/-/g, '')); });
  const si = document.getElementById('fx-search');
  if (si) si.addEventListener('input', e => { app.fxSearch = e.target.value; renderFixtures(); const n = document.getElementById('fx-search'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
}

// ── TAB 2: AI DAILY PICKS SCANNER + ACCA REALITY CHECK ───────────────────────
function renderPicks() {
  const root = document.getElementById('tab-picks');
  const d = app.picksData;

  let accaHtml = '';
  if (app.accaSlip.length > 0) {
    const combP = app.accaSlip.reduce((acc, x) => acc * x.prob, 1);
    const combFair = 1 / Math.max(combP, 0.0001);
    const estBookWithVig = combFair * Math.pow(0.95, app.accaSlip.length);
    accaHtml = `
      <div class="ai-report-card" style="padding:12px">
        <div class="card-header" style="margin-bottom:6px">
          <div class="card-title">Acca Probability Reality Check (${app.accaSlip.length} legs)</div>
          <button class="btn sm danger" data-action="clear-acca">Clear</button>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px">
          ${app.accaSlip.map(x => `<span class="pill-badge emerald">${esc(x.name)}: ${esc(x.pick)} (${Math.round(x.prob*100)}%)</span>`).join('')}
        </div>
        <div class="grid-3">
          <div class="kpi-box"><span class="k-lbl">True Hit Chance</span><span class="k-val" style="color:${combP < 0.25 ? '#fb7185' : 'var(--home-bright)'}">${fmtPct(combP, 1)}</span><span class="k-sub">~1 in ${Math.max(1, Math.round(1/Math.max(combP,0.001)))} lands</span></div>
          <div class="kpi-box"><span class="k-lbl">Fair Combined Odds</span><span class="k-val">${fOdd(combFair)}</span><span class="k-sub">Zero vig</span></div>
          <div class="kpi-box"><span class="k-lbl">Est. Book Odds</span><span class="k-val" style="color:#fbbf24">${fOdd(estBookWithVig)}</span><span class="k-sub">Vig compounds!</span></div>
        </div>
        <div class="hint-note">Notice how multiplying even strong picks drops combined probability sharply AND multiplies the bookmaker's ~5% margin on every leg!</div>
      </div>`;
  }

  if (app.sport === 'basketball') { renderBballPicks(accaHtml); return; }

  let body = '';
  if (app.picksLoading) {
    body = `<div class="skel"></div><div class="skel"></div><div class="skel"></div>`;
  } else if (d) {
    const map = {
      high: { title: 'Top High-Confidence AI Leans', sub: 'Ranked by data richness + probability separation', items: d.highConfidence },
      value: { title: 'Top Value Edges vs Live Odds (EV%)', sub: 'Where AI probability exceeds live sportsbook odds', items: d.valueEdges },
      over: { title: 'Goals Watch — Over 2.5 & BTTS', sub: 'Highest projected attacking tempo matchups', items: d.goalsOver },
      under: { title: 'Tight Games — Under 2.5 Watch', sub: 'Lowest projected combined expected goals', items: d.goalsUnder },
      upset: { title: 'Upset & Underdog Radar', sub: 'Live underdogs (≥2.80 odds) with strong model resistance', items: d.upsetWatch }
    };
    const cur = map[app.picksCat] || map.high;
    body = `
      <div class="grid-3" style="margin-bottom:10px">
        <div class="kpi-box"><span class="k-lbl">Fixtures Scanned</span><span class="k-val">${d.scannedTotal}</span><span class="k-sub">${d.mode === 'completed_review' ? 'Completed review' : `${d.scannedPool} active/up`}</span></div>
        <div class="kpi-box"><span class="k-lbl">With Live Odds</span><span class="k-val" style="color:var(--home-bright)">${d.withOdds}</span><span class="k-sub">EV% evaluated</span></div>
        <div class="kpi-box"><span class="k-lbl">Positive EV Found</span><span class="k-val" style="color:#fbbf24">${d.valueEdges.length}</span><span class="k-sub">Double-check XIs</span></div>
      </div>
      ${accaHtml}
      <div class="league-group">
        <div class="league-group-head">
          <div>
            <div class="lg-name">${cur.title} (${cur.items.length})</div>
            <div class="lg-region">${cur.sub}</div>
          </div>
          <span class="pill-badge emerald">AI Scan</span>
        </div>
        ${cur.items.length
          ? cur.items.map(e => renderFixtureCardHTML(e, { showLeague: true, showAcca: true })).join('')
          : `<div style="padding:24px;text-align:center;color:var(--text-3);font-size:12.5px">No matches met this criterion on ${fmtDateISO(app.picksDate)}. Try <strong>Tomorrow</strong> or <strong>Saturday</strong> when more leagues with live odds play!</div>`}
      </div>
      <div class="hint-note">${esc(d.disclaimer)} Tap any match to inspect full 12-factor hydration, stadium weather, injuries &amp; ask the AI analyst.</div>`;
  }

  root.innerHTML = `
    <div class="card card-tight">
      <div class="card-header" style="margin-bottom:6px">
        <div class="card-title">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          Global AI Predictions Scanner
        </div>
        <span class="pill-badge violet">Auto-Ranked</span>
      </div>
      <div class="scroll-pills">${buildDatePills(app.picksDate, 'picks-date')}</div>
      <div class="scroll-pills" style="margin-bottom:0">
        <button class="pill-btn ${app.picksCat === 'high' ? 'active' : ''}" data-action="picks-cat" data-v="high">Top AI Leans</button>
        <button class="pill-btn ${app.picksCat === 'value' ? 'active' : ''}" data-action="picks-cat" data-v="value">Value EV%</button>
        <button class="pill-btn ${app.picksCat === 'over' ? 'active' : ''}" data-action="picks-cat" data-v="over">Over 2.5 / BTTS</button>
        <button class="pill-btn ${app.picksCat === 'under' ? 'active' : ''}" data-action="picks-cat" data-v="under">Under 2.5</button>
        <button class="pill-btn ${app.picksCat === 'upset' ? 'active' : ''}" data-action="picks-cat" data-v="upset">Upset Alerts</button>
      </div>
    </div>
    ${body}
  `;
}

// ── TAB 3: DEEP MATCH AI LAB (ALL 12 FACTORS + LIVE CHAT + MARKETS + SHARE) ─
const FACTOR_META = [
  { id: 'core', num: '01', cat: 'stats', name: 'Core Strength, xG & Elo', desc: 'Season goals, regressed xG, SoT, big chances & Elo rating' },
  { id: 'form', num: '02', cat: 'stats', name: 'Recent Form & Venue Splits', desc: 'Last-5 W/D/L (auto-loaded from live results) + split modifier' },
  { id: 'injury', num: '03', cat: 'squad', name: 'Injuries, Suspensions & Lineups', desc: 'Star striker, #10, CB, GK absences & confirmed XI flag' },
  { id: 'gksp', num: '04', cat: 'squad', name: 'Goalkeeper & Set-Piece Edge', desc: 'GK shot-stopping (PSxG+/-), corners/FKs & penalty box threat' },
  { id: 'tactics', num: '05', cat: 'squad', name: 'Tactical Style & Matchup Matrix', desc: 'High press vs low block vs possession, line height & manager' },
  { id: 'venue', num: '06', cat: 'cond', name: 'Venue, Crowd, Surface & Travel', desc: 'Home edge, neutral site, pitch surface, altitude & travel km' },
  { id: 'fatigue', num: '07', cat: 'cond', name: 'Fatigue & Schedule Load', desc: 'Real days rest & games in 14d (auto-calculated!) + rotation' },
  { id: 'weather', num: '08', cat: 'cond', name: 'Live Weather & Conditions', desc: 'Auto-loaded Open-Meteo forecast: temp, wind, rain/snow' },
  { id: 'h2h', num: '09', cat: 'ctx', name: 'Head-to-Head History', desc: 'Last 5 H2H meetings & avg goals (anti-overfit capped)' },
  { id: 'stakes', num: '10', cat: 'ctx', name: 'Stakes, Derby & Leg Context', desc: 'Auto-inferred table stakes, derby rivalry & 2nd-leg deficit' },
  { id: 'ref', num: '11', cat: 'ctx', name: 'Referee & Discipline Profile', desc: 'Yellow/red/penalty averages & team foul aggression' },
  { id: 'market', num: '12', cat: 'ctx', name: 'Live Odds & Sharp Money', desc: 'Auto-loaded DraftKings/book odds + vig-free blend + steam' }
];

function sliderRow(path, label, val, min, max, step, display, cls = '') {
  return `<div class="ctrl">
    <div class="ctrl-top"><span>${label}</span><span class="ctrl-val" data-val-for="${path}">${display}</span></div>
    <input type="range" class="${cls}" data-bind="${path}" min="${min}" max="${max}" step="${step}" value="${val}">
  </div>`;
}

function setByPath(obj, path, val) {
  const parts = path.split('.');
  let c = obj;
  for (let i = 0; i < parts.length - 1; i++) c = c[parts[i]];
  c[parts[parts.length - 1]] = val;
}
function getByPath(obj, path) { return path.split('.').reduce((a, k) => a[k], obj); }

function fmtSliderVal(path, v) {
  if (path.endsWith('.elo')) return Math.round(v);
  if (path.endsWith('.gf') || path.endsWith('.ga') || path.endsWith('.xg') || path.endsWith('.xga')) return v.toFixed(2);
  if (path.endsWith('.sot') || path.endsWith('.bigChances')) return v.toFixed(1);
  if (path === 'weights.xgBlend') return `${Math.round(v * 100)}% xG`;
  if (path === 'weights.eloWeight') return `${Math.round(v * 100)}%`;
  if (path === 'weights.marketBlend') return `${Math.round(v * 100)}% mkt`;
  if (path.endsWith('.venueSplit') || path.endsWith('.gkPsxg')) return `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;
  if (path.endsWith('.totalOut')) { const n = Math.round(v); return `${n} ${n === 1 ? 'player' : 'players'}`; }
  if (path.endsWith('Attack') || path.endsWith('Defense') || path.endsWith('Threat') || path.endsWith('Height') || path.endsWith('Play') || path.endsWith('Rating') || (path.endsWith('Rate') && !path.startsWith('ctx.ref'))) return `${Math.round(v)}/100`;
  if (path === 'ctx.crowd') return `${Math.round(v)}%`;
  if (path === 'ctx.travelKm') return `${Math.round(v)} km`;
  if (path === 'ctx.altitude') return `${Math.round(v)} m`;
  if (path.endsWith('.restDays')) { const n = Math.round(v); return `${n} ${n === 1 ? 'day' : 'days'}`; }
  if (path.endsWith('.games14d')) { const n = Math.round(v); return `${n} ${n === 1 ? 'match' : 'matches'}`; }
  if (path === 'ctx.tempC') return `${Math.round(v)}°C`;
  if (path === 'ctx.windKmh') return `${Math.round(v)} km/h`;
  if (path === 'ctx.h2hAvgGoals') return `${v.toFixed(1)} g/m`;
  if (path === 'ctx.psychEdge') return `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
  if (path === 'ctx.aggDiff') return `${v > 0 ? '+' : ''}${Math.round(v)}`;
  if (path === 'ctx.refYellows') return `${v.toFixed(1)} YC`;
  if (path === 'ctx.refRedRate') return `${v.toFixed(2)} RC`;
  if (path === 'ctx.refPenRate') return `${v.toFixed(2)} pen`;
  if (path === 'ctx.steamMove') return `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`;
  return String(v);
}

function buildFactorBody(id) {
  const S = app.mState, H = S.home, A = S.away, C = S.ctx, W = S.weights;
  if (id === 'core') {
    return `<div class="dual-col">
      <div class="side-panel home">
        <div class="side-panel-title"><span>${esc(H.name)}</span><span class="mono">${Math.round(H.elo)} Elo</span></div>
        ${sliderRow('home.elo', 'Team Elo Rating', H.elo, 1200, 2150, 5, Math.round(H.elo))}
        ${sliderRow('home.gf', 'Goals Scored / game', H.gf, 0.3, 3.8, 0.05, H.gf.toFixed(2))}
        ${sliderRow('home.xg', 'xG / game (edit if known)', H.xg, 0.3, 3.8, 0.05, H.xg.toFixed(2))}
        ${sliderRow('home.ga', 'Goals Conceded / game', H.ga, 0.25, 3.2, 0.05, H.ga.toFixed(2))}
        ${sliderRow('home.xga', 'xGA / game (edit if known)', H.xga, 0.25, 3.2, 0.05, H.xga.toFixed(2))}
        ${sliderRow('home.sot', 'Shots on Target / g', H.sot, 1.5, 9.5, 0.1, H.sot.toFixed(1))}
        ${sliderRow('home.bigChances', 'Big Chances / g', H.bigChances, 0.5, 5.5, 0.1, H.bigChances.toFixed(1))}
      </div>
      <div class="side-panel away">
        <div class="side-panel-title"><span>${esc(A.name)}</span><span class="mono">${Math.round(A.elo)} Elo</span></div>
        ${sliderRow('away.elo', 'Team Elo Rating', A.elo, 1200, 2150, 5, Math.round(A.elo), 'away-range')}
        ${sliderRow('away.gf', 'Goals Scored / game', A.gf, 0.3, 3.8, 0.05, A.gf.toFixed(2), 'away-range')}
        ${sliderRow('away.xg', 'xG / game (edit if known)', A.xg, 0.3, 3.8, 0.05, A.xg.toFixed(2), 'away-range')}
        ${sliderRow('away.ga', 'Goals Conceded / game', A.ga, 0.25, 3.2, 0.05, A.ga.toFixed(2), 'away-range')}
        ${sliderRow('away.xga', 'xGA / game (edit if known)', A.xga, 0.25, 3.2, 0.05, A.xga.toFixed(2), 'away-range')}
        ${sliderRow('away.sot', 'Shots on Target / g', A.sot, 1.5, 9.5, 0.1, A.sot.toFixed(1), 'away-range')}
        ${sliderRow('away.bigChances', 'Big Chances / g', A.bigChances, 0.5, 5.5, 0.1, A.bigChances.toFixed(1), 'away-range')}
      </div>
    </div>
    <div class="side-panel neutral" style="margin-top:9px">
      ${sliderRow('weights.xgBlend', 'xG Weight vs Actual Goals', W.xgBlend, 0, 1, 0.05, `${Math.round(W.xgBlend*100)}% xG`, 'amber-range')}
      ${sliderRow('weights.eloWeight', 'Elo Strength Blend', W.eloWeight, 0, 0.5, 0.02, `${Math.round(W.eloWeight*100)}%`, 'amber-range')}
    </div>`;
  }
  if (id === 'form') {
    const mk = (side, arr) => arr.map((r, i) => `<button class="wdl-btn ${r}" data-action="cycle-wdl" data-side="${side}" data-idx="${i}">${r}</button>`).join('');
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title"><span>${esc(H.code)} Last 5 (Old→New)</span></div><div class="wdl-row" style="margin-bottom:9px">${mk('home', H.form)}</div>${sliderRow('home.venueSplit', 'Home-Only Split', H.venueSplit, -0.25, 0.25, 0.01, `${H.venueSplit>=0?'+':''}${H.venueSplit.toFixed(2)}`)}</div>
      <div class="side-panel away"><div class="side-panel-title"><span>${esc(A.code)} Last 5 (Old→New)</span></div><div class="wdl-row" style="margin-bottom:9px">${mk('away', A.form)}</div>${sliderRow('away.venueSplit', 'Away-Only Split', A.venueSplit, -0.25, 0.25, 0.01, `${A.venueSplit>=0?'+':''}${A.venueSplit.toFixed(2)}`, 'away-range')}</div>
    </div>`;
  }
  if (id === 'injury') {
    const tog = (p, l, on, cls = 'on') => `<button class="chip-toggle ${on ? cls : ''}" data-action="toggle-bool" data-path="${p}">${on ? '● ' : '○ '}${l}</button>`;
    return `<div style="margin-top:9px">${tog('ctx.lineupsConfirmed', C.lineupsConfirmed ? 'Starting XIs Confirmed' : 'Starting XIs Unconfirmed', C.lineupsConfirmed, 'on-good')}</div>
    <div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)} Absences</div><div class="toggle-grid">${tog('home.inj.striker','Star Striker Out',H.inj.striker)}${tog('home.inj.playmaker','#10 Creator Out',H.inj.playmaker)}${tog('home.inj.cb','Starting CB Out',H.inj.cb)}${tog('home.inj.gk','1st-Choice GK Out',H.inj.gk)}${tog('home.inj.returning','Key Returning',H.inj.returning,'on-good')}</div><div style="margin-top:9px">${sliderRow('home.inj.totalOut','Total Out',H.inj.totalOut,0,10,1,fmtSliderVal('home.inj.totalOut',H.inj.totalOut))}</div></div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)} Absences</div><div class="toggle-grid">${tog('away.inj.striker','Star Striker Out',A.inj.striker)}${tog('away.inj.playmaker','#10 Creator Out',A.inj.playmaker)}${tog('away.inj.cb','Starting CB Out',A.inj.cb)}${tog('away.inj.gk','1st-Choice GK Out',A.inj.gk)}${tog('away.inj.returning','Key Returning',A.inj.returning,'on-good')}</div><div style="margin-top:9px">${sliderRow('away.inj.totalOut','Total Out',A.inj.totalOut,0,10,1,fmtSliderVal('away.inj.totalOut',A.inj.totalOut),'away-range')}</div></div>
    </div>`;
  }
  if (id === 'gksp') {
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)}</div>${sliderRow('home.gkPsxg','GK PSxG +/- p90',H.gkPsxg,-0.35,0.35,0.01,`${H.gkPsxg>=0?'+':''}${H.gkPsxg.toFixed(2)}`)}${sliderRow('home.spAttack','Set-Piece Attack',H.spAttack,20,98,1,`${H.spAttack}/100`)}${sliderRow('home.spDefense','Set-Piece Defense',H.spDefense,20,98,1,`${H.spDefense}/100`)}${sliderRow('home.penThreat','Penalty Threat',H.penThreat,20,95,1,`${H.penThreat}/100`)}</div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)}</div>${sliderRow('away.gkPsxg','GK PSxG +/- p90',A.gkPsxg,-0.35,0.35,0.01,`${A.gkPsxg>=0?'+':''}${A.gkPsxg.toFixed(2)}`,'away-range')}${sliderRow('away.spAttack','Set-Piece Attack',A.spAttack,20,98,1,`${A.spAttack}/100`,'away-range')}${sliderRow('away.spDefense','Set-Piece Defense',A.spDefense,20,98,1,`${A.spDefense}/100`,'away-range')}${sliderRow('away.penThreat','Penalty Threat',A.penThreat,20,95,1,`${A.penThreat}/100`,'away-range')}</div>
    </div>`;
  }
  if (id === 'tactics') {
    const opts = sel => Object.entries(STYLE_LABELS).map(([k, v]) => `<option value="${k}" ${k===sel?'selected':''}>${esc(v)}</option>`).join('');
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)}</div><div class="ctrl"><div class="field-label">Playstyle</div><select class="input" data-bind-sel="home.style">${opts(H.style)}</select></div>${sliderRow('home.lineHeight','Def. Line Height',H.lineHeight,25,92,1,`${H.lineHeight}/100`)}${sliderRow('home.wingPlay','Wing Play (Corners)',H.wingPlay,25,95,1,`${H.wingPlay}/100`)}${sliderRow('home.managerRating','Manager Rating',H.managerRating,35,98,1,`${H.managerRating}/100`)}<div class="toggle-grid"><button class="chip-toggle ${H.newManager?'on-amber':''}" data-action="toggle-bool" data-path="home.newManager">${H.newManager?'● ':'○ '}New Manager Bounce</button></div></div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)}</div><div class="ctrl"><div class="field-label">Playstyle</div><select class="input" data-bind-sel="away.style">${opts(A.style)}</select></div>${sliderRow('away.lineHeight','Def. Line Height',A.lineHeight,25,92,1,`${A.lineHeight}/100`,'away-range')}${sliderRow('away.wingPlay','Wing Play (Corners)',A.wingPlay,25,95,1,`${A.wingPlay}/100`,'away-range')}${sliderRow('away.managerRating','Manager Rating',A.managerRating,35,98,1,`${A.managerRating}/100`,'away-range')}<div class="toggle-grid"><button class="chip-toggle ${A.newManager?'on-amber':''}" data-action="toggle-bool" data-path="away.newManager">${A.newManager?'● ':'○ '}New Manager Bounce</button></div></div>
    </div>`;
  }
  if (id === 'venue') {
    const pOpts = Object.entries(PITCH_PROFILES).map(([k, v]) => `<option value="${k}" ${k===C.pitch?'selected':''}>${esc(v.label)}</option>`).join('');
    return `<div class="side-panel neutral" style="margin-top:9px">
      <div class="toggle-grid" style="margin-bottom:9px"><button class="chip-toggle ${C.neutralVenue?'on-amber':''}" data-action="toggle-bool" data-path="ctx.neutralVenue">${C.neutralVenue?'● ':'○ '}Neutral Venue</button></div>
      <div class="ctrl"><div class="field-label">Pitch Surface</div><select class="input" data-bind-sel="ctx.pitch">${pOpts}</select></div>
      ${sliderRow('ctx.crowd','Home Crowd Intensity',C.crowd,10,100,1,`${C.crowd}%`,'amber-range')}
      ${sliderRow('ctx.travelKm','Away Travel Distance',C.travelKm,0,6000,25,`${C.travelKm} km`,'amber-range')}
      ${sliderRow('ctx.altitude','Stadium Altitude',C.altitude,0,3600,50,`${C.altitude} m`,'amber-range')}
    </div>`;
  }
  if (id === 'fatigue') {
    const tog = (p, l, on) => `<button class="chip-toggle ${on?'on':''}" data-action="toggle-bool" data-path="${p}">${on?'● ':'○ '}${l}</button>`;
    return `<div class="dual-col">
      <div class="side-panel home"><div class="side-panel-title">${esc(H.name)}</div>${sliderRow('home.fat.restDays','Days Rest',H.fat.restDays,2,14,1,fmtSliderVal('home.fat.restDays',H.fat.restDays))}${sliderRow('home.fat.games14d','Games Last 14d',H.fat.games14d,0,6,1,fmtSliderVal('home.fat.games14d',H.fat.games14d))}<div class="toggle-grid">${tog('home.fat.extraTime','Extra Time Prev',H.fat.extraTime)}${tog('home.fat.rotationRisk','Rotation Risk',H.fat.rotationRisk)}</div></div>
      <div class="side-panel away"><div class="side-panel-title">${esc(A.name)}</div>${sliderRow('away.fat.restDays','Days Rest',A.fat.restDays,2,14,1,fmtSliderVal('away.fat.restDays',A.fat.restDays),'away-range')}${sliderRow('away.fat.games14d','Games Last 14d',A.fat.games14d,0,6,1,fmtSliderVal('away.fat.games14d',A.fat.games14d),'away-range')}<div class="toggle-grid">${tog('away.fat.extraTime','Extra Time Prev',A.fat.extraTime)}${tog('away.fat.rotationRisk','Rotation Risk',A.fat.rotationRisk)}</div></div>
    </div>`;
  }
  if (id === 'weather') {
    const wOpts = Object.entries(WEATHER_PROFILES).map(([k, v]) => `<option value="${k}" ${k===C.weather?'selected':''}>${esc(v.label)}</option>`).join('');
    return `<div class="side-panel neutral" style="margin-top:9px">
      <div class="ctrl"><div class="field-label">Condition</div><select class="input" data-bind-sel="ctx.weather">${wOpts}</select></div>
      ${sliderRow('ctx.tempC','Temperature (°C)',C.tempC,-8,42,1,`${C.tempC}°C`,'amber-range')}
      ${sliderRow('ctx.windKmh','Wind Speed (km/h)',C.windKmh,0,65,1,`${C.windKmh} km/h`,'amber-range')}
    </div>`;
  }
  if (id === 'h2h') {
    const chips = C.h2h.map((r, i) => `<button class="wdl-btn ${r}" data-action="cycle-h2h" data-idx="${i}">${r==='H'?esc(H.code):r==='A'?esc(A.code):'DRW'}</button>`).join('');
    return `<div class="side-panel neutral" style="margin-top:9px"><div class="side-panel-title">Last 5 H2H Meetings</div><div class="wdl-row" style="margin-bottom:9px">${chips}</div>${sliderRow('ctx.h2hAvgGoals','Avg H2H Total Goals',C.h2hAvgGoals,0.5,5.5,0.1,`${C.h2hAvgGoals.toFixed(1)} g/m`,'amber-range')}${sliderRow('ctx.psychEdge','Psychological Edge (-A / +H)',C.psychEdge,-1,1,0.1,`${C.psychEdge>=0?'+':''}${C.psychEdge.toFixed(1)}`,'amber-range')}</div>`;
  }
  if (id === 'stakes') {
    const sOpts = sel => Object.entries(STAKES_PROFILES).map(([k, v]) => `<option value="${k}" ${k===sel?'selected':''}>${esc(v.label)}</option>`).join('');
    return `<div class="side-panel neutral" style="margin-top:9px">
      <div class="dual-col" style="margin-top:0">
        <div class="ctrl"><div class="field-label">Format</div><select class="input" data-bind-sel="ctx.compType"><option value="league" ${C.compType==='league'?'selected':''}>League</option><option value="knockout_1" ${C.compType==='knockout_1'?'selected':''}>Cup / 1st Leg</option><option value="knockout_2" ${C.compType==='knockout_2'?'selected':''}>2nd Leg Aggregate</option><option value="friendly" ${C.compType==='friendly'?'selected':''}>Friendly</option></select></div>
        <div style="display:flex;align-items:flex-end"><button class="chip-toggle ${C.derby?'on-amber':''}" style="width:100%;min-height:39px;justify-content:center" data-action="toggle-bool" data-path="ctx.derby">${C.derby?'● ':'○ '}Local Derby / Rivalry</button></div>
      </div>
      ${C.compType==='knockout_2' ? `<div style="margin-top:8px">${sliderRow('ctx.aggDiff','1st-Leg Diff (H−A)',C.aggDiff,-4,4,1,`${C.aggDiff>0?'+':''}${C.aggDiff}`,'amber-range')}</div>` : ''}
      <div class="dual-col">
        <div class="ctrl"><div class="field-label">${esc(H.code)} Stakes</div><select class="input" data-bind-sel="home.stakes">${sOpts(H.stakes)}</select></div>
        <div class="ctrl"><div class="field-label">${esc(A.code)} Stakes</div><select class="input" data-bind-sel="away.stakes">${sOpts(A.stakes)}</select></div>
      </div>
    </div>`;
  }
  if (id === 'ref') {
    const refNote = (app.hydrated && app.hydrated.venue && app.hydrated.venue.referee) ? `<div class="hint-note" style="margin-top:0;margin-bottom:8px">Assigned Official: <strong>${esc(app.hydrated.venue.referee)}</strong></div>` : '';
    return `<div class="side-panel neutral" style="margin-top:9px">${refNote}${sliderRow('ctx.refYellows','Ref Avg Yellows/m',C.refYellows,1.8,7.5,0.1,`${C.refYellows.toFixed(1)} YC`,'amber-range')}${sliderRow('ctx.refRedRate','Ref Avg Reds/m',C.refRedRate,0.02,0.5,0.02,`${C.refRedRate.toFixed(2)} RC`,'amber-range')}${sliderRow('ctx.refPenRate','Ref Avg Pens/m',C.refPenRate,0.05,0.65,0.02,`${C.refPenRate.toFixed(2)} pen`,'amber-range')}</div>
    <div class="dual-col"><div class="side-panel home">${sliderRow('home.foulRate',`${esc(H.code)} Foul Index`,H.foulRate,20,95,1,`${H.foulRate}/100`)}</div><div class="side-panel away">${sliderRow('away.foulRate',`${esc(A.code)} Foul Index`,A.foulRate,20,95,1,`${A.foulRate}/100`,'away-range')}</div></div>`;
  }
  if (id === 'market') {
    return `<div class="side-panel neutral" style="margin-top:9px">
      <div class="grid-3" style="margin-bottom:8px">
        <div><div class="field-label">1 (Home)</div><input type="number" step="0.01" min="1.02" class="input mono" data-bind-num="odds.h" value="${S.odds.h}"></div>
        <div><div class="field-label">X (Draw)</div><input type="number" step="0.01" min="1.02" class="input mono" data-bind-num="odds.d" value="${S.odds.d}"></div>
        <div><div class="field-label">2 (Away)</div><input type="number" step="0.01" min="1.02" class="input mono" data-bind-num="odds.a" value="${S.odds.a}"></div>
      </div>
      ${sliderRow('weights.marketBlend','Market Blend (0%=Pure)',W.marketBlend,0,0.85,0.05,`${Math.round(W.marketBlend*100)}% mkt`,'amber-range')}
      ${sliderRow('ctx.steamMove','Pre-KO Steam (-A/+H)',C.steamMove,-0.12,0.12,0.01,`${C.steamMove>=0?'+':''}${Math.round(C.steamMove*100)}%`,'amber-range')}
    </div>`;
  }
  return '';
}

function mRow(label, prob, color = '#10b981') {
  const pct = clamp(prob * 100, 0.1, 99.9);
  return `<div class="market-row"><span class="m-name">${label}</span><div class="m-bar-wrap"><div class="m-bar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></div></div><div class="m-vals"><span class="m-pct" style="color:${color}">${pct.toFixed(1)}%</span><span class="m-odd">${fOdd(1/Math.max(prob,0.001))}</span></div></div>`;
}

function buildCaptionText(m, style) {
  const t1 = m.scorelines[0], t2 = m.scorelines[1];
  const drv = [...m.impacts].sort((a, b) => Math.abs(b.dpNet) - Math.abs(a.dpNet))[0];
  const who = drv.dpNet >= 0 ? m.home.name : m.away.name;
  if (style === 'tiktok') {
    return `[30s AI MATCH PREVIEW SCRIPT]\n\nHOOK (0-4s):\n"${m.home.name} vs ${m.away.name} — here is what our 12-factor football AI predicts."\n\nNUMBERS (4-15s):\n"Expected goals sit at ${m.lamH.toFixed(2)} for ${m.home.name} and ${m.lamA.toFixed(2)} for ${m.away.name}. Win odds: ${m.home.code} ${fmtPct(m.probs.pH,1)}, Draw ${fmtPct(m.probs.pD,1)}, ${m.away.code} ${fmtPct(m.probs.pA,1)}."\n\nKEY ANGLE (15-24s):\n"Top driver is ${drv.name}, leaning ${who}. Over 2.5 is ${fmtPct(m.overProbs[2.5],0)}, BTTS ${fmtPct(m.bttsYes,0)}, most likely scores ${t1.h}-${t1.a} and ${t2.h}-${t2.a}."\n\nOUTRO (24-30s):\n"Clarity ${m.confidenceScore}/100 — remember football is never guaranteed. Drop your score below!"`;
  }
  if (style === 'thread') {
    return `📊 ${m.home.name} vs ${m.away.name} (${m.league.name}) — PitchIQ Live AI\n\n1X2 (Dixon-Coles + Elo):\n• ${m.home.name}: ${fmtPct(m.probs.pH,1)} (Fair ${fOdd(1/m.probs.pH)})\n• Draw: ${fmtPct(m.probs.pD,1)} (Fair ${fOdd(1/m.probs.pD)})\n• ${m.away.name}: ${fmtPct(m.probs.pA,1)} (Fair ${fOdd(1/m.probs.pA)})\n\nxG: ${m.lamH.toFixed(2)} – ${m.lamA.toFixed(2)} | O2.5: ${fmtPct(m.overProbs[2.5],1)} | BTTS: ${fmtPct(m.bttsYes,1)}\nProps: ${m.props.expCorners.toFixed(1)} Corners | ${m.props.expYellows.toFixed(1)} Yellows | Red ${fmtPct(m.props.redCardProb,0)}\nTop Scorelines: ${t1.h}-${t1.a} (${fmtPct(t1.p,1)}), ${t2.h}-${t2.a} (${fmtPct(t2.p,1)})\nTop Driver: ${drv.name} → ${who}\n\n⚠️ Statistical AI probabilities — not guaranteed betting advice.`;
  }
  return `⚽ *${m.home.name} vs ${m.away.name}* (${m.league.name})\n🤖 *AI xG:* ${m.lamH.toFixed(2)} – ${m.lamA.toFixed(2)}\n\n🟢 ${m.home.code}: *${fmtPct(m.probs.pH,1)}* (Fair ${fOdd(1/m.probs.pH)})\n🟡 Draw: *${fmtPct(m.probs.pD,1)}* (Fair ${fOdd(1/m.probs.pD)})\n🔵 ${m.away.code}: *${fmtPct(m.probs.pA,1)}* (Fair ${fOdd(1/m.probs.pA)})\n\n• Over 2.5: ${fmtPct(m.overProbs[2.5],0)} | BTTS: ${fmtPct(m.bttsYes,0)}\n• Top Score: ${t1.h}–${t1.a} (${fmtPct(t1.p,1)})\n• Key Edge: ${drv.name} (${who})\n\n_PitchIQ Live AI — statistical preview, not a guarantee._`;
}

function updateHeroNumbersLive() {
  const m = app.mModel;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('hero-xgh', m.lamH.toFixed(2));
  set('hero-xga', m.lamA.toFixed(2));
  set('hero-ph', fmtPct(m.probs.pH, 1));
  set('hero-pd', fmtPct(m.probs.pD, 1));
  set('hero-pa', fmtPct(m.probs.pA, 1));
  set('hero-oh', `Fair ${fOdd(1/m.probs.pH)}`);
  set('hero-od', `Fair ${fOdd(1/m.probs.pD)}`);
  set('hero-oa', `Fair ${fOdd(1/m.probs.pA)}`);
  const sH = document.getElementById('hero-bar-h');
  const sD = document.getElementById('hero-bar-d');
  const sA = document.getElementById('hero-bar-a');
  if (sH) sH.style.width = `${(m.probs.pH*100).toFixed(1)}%`;
  if (sD) sD.style.width = `${(m.probs.pD*100).toFixed(1)}%`;
  if (sA) sA.style.width = `${(m.probs.pA*100).toFixed(1)}%`;
  for (const imp of m.impacts) {
    const el = document.querySelector(`[data-delta-for="${imp.id}"]`);
    if (!el) continue;
    const a = Math.abs(imp.dpNet);
    el.className = `delta-badge ${a < 0.35 ? 'n' : imp.dpNet > 0 ? 'h' : 'a'}`;
    el.textContent = a < 0.35 ? 'EVEN' : `${imp.dpNet > 0 ? m.home.code : m.away.code} +${a.toFixed(1)}%`;
  }
}

function renderMatch() {
  if (app.sport === 'basketball') { renderBballMatch(); return; }
  const root = document.getElementById('tab-match');
  if (app.matchLoading) {
    root.innerHTML = `<div class="card" style="text-align:center;padding:24px"><div style="font-weight:800;margin-bottom:6px;color:var(--home-bright)">Hydrating Live 12-Factor Match Data...</div><div style="font-size:12px;color:var(--text-3);margin-bottom:14px">Fetching ESPN standings, last 5 games, rest days, lineups, odds &amp; Open-Meteo stadium weather</div><div class="skel"></div><div class="skel"></div></div>`;
    return;
  }
  if (!app.mState || !app.mModel) {
    buildCustomMatchState();
  }
  const hyd = app.hydrated;
  const S = app.mState;
  const m = app.mModel;
  const mc = app.mMC;
  const fav = m.probs.pH >= m.probs.pA && m.probs.pH >= m.probs.pD ? 'h' : m.probs.pA >= m.probs.pH && m.probs.pA >= m.probs.pD ? 'a' : 'd';
  const topS = m.scorelines[0];
  const confTone = m.confidenceScore >= 72 ? 'emerald' : m.confidenceScore >= 54 ? 'amber' : 'danger';
  const isLiveOrDone = hyd && hyd.status && hyd.status.state !== 'pre';
  const liveScoreChip = isLiveOrDone && hyd.home.score !== null
    ? `<span class="pill-badge ${hyd.status.state==='in'?'danger':''}">${hyd.status.state==='in'?'● LIVE':'FINAL'}: ${hyd.home.score} – ${hyd.away.score} (${esc(hyd.status.detail)})</span>`
    : `<span class="pill-badge">${esc(fmtLocalShortDate(hyd.date))} · ${esc(fmtLocalTime(hyd.date))}</span>`;

  const badgesHtml = (hyd.dataBadges || []).map(b => `<span class="h-badge ${b.ok?'ok':''}">${b.ok?'✓ ':'○ '}${esc(b.label)}</span>`).join('');
  const wxLine = hyd.weather && hyd.weather.loaded
    ? `${esc(hyd.venue.name || hyd.weather.city)} · ${esc(hyd.weather.label)}, ${hyd.weather.tempC}°C, Wind ${hyd.weather.windKmh} km/h`
    : (hyd.venue && hyd.venue.name ? esc(hyd.venue.name) : '');

  const formDots = arr => arr.map(r => `<span class="f-dot ${r}">${r}</span>`).join('');

  // Dynamic AI grade based on live model clarity
  const maxP = Math.max(m.probs.pH, m.probs.pD, m.probs.pA);
  const grade = m.confidenceScore >= 74 && maxP >= 0.50 ? 'A' : m.confidenceScore >= 60 ? 'B' : m.confidenceScore >= 48 ? 'C' : 'D';
  const aiVerdict = m.probs.pH >= 0.52 ? `${m.home.name} Win`
    : m.probs.pA >= 0.50 ? `${m.away.name} Win`
    : m.probs.pH >= m.probs.pA ? `${m.home.code} or Draw (1X)` : `${m.away.code} or Draw (X2)`;
  const aiVerdictP = m.probs.pH >= 0.52 ? m.probs.pH : m.probs.pA >= 0.50 ? m.probs.pA : m.probs.pH >= m.probs.pA ? m.doubleChance['1X'] : m.doubleChance['X2'];

  let subHtml = '';
  if (app.matchSubTab === 'report') {
    const rep = hyd.aiReport || {};
    const strengths = (rep.strengths || []).map(s => `<div class="insight-item"><span class="insight-tag h">DATA</span><div>${esc(s)}</div></div>`).join('');
    const risks = (rep.risks || []).map(s => `<div class="insight-item"><span class="insight-tag r">RISK</span><div>${esc(s)}</div></div>`).join('');
    const dynInsights = m.insights.map(ins => `<div class="insight-item"><span class="insight-tag ${ins.type}">${esc(ins.tag)}</span><div>${ins.text}</div></div>`).join('');

    const l5Block = (sideName, games, color) => {
      if (!games || !games.length) return `<div style="font-size:11.5px;color:var(--text-3)">No recent match log returned by feed.</div>`;
      return games.map(g => `
        <div class="l5-row">
          <span class="f-dot ${g.result}" style="flex-shrink:0">${g.result}</span>
          <span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-left:6px">${esc(g.atVs)} <strong>${esc(g.opp)}</strong></span>
          <span class="mono" style="font-weight:700;color:${color}">${esc(g.score)}</span>
          <span class="mono" style="font-size:10px;color:var(--text-3)">${esc(g.date.slice(5,10))}</span>
        </div>`).join('');
    };

    const liveBoxHtml = (hyd.liveStats && hyd.liveStats.length)
      ? `<div class="card"><div class="card-header"><div class="card-title">Live / Final Match Stats</div><span class="card-sub">Actual vs AI xG ${m.lamH.toFixed(2)}–${m.lamA.toFixed(2)}</span></div>
          ${hyd.liveStats.map(st => `<div class="l5-row"><span class="mono" style="font-weight:800;color:var(--home-bright);min-width:44px">${esc(st.home)}</span><span style="color:var(--text-2)">${esc(st.label)}</span><span class="mono" style="font-weight:800;color:var(--away-bright);min-width:44px;text-align:right">${esc(st.away)}</span></div>`).join('')}
        </div>` : '';

    const lineupsHtml = (hyd.lineups && hyd.lineups.confirmed)
      ? `<div class="card"><div class="card-header"><div class="card-title">Confirmed Starting XIs</div><span class="pill-badge emerald">Official</span></div>
          <div class="dual-col" style="margin-top:0">
            <div class="side-panel home"><div class="side-panel-title"><span>${esc(m.home.name)}</span><span>${esc(hyd.lineups.homeFormation)}</span></div>${hyd.lineups.home.map(p => `<div style="font-size:11.5px;padding:2px 0"><span class="mono" style="color:var(--text-3);display:inline-block;width:24px">#${esc(p.jersey)}</span><strong>${esc(p.name)}</strong> <span style="color:var(--text-3);font-size:10px">${esc(p.pos)}</span></div>`).join('')}</div>
            <div class="side-panel away"><div class="side-panel-title"><span>${esc(m.away.name)}</span><span>${esc(hyd.lineups.awayFormation)}</span></div>${hyd.lineups.away.map(p => `<div style="font-size:11.5px;padding:2px 0"><span class="mono" style="color:var(--text-3);display:inline-block;width:24px">#${esc(p.jersey)}</span><strong>${esc(p.name)}</strong> <span style="color:var(--text-3);font-size:10px">${esc(p.pos)}</span></div>`).join('')}</div>
          </div></div>` : '';

    const dynHeadline = m.probs.pH >= 0.58
      ? `AI projects ${m.home.name} as a clear home favorite (${fmtPct(m.probs.pH, 1)})`
      : m.probs.pA >= 0.54
        ? `AI favors ${m.away.name} on the road (${fmtPct(m.probs.pA, 1)})`
        : m.probs.pH - m.probs.pA >= 0.08
          ? `Slight home edge to ${m.home.name} (${fmtPct(m.probs.pH, 1)} vs ${fmtPct(m.probs.pA, 1)})`
          : m.probs.pA - m.probs.pH >= 0.08
            ? `Slight away lean to ${m.away.name} (${fmtPct(m.probs.pA, 1)} vs ${fmtPct(m.probs.pH, 1)})`
            : `Tightly balanced contest — ${m.home.code} ${fmtPct(m.probs.pH, 1)} / Draw ${fmtPct(m.probs.pD, 1)} / ${m.away.code} ${fmtPct(m.probs.pA, 1)}`;
    const tblNote = (hyd.home.standings && hyd.away.standings)
      ? ` In the live table, ${m.home.name} sit #${hyd.home.standings.rank} (${hyd.home.standings.pts} pts, ${hyd.home.standings.gf}:${hyd.home.standings.ga} GD) vs ${m.away.name} #${hyd.away.standings.rank} (${hyd.away.standings.pts} pts, ${hyd.away.standings.gf}:${hyd.away.standings.ga} GD).`
      : '';
    const mktNote = S.odds.isLive
      ? ` Market blend is set to ${Math.round(S.weights.marketBlend*100)}% against live ${S.odds.provider} odds (${fOdd(S.odds.h)} / ${fOdd(S.odds.d)} / ${fOdd(S.odds.a)}).`
      : '';
    const dynSummary = `Our live 12-factor Dixon-Coles bivariate Poisson + Elo model projects ${m.home.name} at ${m.lamH.toFixed(2)} xG vs ${m.away.name} at ${m.lamA.toFixed(2)} xG (${m.totalXg.toFixed(2)} total goals), yielding ${fmtPct(m.probs.pH, 1)} Home / ${fmtPct(m.probs.pD, 1)} Draw / ${fmtPct(m.probs.pA, 1)} Away.${tblNote} Last-5 form reads ${S.home.form.join('')} for ${m.home.code} vs ${S.away.form.join('')} for ${m.away.code}.${mktNote}`;

    subHtml = `
      <div class="ai-report-card">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:10px">
          <div>
            <div class="pill-badge emerald" style="margin-bottom:6px">🤖 PitchIQ AI Scouting Report</div>
            <div style="font-size:15.5px;font-weight:800;line-height:1.25">${esc(dynHeadline)}</div>
          </div>
          <div class="ai-grade-circle ${grade}">
            <span style="font-size:18px">${grade}</span>
            <span style="font-size:8.5px;opacity:0.8">GRADE</span>
          </div>
        </div>
        <p style="font-size:12.5px;color:var(--text-2);margin:0 0 11px;line-height:1.5">${esc(dynSummary)}</p>
        <div class="grid-4" style="margin-bottom:10px">
          <div class="kpi-box"><span class="k-lbl">AI Primary Lean</span><span class="k-val" style="font-size:13px;color:var(--home-bright)">${esc(aiVerdict)}</span><span class="k-sub mono">${fmtPct(aiVerdictP,1)} · Fair ${fOdd(1/Math.max(aiVerdictP,0.01))}</span></div>
          <div class="kpi-box"><span class="k-lbl">Goals O/U 2.5</span><span class="k-val" style="font-size:13px">${m.overProbs[2.5]>=0.5?'Over 2.5':'Under 2.5'}</span><span class="k-sub mono">${fmtPct(Math.max(m.overProbs[2.5],1-m.overProbs[2.5]),1)} · ${m.totalXg.toFixed(2)} xG</span></div>
          <div class="kpi-box"><span class="k-lbl">BTTS Lean</span><span class="k-val" style="font-size:13px">${m.bttsYes>=0.5?'Yes':'No'}</span><span class="k-sub mono">${fmtPct(Math.max(m.bttsYes,m.bttsNo),1)}</span></div>
          <div class="kpi-box"><span class="k-lbl">Props (C / YC)</span><span class="k-val" style="font-size:13px">${m.props.expCorners.toFixed(1)} / ${m.props.expYellows.toFixed(1)}</span><span class="k-sub mono">Red ${fmtPct(m.props.redCardProb,0)} · Pen ${fmtPct(m.props.penaltyProb,0)}</span></div>
        </div>
        <div class="btn-row">
          <button class="btn sm emerald" data-action="quick-save">★ Log to Paper Journal</button>
          <button class="btn sm" data-action="match-sub" data-v="factors">Tune 12 Factors →</button>
          <button class="btn sm sky" data-action="match-sub" data-v="share">Generate Share Card</button>
        </div>
      </div>

      <!-- Interactive AI Match Chat -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Ask PitchIQ AI Analyst ${app.openAiKey ? '<span class="pill-badge violet">OpenAI + Quant</span>' : '<span class="pill-badge emerald">Live Quant AI</span>'}</div>
            <div class="card-sub">Answers reflect your live 12-factor probabilities &amp; fetched stats</div>
          </div>
        </div>
        <div class="chat-box" id="ai-chat-box">
          ${app.chatMessages.map(msg => `<div class="chat-msg ${msg.role}">${mdSafe(msg.text)}</div>`).join('')}
        </div>
        <div class="scroll-pills" style="margin-bottom:7px">
          <button class="pill-btn" data-action="ai-q" data-q="Why does the AI favor this pick?">Why this pick?</button>
          <button class="pill-btn" data-action="ai-q" data-q="Analyze Over/Under 2.5 goals, BTTS & exact score">Goals &amp; BTTS?</button>
          <button class="pill-btn" data-action="ai-q" data-q="What are the upset risks & dangers?">Upset risks?</button>
          <button class="pill-btn" data-action="ai-q" data-q="Compare form, fatigue, rest days and weather">Fatigue &amp; weather</button>
          <button class="pill-btn" data-action="ai-q" data-q="Forecast corners, yellow cards, red card and penalty">Corners &amp; cards</button>
          <button class="pill-btn" data-action="ai-q" data-q="Is there positive value (EV) vs bookmaker odds?">Value / Odds?</button>
          <button class="pill-btn" data-action="ai-q" data-q="Write a 30-second TikTok preview script">TikTok script</button>
        </div>
        <div class="chat-input-row">
          <input type="text" id="ai-chat-inp" class="input" placeholder="Ask anything about ${esc(m.home.code)} vs ${esc(m.away.code)}...">
          <button class="btn emerald" data-action="ai-send" ${app.chatSending?'disabled':''}>${app.chatSending?'...':'Ask'}</button>
        </div>
      </div>

      ${liveBoxHtml}

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">Evidence, Drivers &amp; Risk Audit</div></div>
          ${dynInsights}${strengths}${risks}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">6-Axis Tactical Radar</div><span class="card-sub">0–100 index</span></div>
          ${renderRadarSVG(m)}
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">${esc(m.home.name)} — Last 5</div><span class="card-sub mono">Rest: ${S.home.fat.restDays}d</span></div>
          ${l5Block(m.home.name, hyd.home.lastFive, 'var(--home-bright)')}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">${esc(m.away.name)} — Last 5</div><span class="card-sub mono">Rest: ${S.away.fat.restDays}d</span></div>
          ${l5Block(m.away.name, hyd.away.lastFive, 'var(--away-bright)')}
        </div>
      </div>

      ${lineupsHtml}

      ${renderFootballFuelCard(m, hyd)}

      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">Goal Distribution (%)</div></div>
          ${renderGoalDistSVG(m)}
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">Monte Carlo Match Simulator</div></div>
          <div class="btn-row">
            <button class="btn sm emerald" data-action="sim-10k">Run 10,000 Sims</button>
            <button class="btn sm sky" data-action="sim-single">Play 1 Live Match (90')</button>
          </div>
          <div class="grid-3" style="margin-top:9px">
            <div class="kpi-box"><span class="k-lbl">Sim ${esc(m.home.code)}</span><span class="k-val" style="color:var(--home-bright)">${fmtPct(mc.pH,1)}</span></div>
            <div class="kpi-box"><span class="k-lbl">Sim Draw</span><span class="k-val" style="color:#fbbf24">${fmtPct(mc.pD,1)}</span></div>
            <div class="kpi-box"><span class="k-lbl">Sim ${esc(m.away.code)}</span><span class="k-val" style="color:var(--away-bright)">${fmtPct(mc.pA,1)}</span></div>
          </div>
          <div id="single-sim-slot"></div>
        </div>
      </div>`;
  } else if (app.matchSubTab === 'factors') {
    const presetBtns = Object.entries(WEIGHT_PRESETS).map(([k, p]) => `<button class="pill-btn ${S.weightPreset===k?'active':''}" data-action="set-wpreset" data-id="${k}">${esc(p.label)}</button>`).join('');
    const cats = [['all','All (12)'],['stats','Stats & Form'],['squad','Squad & Tactics'],['cond','Conditions'],['ctx','Context & Odds']];
    const vis = app.factorFilter === 'all' ? FACTOR_META : FACTOR_META.filter(f => f.cat === app.factorFilter);
    subHtml = `
      <div class="card card-tight">
        <div class="card-header" style="margin-bottom:6px">
          <div class="card-title">Model Weight Profile</div>
          <div style="display:flex;gap:5px"><button class="btn sm" data-action="expand-all">Expand All</button><button class="btn sm" data-action="collapse-all">Collapse</button></div>
        </div>
        <div class="scroll-pills">${presetBtns}</div>
        <div class="scroll-pills" style="margin-bottom:0">${cats.map(([k,l])=>`<button class="pill-btn ${app.factorFilter===k?'active':''}" data-action="set-ffilter" data-id="${k}">${l}</button>`).join('')}</div>
      </div>
      ${vis.map(fm => {
        const imp = m.impacts.find(x => x.id === fm.id) || { dpNet: 0 };
        const a = Math.abs(imp.dpNet);
        const cls = a < 0.35 ? 'n' : imp.dpNet > 0 ? 'h' : 'a';
        const lbl = a < 0.35 ? 'EVEN' : `${imp.dpNet > 0 ? m.home.code : m.away.code} +${a.toFixed(1)}%`;
        return `<div class="factor-card ${app.openFactors[fm.id]?'open':''}" data-factor="${fm.id}">
          <button class="factor-head" data-action="toggle-factor" data-id="${fm.id}">
            <div class="factor-head-left"><div class="factor-num">${fm.num}</div><div><div class="factor-name">${esc(fm.name)}</div><div class="factor-desc">${esc(fm.desc)}</div></div></div>
            <div class="factor-head-right"><span class="delta-badge ${cls}" data-delta-for="${fm.id}">${lbl}</span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"/></svg></div>
          </button>
          <div class="factor-body">${buildFactorBody(fm.id)}</div>
        </div>`;
      }).join('')}`;
  } else if (app.matchSubTab === 'markets') {
    subHtml = renderFootballSportyBetMarkets(m, S, hyd);
  } else if (app.matchSubTab === 'value') {
    const vig = m.mkt1X2 ? `${m.mkt1X2.overround.toFixed(2)}%` : '—';
    subHtml = `
      <div class="card">
        <div class="card-header">
          <div><div class="card-title">Sportsbook Odds &amp; Vig Remover</div><div class="card-sub">Source: ${esc(S.odds.provider)} ${S.odds.isLive?'(live)': '(editable placeholder)'}</div></div>
          <span class="pill-badge amber">Vig: ${vig}</span>
        </div>
        <div class="grid-3" style="margin-bottom:8px">
          <div><div class="field-label">${esc(m.home.code)} (1)</div><input type="number" step="0.01" class="input mono" data-odd="h" value="${S.odds.h}"></div>
          <div><div class="field-label">Draw (X)</div><input type="number" step="0.01" class="input mono" data-odd="d" value="${S.odds.d}"></div>
          <div><div class="field-label">${esc(m.away.code)} (2)</div><input type="number" step="0.01" class="input mono" data-odd="a" value="${S.odds.a}"></div>
        </div>
        <div class="grid-4">
          <div><div class="field-label">Over 2.5</div><input type="number" step="0.01" class="input mono" data-odd="o25" value="${S.odds.o25}"></div>
          <div><div class="field-label">Under 2.5</div><input type="number" step="0.01" class="input mono" data-odd="u25" value="${S.odds.u25}"></div>
          <div><div class="field-label">BTTS Yes</div><input type="number" step="0.01" class="input mono" data-odd="bttsY" value="${S.odds.bttsY}"></div>
          <div><div class="field-label">BTTS No</div><input type="number" step="0.01" class="input mono" data-odd="bttsN" value="${S.odds.bttsN}"></div>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">EV% Scanner &amp; Fractional Kelly Paper Stake</div><span class="card-sub">Bank: ${fmtMoney(app.bankroll)} (${app.kellyMult}× Kelly, 5% cap)</span></div>
        <div class="tbl-wrap"><table class="data-tbl">
          <thead><tr><th>Market</th><th class="num">AI %</th><th class="num">Fair</th><th class="num">Book</th><th class="num">Edge</th><th class="num">EV %</th><th class="num">Paper Stake</th></tr></thead>
          <tbody>${m.valueRows.map(r => { const vt = volatilityTier(r.modelP); return `<tr>
            <td><span style="font-size:10px;color:var(--text-3);display:block">${esc(r.market)} <span class="vol-pill ${vt.cls}" style="font-size:7.5px;padding:1px 4px">${vt.cls.toUpperCase()}</span></span><strong>${esc(r.selection)}</strong></td>
            <td class="num">${fmtPct(r.modelP,1)}</td><td class="num">${fOdd(r.fairOdds)}</td><td class="num">${fOdd(r.bookOdds)}</td>
            <td class="num">${r.edgePct>=0?'+':''}${r.edgePct.toFixed(1)}%</td>
            <td class="num"><span class="ev-pill ${r.evPct>=2?'pos':r.evPct<=-2?'neg':'flat'}">${r.evPct>=0?'+':''}${r.evPct.toFixed(1)}%</span></td>
            <td class="num">${r.qKelly>0.05?`${r.qKelly.toFixed(1)}% (${fmtMoney((r.qKelly/100)*app.bankroll)})`:'—'}</td>
          </tr>`; }).join('')}</tbody>
        </table></div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">12-Aspect Factor Impact Attribution</div></div>
        ${renderWaterfallSVG(m)}
      </div>`;
  } else if (app.matchSubTab === 'share') {
    subHtml = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div class="card-title">Social Post &amp; TikTok Script</div></div>
          <div class="scroll-pills">
            <button class="pill-btn ${app.captionStyle==='whatsapp'?'active':''}" data-action="cap-style" data-id="whatsapp">WhatsApp / FB</button>
            <button class="pill-btn ${app.captionStyle==='tiktok'?'active':''}" data-action="cap-style" data-id="tiktok">TikTok 30s</button>
            <button class="pill-btn ${app.captionStyle==='thread'?'active':''}" data-action="cap-style" data-id="thread">Full Thread</button>
          </div>
          <textarea class="input" id="cap-text" rows="12" style="font-size:12px">${esc(buildCaptionText(m, app.captionStyle))}</textarea>
          <button class="btn emerald full" style="margin-top:8px" data-action="copy-cap">Copy Preview Text</button>
        </div>
        <div class="card">
          <div class="card-header"><div class="card-title">HD Poster Card (1080×1350 PNG)</div></div>
          <img id="poster-img" class="poster-img" alt="Match preview card">
          <button class="btn sky full" style="margin-top:10px" data-action="dl-poster">Download PNG Card</button>
        </div>
      </div>`;
  }

  root.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap">
      <button class="btn sm" data-tab="fixtures">← All Fixtures</button>
      <div style="display:flex;gap:6px">
        <button class="btn sm" data-action="open-rename">✎ Rename</button>
        <button class="btn sm" data-action="swap-match">⇄ Swap</button>
      </div>
    </div>

    <div class="hydrate-strip">${badgesHtml}</div>

    <div class="hero-card">
      <svg class="hero-pitch-bg" viewBox="0 0 600 260" preserveAspectRatio="xMidYMid slice" fill="none">
        <rect x="20" y="16" width="560" height="228" stroke="#fff" stroke-width="2"/><line x1="300" y1="16" x2="300" y2="244" stroke="#fff" stroke-width="2"/><circle cx="300" cy="130" r="52" stroke="#fff" stroke-width="2"/>
      </svg>
      <div class="hero-meta">
        <span class="pill-badge">${esc(m.league.name)}</span>
        ${liveScoreChip}
        <span class="pill-badge ${confTone}">Clarity ${m.confidenceScore}/100</span>
      </div>
      <div class="hero-duel">
        <div class="team-side">
          ${logoImg(m.home.logo, m.home, 54, 'hero-crest-img')}
          <div class="team-name">${esc(m.home.name)}</div>
          <div class="team-sub">${esc(m.home.tag)}</div>
          <div class="form-dots">${formDots(m.home.form)}</div>
        </div>
        <div class="hero-center">
          <div class="xg-label">AI Model xG</div>
          <div class="xg-score"><span class="h" id="hero-xgh">${m.lamH.toFixed(2)}</span><span class="sep">:</span><span class="a" id="hero-xga">${m.lamA.toFixed(2)}</span></div>
          <div class="top-score-chip mono">Top: ${topS.h}–${topS.a} (${fmtPct(topS.p,1)})</div>
        </div>
        <div class="team-side">
          ${logoImg(m.away.logo, m.away, 54, 'hero-crest-img')}
          <div class="team-name">${esc(m.away.name)}</div>
          <div class="team-sub">${esc(m.away.tag)}</div>
          <div class="form-dots">${formDots(m.away.form)}</div>
        </div>
      </div>
      ${wxLine ? `<div style="position:relative;text-align:center;font-size:11px;color:var(--text-3);margin-bottom:10px">${wxLine}</div>` : ''}
      <div class="prob-bar">
        <div class="prob-seg h" id="hero-bar-h" style="width:${(m.probs.pH*100).toFixed(1)}%"></div>
        <div class="prob-seg d" id="hero-bar-d" style="width:${(m.probs.pD*100).toFixed(1)}%"></div>
        <div class="prob-seg a" id="hero-bar-a" style="width:${(m.probs.pA*100).toFixed(1)}%"></div>
      </div>
      <div class="prob-cards">
        <div class="p-box h ${fav==='h'?'fav':''}"><div class="lbl">${esc(m.home.code)} (1)</div><div class="val" id="hero-ph">${fmtPct(m.probs.pH,1)}</div><div class="odds" id="hero-oh">Fair ${fOdd(1/m.probs.pH)}</div><div class="ci">CI ${Math.round(mc.ciH[0]*100)}–${Math.round(mc.ciH[1]*100)}%</div></div>
        <div class="p-box d ${fav==='d'?'fav':''}"><div class="lbl">Draw (X)</div><div class="val" id="hero-pd">${fmtPct(m.probs.pD,1)}</div><div class="odds" id="hero-od">Fair ${fOdd(1/m.probs.pD)}</div><div class="ci">CI ${Math.round(mc.ciD[0]*100)}–${Math.round(mc.ciD[1]*100)}%</div></div>
        <div class="p-box a ${fav==='a'?'fav':''}"><div class="lbl">${esc(m.away.code)} (2)</div><div class="val" id="hero-pa">${fmtPct(m.probs.pA,1)}</div><div class="odds" id="hero-oa">Fair ${fOdd(1/m.probs.pA)}</div><div class="ci">CI ${Math.round(mc.ciA[0]*100)}–${Math.round(mc.ciA[1]*100)}%</div></div>
      </div>
    </div>

    <div class="subtabs">
      <button class="pill-btn ${app.matchSubTab==='report'?'active':''}" data-action="match-sub" data-v="report">🤖 AI Report &amp; Chat</button>
      <button class="pill-btn ${app.matchSubTab==='factors'?'active':''}" data-action="match-sub" data-v="factors">⚙ 12 Factors</button>
      <button class="pill-btn ${app.matchSubTab==='markets'?'active':''}" data-action="match-sub" data-v="markets">📊 SportyBet Markets</button>
      <button class="pill-btn ${app.matchSubTab==='value'?'active':''}" data-action="match-sub" data-v="value">📈 Value EV &amp; Impact</button>
      <button class="pill-btn ${app.matchSubTab==='share'?'active':''}" data-action="match-sub" data-v="share">↗ Share Card</button>
    </div>

    ${subHtml}
  `;

  // Bind match sub-tab dynamic listeners
  if (app.matchSubTab === 'report') {
    const cb = document.getElementById('ai-chat-box');
    if (cb) cb.scrollTop = cb.scrollHeight;
    const ci = document.getElementById('ai-chat-inp');
    if (ci) ci.addEventListener('keydown', e => { if (e.key === 'Enter') sendAiChat(ci.value); });
  } else if (app.matchSubTab === 'factors') {
    root.querySelectorAll('input[type="range"][data-bind]').forEach(inp => {
      inp.addEventListener('input', e => {
        const p = e.target.dataset.bind, v = parseFloat(e.target.value);
        setByPath(app.mState, p, v);
        const lb = root.querySelector(`[data-val-for="${p}"]`);
        if (lb) lb.textContent = fmtSliderVal(p, v);
        recomputeMatch(false);
        updateHeroNumbersLive();
      });
      inp.addEventListener('change', () => { app.mMC = runMonteCarlo(app.mModel, 4000); });
    });
    root.querySelectorAll('select[data-bind-sel]').forEach(sel => {
      sel.addEventListener('change', e => { setByPath(app.mState, e.target.dataset.bindSel, e.target.value); recomputeMatch(true); renderMatch(); });
    });
    root.querySelectorAll('input[type="number"][data-bind-num]').forEach(inp => {
      inp.addEventListener('input', e => { const v = parseFloat(e.target.value); if (isFinite(v) && v > 1.01) { setByPath(app.mState, e.target.dataset.bindNum, v); recomputeMatch(false); updateHeroNumbersLive(); } });
    });
  } else if (app.matchSubTab === 'markets') {
    const rom = document.getElementById('rom-min-sl');
    if (rom) rom.addEventListener('change', e => { app.romMin = parseInt(e.target.value, 10) || 0; renderMatch(); });
    const sq = document.getElementById('sgb-quote-inp');
    if (sq) sq.addEventListener('change', e => { app.sgbQuote = e.target.value; renderMatch(); });
    const so = document.getElementById('sel-score-odds');
    if (so) so.addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      if (isFinite(v) && v > 1.01) {
        app.selectedScore.bookOdds = v;
        const ev = (app.mModel.mat[app.selectedScore.h][app.selectedScore.a] * v - 1) * 100;
        const b = document.getElementById('sel-score-ev');
        b.className = `ev-pill ${ev>1?'pos':ev<-1?'neg':'flat'}`;
        b.textContent = `${ev>=0?'+':''}${ev.toFixed(1)}% EV`;
      }
    });
  } else if (app.matchSubTab === 'value') {
    root.querySelectorAll('input[data-odd]').forEach(inp => {
      inp.addEventListener('change', e => {
        const v = parseFloat(e.target.value);
        if (isFinite(v) && v > 1.01) { app.mState.odds[e.target.dataset.odd] = v; recomputeMatch(false); renderMatch(); }
      });
    });
  } else if (app.matchSubTab === 'share') {
    try {
      const url = generatePosterDataURL(m, mc);
      const im = document.getElementById('poster-img');
      if (im) im.src = url;
    } catch (e) {}
  }
}

async function sendAiChat(question) {
  const q = (question || '').trim();
  if (!q || app.chatSending || !app.mModel) return;
  app.chatMessages.push({ role: 'user', text: q });
  app.chatSending = true;
  renderMatch();
  const m = app.mModel, S = app.mState;
  const bestEv = [...m.valueRows].sort((a, b) => b.evPct - a.evPct)[0];
  const ctx = {
    homeName: m.home.name, awayName: m.away.name, homeCode: m.home.code, awayCode: m.away.code,
    league: m.league.name, pH: m.probs.pH, pD: m.probs.pD, pA: m.probs.pA,
    xgH: m.lamH, xgA: m.lamA, o25: m.overProbs[2.5], btts: m.bttsYes,
    topScore: `${m.scorelines[0].h}-${m.scorelines[0].a}`, topScoreP: m.scorelines[0].p,
    confidence: m.confidenceScore, expCorners: m.props.expCorners, expYellows: m.props.expYellows,
    redCardProb: m.props.redCardProb, penaltyProb: m.props.penaltyProb,
    restH: S.home.fat.restDays, restA: S.away.fat.restDays,
    weatherLabel: (WEATHER_PROFILES[S.ctx.weather] || {}).label || 'Clear',
    tempC: S.ctx.tempC, windKmh: S.ctx.windKmh, lineupsConfirmed: S.ctx.lineupsConfirmed,
    formH: S.home.form.join(''), formA: S.away.form.join(''),
    topImpacts: [...m.impacts].sort((a, b) => Math.abs(b.dpNet) - Math.abs(a.dpNet)).slice(0, 4).map(x => ({ name: x.name, dpNet: Number(x.dpNet.toFixed(1)) })),
    bestEv: bestEv ? { selection: bestEv.selection, odds: bestEv.bookOdds, fairOdds: Number(bestEv.fairOdds.toFixed(2)), evPct: Number(bestEv.evPct.toFixed(1)) } : null
  };
  try {
    const hdrs = app.openAiKey ? { 'X-OpenAI-Key': app.openAiKey } : {};
    const res = await apiSend('/api/ai-chat', 'POST', { question: q, context: ctx }, hdrs);
    app.chatMessages.push({ role: 'ai', text: res.reply });
  } catch (err) {
    app.chatMessages.push({ role: 'ai', text: 'Could not reach AI endpoint: ' + err.message });
  } finally {
    app.chatSending = false;
    renderMatch();
  }
}

function playSingleSim() {
  clearInterval(singleSimTimer);
  const slot = document.getElementById('single-sim-slot');
  if (!slot || !app.mModel) return;
  const m = app.mModel;
  const res = simulateSingleMatch(m);
  slot.innerHTML = `<div class="sim-box">
    <div class="sim-scoreboard"><div style="font-size:12px;font-weight:800;color:var(--home-bright)">${esc(m.home.code)}</div><div><div class="sim-score" id="sim-sc">0 – 0</div><div class="mono" style="font-size:10px;color:var(--home-bright)" id="sim-clk">0'</div></div><div style="font-size:12px;font-weight:800;color:var(--away-bright)">${esc(m.away.code)}</div></div>
    <div class="sim-timeline"><div class="sim-progress" id="sim-prog"></div></div>
    <div class="sim-events" id="sim-evs"></div>
  </div>`;
  let min = 0, gh = 0, ga = 0, idx = 0;
  singleSimTimer = setInterval(() => {
    min = Math.min(92, min + 2);
    const sc = document.getElementById('sim-sc');
    if (!sc) { clearInterval(singleSimTimer); return; }
    const box = document.getElementById('sim-evs');
    while (idx < res.events.length && res.events[idx].min <= min) {
      const ev = res.events[idx++];
      if (ev.type === 'goal-h') gh++;
      if (ev.type === 'goal-a') ga++;
      const d = document.createElement('div');
      d.className = `sim-ev ${ev.type}`;
      d.innerHTML = `<span class="mono" style="font-weight:800;color:var(--text-3);min-width:26px">${ev.min}'</span><span>${esc(ev.text)}</span>`;
      box.prepend(d);
    }
    sc.textContent = `${gh} – ${ga}`;
    document.getElementById('sim-prog').style.width = `${(min/92)*100}%`;
    document.getElementById('sim-clk').textContent = min >= 92 ? 'FULL TIME' : `${min}'`;
    if (min >= 92) { clearInterval(singleSimTimer); if (!res.events.length) box.innerHTML = `<div class="sim-ev"><span class="mono">FT</span><span>0–0 stalemate</span></div>`; }
  }, 40);
}

// ── TAB 4: 245+ LEAGUES & LIVE STANDINGS ─────────────────────────────────────
function renderLeagues() {
  if (app.sport === 'basketball') { renderBballLeagues(); return; }
  const root = document.getElementById('tab-leagues');
  if (app.activeLeagueSlug) {
    const info = app.leaguesCatalog.find(x => x.slug === app.activeLeagueSlug) || { name: app.activeLeagueSlug, region: '', slug: app.activeLeagueSlug };
    let body = '';
    if (app.lgDetailLoading) {
      body = `<div class="skel"></div><div class="skel"></div><div class="skel"></div>`;
    } else if (app.activeLeagueView === 'fixtures') {
      const fxs = (app.activeLeagueFx && app.activeLeagueFx.fixtures) || [];
      body = `<div class="league-group">
        <div class="league-group-head"><div class="lg-name">Fixtures (−4d to +21d) · ${fxs.length} found</div></div>
        ${fxs.length ? fxs.map(e => renderFixtureCardHTML(e, { showDate: true })).join('') : `<div style="padding:24px;text-align:center;color:var(--text-3)">No scheduled matches in the next 3 weeks (off-season or break).</div>`}
      </div>`;
    } else {
      const groups = (app.activeLeagueSt && app.activeLeagueSt.groups) || [];
      body = groups.length ? groups.map(g => `
        <div class="card">
          <div class="card-header"><div class="card-title">${esc(g.name)}</div><span class="card-sub">Live Table + AI Elo Est.</span></div>
          <div class="tbl-wrap"><table class="data-tbl">
            <thead><tr><th>#</th><th>Club</th><th class="num">P</th><th class="num">W-D-L</th><th class="num">GF:GA</th><th class="num">GD</th><th class="num">Pts</th><th class="num">AI Elo</th></tr></thead>
            <tbody>${g.rows.map(r => `<tr>
              <td class="mono" style="font-weight:800;${r.noteColor?`border-left:3px solid ${esc(r.noteColor)};padding-left:6px`:''}">${r.rank}</td>
              <td><div style="display:flex;align-items:center;gap:6px">${logoImg(r.logo,{code:r.abbr,c1:'#10b981',c2:'#0f172a'},18)}<strong>${esc(r.name)}</strong></div></td>
              <td class="num">${r.gp}</td>
              <td class="num">${r.w}-${r.d}-${r.l}</td>
              <td class="num">${r.gf}:${r.ga}</td>
              <td class="num" style="color:${r.gd>0?'var(--home-bright)':r.gd<0?'#fb7185':'var(--text-3)'}">${r.gd>0?'+':''}${r.gd}</td>
              <td class="num" style="font-weight:900">${r.pts}</td>
              <td class="num" style="color:var(--away-bright)">${r.eloEst}</td>
            </tr>`).join('')}</tbody>
          </table></div>
        </div>`).join('') : `<div class="card" style="text-align:center;padding:24px;color:var(--text-3)">Standings table not published for this knockout/cup competition.</div>`;
    }

    root.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
        <button class="btn sm" data-action="close-league">← All ${app.leaguesCatalog.length} Leagues</button>
        <span class="pill-badge">${esc(info.region || 'Global')}</span>
      </div>
      <div class="card card-tight" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:10px">
          ${info.logo ? `<img class="lg-logo" style="width:32px;height:32px" src="${esc(info.logo)}" alt="" onerror="this.style.display='none'">` : ''}
          <div><div style="font-size:16px;font-weight:800">${esc(info.name)}</div><div style="font-size:11px;color:var(--text-3)" class="mono">${esc(info.slug)}</div></div>
        </div>
        <div style="display:flex;gap:6px">
          <button class="pill-btn ${app.activeLeagueView==='fixtures'?'active':''}" data-action="lg-view" data-v="fixtures">Fixtures &amp; AI</button>
          <button class="pill-btn ${app.activeLeagueView==='standings'?'active':''}" data-action="lg-view" data-v="standings">Live Table</button>
        </div>
      </div>
      ${body}`;
    return;
  }

  const featuredSlugs = ['uefa.champions','eng.1','esp.1','ita.1','ger.1','fra.1','zam.1','caf.champions','rsa.1','uefa.europa','ksa.1','usa.1','bra.1','eng.2','ned.1','por.1'];
  const q = app.lgSearch.trim().toLowerCase();
  const filtered = app.leaguesCatalog.filter(l => {
    if (app.lgRegion === 'Cups' && !l.isTournament) return false;
    else if (app.lgRegion !== 'All' && app.lgRegion !== 'Cups' && l.region !== app.lgRegion) return false;
    if (q && !`${l.name} ${l.slug} ${l.region}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const regions = ['All', 'Europe', 'Africa', 'Americas', 'Asia & Oceania', 'International', 'Cups'];
  root.innerHTML = `
    <div class="card card-tight">
      <div class="card-header" style="margin-bottom:7px">
        <div class="card-title">Global Leagues &amp; Competitions Directory</div>
        <span class="pill-badge emerald">${app.leaguesCatalog.length} Live</span>
      </div>
      <div class="search-wrap">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="search" id="lg-search" class="input" placeholder="Search 245+ competitions (Zambia, Champions, FA Cup, Brazil)..." value="${esc(app.lgSearch)}">
      </div>
      <div class="scroll-pills" style="margin-bottom:6px">
        ${regions.map(r => `<button class="pill-btn ${app.lgRegion===r?'active':''}" data-action="lg-region" data-v="${r}">${r}</button>`).join('')}
      </div>
      <div style="font-size:10.5px;color:var(--text-3);margin-bottom:5px;font-weight:700;text-transform:uppercase">Quick Jump</div>
      <div class="scroll-pills" style="margin-bottom:0">
        ${featuredSlugs.map(sl => {
          const item = app.leaguesCatalog.find(x => x.slug === sl);
          return item ? `<button class="pill-btn" data-action="open-league" data-slug="${esc(sl)}">${esc(item.shortName || item.name)}</button>` : '';
        }).join('')}
      </div>
    </div>
    <div class="league-dir-grid">
      ${filtered.map(l => `
        <button class="ldir-item" data-action="open-league" data-slug="${esc(l.slug)}">
          <div style="display:flex;align-items:center;gap:9px;min-width:0">
            ${l.logo && l.logo.startsWith('https://') ? `<img class="lg-logo" style="width:24px;height:24px" src="${esc(l.logo)}" alt="" loading="lazy" onerror="this.style.display='none'">` : `<span style="width:24px;height:24px;border-radius:6px;background:var(--card-2);display:grid;place-items:center;font-size:11px">⚽</span>`}
            <div style="min-width:0">
              <div style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(l.name)}</div>
              <div style="font-size:10px;color:var(--text-3)">${esc(l.region)}${l.isTournament?' · Cup/Tournament':''}</div>
            </div>
          </div>
          <span style="color:var(--text-3);font-size:12px">→</span>
        </button>`).join('')}
    </div>`;

  const lsi = document.getElementById('lg-search');
  if (lsi) lsi.addEventListener('input', e => { app.lgSearch = e.target.value; renderLeagues(); const n = document.getElementById('lg-search'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
}

// ── TAB 5: PERSISTENT SQLITE JOURNAL + AUTO-SETTLE + VARIANCE SIM ────────────
function renderJournal() {
  const root = document.getElementById('tab-journal');
  const subBar = `<div class="subtabs" style="margin-bottom:10px">
    <button class="pill-btn ${app.journalSubTab==='journal'?'active':''}" data-action="j-sub" data-v="journal">📒 Paper Journal &amp; CLV</button>
    <button class="pill-btn ${app.journalSubTab==='backtest'?'active':''}" data-action="j-sub" data-v="backtest">🧪 Out-of-Sample Backtest</button>
    <button class="pill-btn ${app.journalSubTab==='oddsapi'?'active':''}" data-action="j-sub" data-v="oddsapi">⚖ Multi-Book Odds</button>
  </div>`;

  if (app.journalSubTab === 'backtest') {
    root.innerHTML = subBar + renderBacktestPanel();
    return;
  }
  if (app.journalSubTab === 'oddsapi') {
    root.innerHTML = subBar + renderOddsApiPanel();
    return;
  }

  const shown = app.journalFilter === 'all' ? app.journal : app.journal.filter(x => (x.sport || 'football') === app.journalFilter);
  const st = computeJournalStats(shown);
  const cur = CURRENCIES[app.currency] || CURRENCIES.UNIT;
  if (!app.varSimRes) app.varSimRes = runBankrollVarianceSim({ bankroll: app.bankroll, ...app.varSimCfg });
  const hasSamples = app.journal.some(x => x.sample);
  const pendingAuto = app.journal.filter(x => !x.settled && x.eventId).length;

  // Compute Closing Line Value (CLV) across entries with closingOdds entered!
  const withClv = shown.filter(x => x.closingOdds && Number(x.closingOdds) > 1.01);
  const avgClv = withClv.length ? withClv.reduce((s, x) => s + ((Number(x.pickOdds) / Number(x.closingOdds)) - 1) * 100, 0) / withClv.length : null;
  const beatClv = withClv.filter(x => Number(x.pickOdds) > Number(x.closingOdds)).length;

  const brierTxt = st.brier === null ? '—' : st.brier.toFixed(3);
  const brierSub = st.brier === null ? '0 settled' : st.brier < 0.55 ? 'Strong (<0.55)' : st.brier < 0.62 ? 'Solid (<0.62)' : '0.667=random';

  root.innerHTML = `
    ${subBar}
    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">SQLite Paper-Trading Journal &amp; CLV Tracker</div>
          <div class="card-sub">Track beats vs closing line (CLV) · Auto-settles ⚽ &amp; 🏀 final scores</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn sm emerald" data-action="auto-settle">⟳ Auto-Settle${pendingAuto?` (${pendingAuto})`:''}</button>
          ${hasSamples ? `<button class="btn sm danger" data-action="clear-samples">Clear Samples</button>` : ''}
        </div>
      </div>
      <div class="scroll-pills" style="margin-bottom:9px">
        <button class="pill-btn ${app.journalFilter==='all'?'active':''}" data-action="j-filter" data-v="all">All Sports (${app.journal.length})</button>
        <button class="pill-btn ${app.journalFilter==='football'?'active':''}" data-action="j-filter" data-v="football">⚽ Football (${app.journal.filter(x=>(x.sport||'football')==='football').length})</button>
        <button class="pill-btn ${app.journalFilter==='basketball'?'active':''}" data-action="j-filter" data-v="basketball">🏀 Basketball (${app.journal.filter(x=>x.sport==='basketball').length})</button>
      </div>
      <div class="grid-4" style="margin-bottom:10px">
        <div class="kpi-box"><span class="k-lbl">Hit Rate</span><span class="k-val">${st.hitRate.toFixed(0)}%</span><span class="k-sub">${st.wins}W / ${st.settledCount} settled</span></div>
        <div class="kpi-box"><span class="k-lbl">Net Paper P/L</span><span class="k-val" style="color:${st.profit>=0?'var(--home-bright)':'#fb7185'}">${st.profit>=0?'+':''}${st.profit.toFixed(2)} u</span><span class="k-sub">ROI ${st.roi>=0?'+':''}${st.roi.toFixed(1)}%</span></div>
        <div class="kpi-box"><span class="k-lbl">Brier Score</span><span class="k-val">${brierTxt}</span><span class="k-sub">${brierSub}</span></div>
        <div class="kpi-box"><span class="k-lbl">Avg CLV %</span><span class="k-val" style="color:${avgClv===null?'var(--text-3)':avgClv>=0?'var(--home-bright)':'#fb7185'}">${avgClv===null?'—':`${avgClv>=0?'+':''}${avgClv.toFixed(1)}%`}</span><span class="k-sub">${withClv.length?`${beatClv}/${withClv.length} beat close`:'Enter Close odds'}</span></div>
      </div>
      ${renderJournalSparkSVG(st.curve)}
      ${hasSamples ? `<div class="hint-note" style="margin-bottom:8px">Includes <strong>6 illustrative sample entries</strong> (3W/3L). Enter final pre-kickoff odds in <strong>Close / CLV</strong> to prove whether your picks beat the closing line!</div>` : ''}
      <div class="tbl-wrap" style="margin-top:8px">
        <table class="data-tbl">
          <thead><tr><th>Fixture</th><th class="num">AI %</th><th>Pick</th><th>Close / CLV</th><th>Result</th><th></th></tr></thead>
          <tbody>
            ${shown.length ? shown.map(e => {
              const isBb = e.sport === 'basketball';
              const won = evaluatePickWon(e);
              const clv = (e.closingOdds && Number(e.closingOdds) > 1.01) ? (((Number(e.pickOdds) / Number(e.closingOdds)) - 1) * 100) : null;
              const clvCell = `<div style="display:flex;align-items:center;gap:4px">
                <input type="number" step="0.01" min="1.01" class="mini-score-input" style="width:56px" id="clv-${esc(e.id)}" value="${e.closingOdds ? Number(e.closingOdds).toFixed(2) : ''}" placeholder="1.85" data-action="clv-inp" data-id="${esc(e.id)}">
                ${clv !== null ? `<span class="ev-pill ${clv>=0.5?'pos':clv<=-0.5?'neg':'flat'}" style="font-size:9px">${clv>=0?'+':''}${clv.toFixed(1)}%</span>` : ''}
              </div>`;
              const rc = e.settled
                ? `<span class="mono" style="font-weight:800">${e.actualH}–${e.actualA}</span> <span class="ev-pill ${won?'pos':'neg'}">${won?'WON':'LOST'}</span>`
                : `<div style="display:flex;align-items:center;gap:4px"><input type="number" min="0" class="mini-score-input" id="sh-${esc(e.id)}" placeholder="H"><span>–</span><input type="number" min="0" class="mini-score-input" id="sa-${esc(e.id)}" placeholder="A"><button class="btn sm emerald" data-action="settle" data-id="${esc(e.id)}">OK</button></div>`;
              const pctCol = isBb ? `${Math.round(e.pH*100)}/${Math.round(e.pA*100)}` : `${Math.round(e.pH*100)}/${Math.round(e.pD*100)}/${Math.round(e.pA*100)}`;
              return `<tr>
                <td><strong>${isBb?'🏀':'⚽'} ${esc(e.home)} vs ${esc(e.away)}</strong><div style="font-size:10px;color:var(--text-3)">${esc(e.date)} · ${esc(e.league)}${e.sample?' · [Sample]':''}</div></td>
                <td class="num" style="font-size:11px">${pctCol}</td>
                <td><strong>${esc(e.pick)}</strong> <span class="mono" style="color:var(--text-3)">@${Number(e.pickOdds).toFixed(2)}</span></td>
                <td>${clvCell}</td>
                <td>${rc}</td>
                <td class="num"><button style="color:var(--text-3)" data-action="del-j" data-id="${esc(e.id)}">✕</button></td>
              </tr>`;
            }).join('') : `<tr><td colspan="6" style="text-align:center;color:var(--text-3);padding:18px">No logged picks in this view yet. Open any ⚽ or 🏀 game and tap <strong>Log Pick</strong>!</td></tr>`}
          </tbody>
        </table>
      </div>
      <div class="btn-row" style="margin-top:9px">
        <button class="btn sm" data-action="export-csv">Export CSV</button>
        <button class="btn sm" data-action="export-json">Export JSON</button>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div><div class="card-title">Reality Check: 200-Bet Variance Simulator</div><div class="card-sub">40 parallel Monte Carlo bankroll trajectories</div></div>
        <button class="btn sm emerald" data-action="rerun-var">Re-Roll</button>
      </div>
      <div class="scroll-pills">
        <button class="pill-btn ${app.varSimCfg.edgePct===-5?'active':''}" data-action="var-preset" data-e="-5" data-s="2">Casual (−5% vig)</button>
        <button class="pill-btn ${app.varSimCfg.edgePct===0?'active':''}" data-action="var-preset" data-e="0" data-s="2">Break-Even (0%)</button>
        <button class="pill-btn ${app.varSimCfg.edgePct===3&&app.varSimCfg.stakePct===2?'active':''}" data-action="var-preset" data-e="3" data-s="2">Sharp Pro (+3%)</button>
        <button class="pill-btn ${app.varSimCfg.stakePct===10?'active':''}" data-action="var-preset" data-e="3" data-s="10">Over-Bet (10%!)</button>
      </div>
      ${renderVarianceSVG(app.varSimRes, app.bankroll, cur)}
      <div class="grid-4" style="margin-top:8px">
        <div class="kpi-box"><span class="k-lbl">In Profit</span><span class="k-val" style="color:${app.varSimRes.profitPct>=50?'var(--home-bright)':'#fb7185'}">${app.varSimRes.profitPct.toFixed(0)}%</span></div>
        <div class="kpi-box"><span class="k-lbl">Median End</span><span class="k-val">${fmtMoney(app.varSimRes.medianEnd)}</span></div>
        <div class="kpi-box"><span class="k-lbl">Avg Drawdown</span><span class="k-val" style="color:#fbbf24">-${app.varSimRes.avgMaxDD.toFixed(0)}%</span></div>
        <div class="kpi-box"><span class="k-lbl">Ruined / Streak</span><span class="k-val" style="color:#fb7185">${app.varSimRes.bustPct.toFixed(0)}% / ${app.varSimRes.worstLoseStreak}L</span></div>
      </div>
    </div>`;

  // Bind inline CLV closing-odds inputs
  root.querySelectorAll('input[data-action="clv-inp"]').forEach(inp => {
    inp.addEventListener('change', async e => {
      const id = e.target.dataset.id;
      const raw = e.target.value.trim();
      const val = raw === '' ? null : parseFloat(raw);
      if (val !== null && (!isFinite(val) || val < 1.01)) { showToast('Enter valid decimal closing odds (≥1.01)'); return; }
      try {
        const res = await apiSend(`/api/journal/${encodeURIComponent(id)}`, 'PATCH', { closingOdds: val });
        app.journal = res.entries || [];
        renderJournal();
        showToast(val ? `Saved closing odds @${val.toFixed(2)} — CLV updated!` : 'Cleared closing odds');
      } catch (err) { showToast('CLV update failed: ' + err.message); }
    });
  });
}

// ── Modals ───────────────────────────────────────────────────────────────────
function openModal(html) {
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-backdrop').classList.add('open');
}
function closeModal() { document.getElementById('modal-backdrop').classList.remove('open'); }

function openSettingsModal() {
  openModal(`
    <div class="card-header" style="margin-bottom:10px">
      <div class="card-title">Settings, API Keys &amp; 24/7 Deploy</div>
      <button class="icon-btn" data-action="close-modal">✕</button>
    </div>
    <div class="side-panel neutral" style="margin-bottom:10px">
      <div class="side-panel-title">Preferences</div>
      <div class="grid-2" style="gap:8px">
        <div><div class="field-label">Odds Format</div><select class="input" id="s-ofmt"><option value="decimal" ${app.oddsFormat==='decimal'?'selected':''}>Decimal (2.15)</option><option value="fractional" ${app.oddsFormat==='fractional'?'selected':''}>Fractional (23/20)</option><option value="american" ${app.oddsFormat==='american'?'selected':''}>American (+115)</option></select></div>
        <div><div class="field-label">Currency</div><select class="input" id="s-cur">${Object.entries(CURRENCIES).map(([k,v])=>`<option value="${k}" ${app.currency===k?'selected':''}>${esc(v.label)}</option>`).join('')}</select></div>
        <div><div class="field-label">Paper Bankroll</div><input type="number" class="input mono" id="s-bank" value="${app.bankroll}"></div>
        <div><div class="field-label">Kelly Fraction</div><select class="input" id="s-kel"><option value="0.125" ${app.kellyMult===0.125?'selected':''}>1/8 Kelly</option><option value="0.25" ${app.kellyMult===0.25?'selected':''}>1/4 Kelly</option><option value="0.5" ${app.kellyMult===0.5?'selected':''}>1/2 Kelly</option></select></div>
      </div>
    </div>
    <div class="side-panel home" style="margin-bottom:10px">
      <div class="side-panel-title">Optional Pro API Keys (Stored Locally in Your Browser)</div>
      <div class="ctrl"><div class="field-label">OpenAI API Key (optional LLM upgrade for AI Chat)</div><input type="password" class="input mono" id="s-oai" placeholder="sk-..." value="${esc(app.openAiKey)}"></div>
      <div class="ctrl"><div class="field-label">API-Sports Key (optional — 1,100+ extra Football &amp; 400+ Basketball leagues)</div><input type="password" class="input mono" id="s-af" placeholder="Free tier: 100 calls/day at api-sports.io" value="${esc(app.apiFootballKey)}"></div>
      <div class="ctrl"><div class="field-label">The Odds API Key (optional — live multi-bookmaker odds comparison)</div><input type="password" class="input mono" id="s-oa" placeholder="Free tier: 500 calls/mo at the-odds-api.com" value="${esc(app.oddsApiKey)}"></div>
      <div style="font-size:10.5px;color:var(--text-3)">Leave blank to keep using <strong>245+ live Football leagues + NBA, EuroLeague, EuroCup, NCAA D1, G League &amp; NBL + built-in PitchIQ Quant AI</strong> 100% free!</div>
    </div>
    <div class="side-panel away" style="margin-bottom:12px">
      <div class="side-panel-title">Host Permanently Online 24/7 (Even From a Phone!)</div>
      <ol style="margin:0;padding-left:18px;font-size:11.5px;color:var(--text-2);line-height:1.5">
        <li>Download the <code>pitchiq-online/</code> folder from your workspace.</li>
        <li>Upload it to a free <strong>GitHub</strong> repository (can be done in your phone browser).</li>
        <li>Sign into <strong>Render.com</strong> (free Web Service) → connect your GitHub repo. It auto-reads <code>render.yaml</code> and runs <code>python3 server.py</code> — zero packages to install!</li>
        <li>Open your permanent <code>https://your-app.onrender.com</code> URL in Chrome/Safari → tap <strong>Add to Home Screen</strong> to install like a real app!</li>
      </ol>
    </div>
    <button class="btn emerald full" data-action="save-settings">Save Settings</button>`);
}

function openRenameModal(isNewCustom = false) {
  const isBb = app.sport === 'basketball';
  const curS = isBb ? app.bState : app.mState;
  const H = curS ? curS.home : { name: 'Team A', code: 'TMA' };
  const A = curS ? curS.away : { name: 'Team B', code: 'TMB' };
  const L = curS ? curS.leagueProfile.name : (isBb ? 'Custom Basketball' : 'Custom Football');
  openModal(`
    <div class="card-header"><div class="card-title">${isNewCustom ? `Analyze Custom ${isBb?'🏀 Basketball':'⚽ Football'} Match` : 'Rename Teams'}</div><button class="icon-btn" data-action="close-modal">✕</button></div>
    ${isNewCustom ? `<div class="ctrl"><div class="field-label">Sport</div><select class="input" id="rn-sp"><option value="football" ${!isBb?'selected':''}>⚽ Football (Dixon-Coles 12-Factor)</option><option value="basketball" ${isBb?'selected':''}>🏀 Basketball (Gaussian 12-Factor)</option></select></div>` : ''}
    <div class="ctrl"><div class="field-label">Competition Name</div><input class="input" id="rn-lg" value="${esc(isNewCustom?(isBb?'Custom Basketball League':'Custom Football League'):L)}"></div>
    <div class="grid-3" style="margin-bottom:8px">
      <div style="grid-column:span 2"><div class="field-label">Home Team</div><input class="input" id="rn-hn" value="${esc(isNewCustom?'':H.name)}" placeholder="${isBb?'e.g. Los Angeles Lakers':'e.g. Arsenal FC'}"></div>
      <div><div class="field-label">Code</div><input class="input mono" id="rn-hc" maxlength="4" value="${esc(isNewCustom?'':H.code)}" placeholder="${isBb?'LAL':'ARS'}"></div>
    </div>
    <div class="grid-3" style="margin-bottom:12px">
      <div style="grid-column:span 2"><div class="field-label">Away Team</div><input class="input" id="rn-an" value="${esc(isNewCustom?'':A.name)}" placeholder="${isBb?'e.g. Boston Celtics':'e.g. Man City'}"></div>
      <div><div class="field-label">Code</div><input class="input mono" id="rn-ac" maxlength="4" value="${esc(isNewCustom?'':A.code)}" placeholder="${isBb?'BOS':'MCI'}"></div>
    </div>
    <button class="btn emerald full" data-action="${isNewCustom?'create-custom':'apply-rename'}">${isNewCustom?'Open in Match AI →':'Update Names'}</button>`);
}

function dlBlob(content, name, mime) {
  const u = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(u); }, 250);
}

// ── Global Event Delegation ──────────────────────────────────────────────────
function setupEvents() {
  document.addEventListener('click', async e => {
    // Allow inner buttons inside .fx-card or .league-group-head to intercept first
    const actEl = e.target.closest('[data-action]');
    const tabEl = e.target.closest('[data-tab]');

    if (actEl) {
      const a = actEl.dataset.action;
      if (a === 'toggle-acca' || a === 'jump-league' || a === 'jump-bball-league') e.stopPropagation();

      if (a === 'set-sport') setSport(actEl.dataset.sport);
      else if (a === 'fx-date') loadFixtures(actEl.dataset.date);
      else if (a === 'bfx-date') loadBballFixtures(actEl.dataset.date);
      else if (a === 'bfx-status') { app.bFxStatus = actEl.dataset.v; renderBballFixtures(); }
      else if (a === 'bfx-lg') { app.bFxLeague = actEl.dataset.v; renderBballFixtures(); }
      else if (a === 'bfx-clear') { app.bFxSearch = ''; app.bFxStatus = 'all'; app.bFxLeague = 'all'; renderBballFixtures(); }
      else if (a === 'open-bball-match') openLiveBballMatch(actEl.dataset.id, actEl.dataset.slug);
      else if (a === 'bpicks-date') loadBballPicks(actEl.dataset.date);
      else if (a === 'bpicks-cat') { app.bPicksCat = actEl.dataset.v; renderPicks(); }
      else if (a === 'bmatch-sub') { if (app.bMatchSubTab === 'factors' && app.bState) recomputeBball(true); app.bMatchSubTab = actEl.dataset.v; renderBballMatch(); }
      else if (a === 'bai-q') sendBballAiChat(actEl.dataset.q);
      else if (a === 'bai-send') { const i = document.getElementById('bb-chat-inp'); if (i) sendBballAiChat(i.value); }
      else if (a === 'bsim-10k') { app.bMC = runBballMonteCarlo(app.bModel, 10000); renderBballMatch(); showToast('Simulated 10,000 basketball games!'); }
      else if (a === 'bsim-single') playSingleBballSim();
      else if (a === 'btoggle-factor') { const id = actEl.dataset.id; app.bOpenFactors[id] = !app.bOpenFactors[id]; const c = document.querySelector(`.factor-card[data-bfactor="${id}"]`); if (c) c.classList.toggle('open', app.bOpenFactors[id]); }
      else if (a === 'bexpand-all') { BBALL_FACTOR_META.forEach(f => app.bOpenFactors[f.id] = true); renderBballMatch(); }
      else if (a === 'bcollapse-all') { app.bOpenFactors = {}; renderBballMatch(); }
      else if (a === 'bset-ffilter') { app.bFactorFilter = actEl.dataset.id; renderBballMatch(); }
      else if (a === 'bset-wpreset') { const id = actEl.dataset.id; app.bState.weightPreset = id; app.bState.weights = Object.assign({}, BBALL_WEIGHT_PRESETS[id]); recomputeBball(true); renderBballMatch(); showToast(`Weight profile: ${BBALL_WEIGHT_PRESETS[id].label}`); }
      else if (a === 'bcycle-wl') { const s = actEl.dataset.side, i = Number(actEl.dataset.idx); app.bState[s].form[i] = app.bState[s].form[i] === 'W' ? 'L' : 'W'; recomputeBball(true); renderBballMatch(); }
      else if (a === 'btoggle-bool') { const p = actEl.dataset.path; setByPath(app.bState, p, !getByPath(app.bState, p)); recomputeBball(true); renderBballMatch(); }
      else if (a === 'bswap-match') {
        const tmp = app.bState.home; app.bState.home = app.bState.away; app.bState.away = tmp;
        const oh = app.bState.odds.h; app.bState.odds.h = app.bState.odds.a; app.bState.odds.a = oh;
        app.bState.odds.homeSpread = -Number(app.bState.odds.homeSpread || 0);
        recomputeBball(true); renderBballMatch();
      }
      else if (a === 'bquick-save') {
        const m = app.bModel, S = app.bState, tp = actEl.dataset.type || 'ml';
        let pick, odd;
        if (tp === 'spread') {
          if (m.pHomeCover >= 0.5) { pick = `Home ${m.spLine>=0?'+':''}${m.spLine.toFixed(1)}`; odd = S.odds.homeSpreadOdds || 1.91; }
          else { pick = `Away ${-m.spLine>=0?'+':''}${(-m.spLine).toFixed(1)}`; odd = S.odds.awaySpreadOdds || 1.91; }
        } else if (tp === 'total') {
          if (m.pOver >= 0.5) { pick = `Over ${m.ouLine.toFixed(1)}`; odd = S.odds.overOdds || 1.91; }
          else { pick = `Under ${m.ouLine.toFixed(1)}`; odd = S.odds.underOdds || 1.91; }
        } else {
          pick = m.pH >= m.pA ? 'Home ML' : 'Away ML';
          odd = m.pH >= m.pA ? S.odds.h : S.odds.a;
        }
        try {
          const r = await apiSend('/api/journal', 'POST', {
            sport: 'basketball', eventId: S.eventId || '', leagueSlug: S.leagueSlug || 'nba', league: m.league.name,
            date: (app.bHydrated && app.bHydrated.date ? app.bHydrated.date.slice(0,10) : fmtDateISO(TODAY_YMD)),
            home: m.home.name, away: m.away.name, pH: m.pH, pD: 0.0, pA: m.pA,
            xgH: Number(m.ptsH.toFixed(1)), xgA: Number(m.ptsA.toFixed(1)), pick, pickOdds: odd, stake: 1.0
          });
          app.journal = r.entries || [];
          showToast(`Logged 🏀 ${m.home.code} vs ${m.away.code} (${pick})!`);
        } catch (err) { showToast('Save failed: ' + err.message); }
      }
      else if (a === 'dl-bposter') {
        const im = document.getElementById('bb-poster-img');
        if (im && im.src) { const x = document.createElement('a'); x.href = im.src; x.download = `pitchiq-bball-${app.bModel.home.code.toLowerCase()}-vs-${app.bModel.away.code.toLowerCase()}.png`; document.body.appendChild(x); x.click(); document.body.removeChild(x); showToast('Downloading PNG poster...'); }
      }
      else if (a === 'open-bball-league') { app.bActiveLeagueView = 'fixtures'; openBballLeagueDetail(actEl.dataset.slug); }
      else if (a === 'jump-bball-league') { app.bActiveLeagueView = 'standings'; switchTab('leagues'); openBballLeagueDetail(actEl.dataset.slug); }
      else if (a === 'bclose-league') { app.bActiveLeagueSlug = null; renderBballLeagues(); }
      else if (a === 'blg-view') { app.bActiveLeagueView = actEl.dataset.v; renderBballLeagues(); }
      else if (a === 'load-ab-extra') {
        try {
          showToast('Fetching API-Basketball games...');
          app.abExtra = await apiGet(`/api/apibasketball/fixtures?date=${fmtDateISO(app.bFxDate)}`, { 'X-ApiFootball-Key': app.apiFootballKey });
          renderBballFixtures();
        } catch (err) { showToast('API-Basketball: ' + err.message); }
      }
      else if (a === 'open-ab-custom') {
        const hn = actEl.dataset.h, an = actEl.dataset.a, lg = actEl.dataset.l;
        buildCustomBballState(hn, hn.slice(0,3).toUpperCase(), an, an.slice(0,3).toUpperCase(), lg);
        switchTab('match');
      }
      else if (a === 'j-filter') { app.journalFilter = actEl.dataset.v; renderJournal(); }
      else if (a === 'j-sub') { app.journalSubTab = actEl.dataset.v; renderJournal(); }
      else if (a === 'fb-mkt-cat') { app.fbMktCat = actEl.dataset.v; renderMatch(); }
      else if (a === 'bb-mkt-cat') { app.bbMktCat = actEl.dataset.v; renderBballMatch(); }
      else if (a === 'bb-qsel') { app.bbQSel = parseInt(actEl.dataset.v, 10) || 0; renderBballMatch(); }
      else if (a === 'sb-pick') {
        openEdgeCheckerModal(actEl.dataset.lbl, actEl.dataset.prob, actEl.dataset.mkt, actEl.dataset.bbkey || '');
      }
      else if (a === 'sgb-toggle') {
        const k = actEl.dataset.key, lbl = actEl.dataset.lbl, prob = parseFloat(actEl.dataset.prob) || 0.5;
        const idx = app.sgbLegs.findIndex(x => x.key === k);
        if (idx >= 0) app.sgbLegs.splice(idx, 1);
        else if (app.sgbLegs.length >= 6) { showToast('Max 6 legs in Same-Game Bet Builder'); return; }
        else app.sgbLegs.push({ key: k, lbl, prob });
        closeModal();
        if (app.sport === 'basketball') renderBballMatch(); else renderMatch();
      }
      else if (a === 'sgb-rm') { app.sgbLegs = app.sgbLegs.filter(x => x.key !== actEl.dataset.key); if (app.sport === 'basketball') renderBballMatch(); else renderMatch(); }
      else if (a === 'sgb-clear') { app.sgbLegs = []; app.sgbQuote = ''; if (app.sport === 'basketball') renderBballMatch(); else renderMatch(); }
      else if (a === 'bt-sp') { app.btSport = actEl.dataset.v; app.btLeague = actEl.dataset.v === 'basketball' ? 'nba' : 'eng.1'; app.btData = null; app.btError = ''; renderJournal(); }
      else if (a === 'bt-run') { runBacktestRequest(actEl.dataset.sp, actEl.dataset.lg); }
      else if (a === 'bt-run-sel') { const sl = document.getElementById('bt-lg-sel')?.value || app.btLeague; runBacktestRequest(app.btSport, sl); }
      else if (a === 'oa-fetch') {
        const sp = document.getElementById('oa-sp-sel')?.value || app.oddsApiSport;
        app.oddsApiSport = sp; app.oddsApiLoading = true; renderJournal();
        try {
          app.oddsApiData = await apiGet(`/api/oddsapi/compare?sport=${encodeURIComponent(sp)}`, { 'X-OddsApi-Key': app.oddsApiKey });
          showToast(`Loaded ${app.oddsApiData.count || 0} multi-book matches`);
        } catch (err) { showToast('Odds API: ' + err.message); }
        finally { app.oddsApiLoading = false; renderJournal(); }
      }
      else if (a === 'fx-status') { app.fxStatus = actEl.dataset.v; renderFixtures(); }
      else if (a === 'fx-region') { app.fxRegion = actEl.dataset.v; renderFixtures(); }
      else if (a === 'fx-clear') { app.fxSearch = ''; app.fxStatus = 'all'; app.fxRegion = 'All'; renderFixtures(); }
      else if (a === 'toggle-lg') { const k = actEl.dataset.key; app.collapsedLeagues[k] = !app.collapsedLeagues[k]; renderFixtures(); }
      else if (a === 'jump-league') { app.activeLeagueView = 'standings'; switchTab('leagues'); openLeagueDetail(actEl.dataset.slug); }
      else if (a === 'open-match') openLiveMatch(actEl.dataset.id, actEl.dataset.slug);
      else if (a === 'dismiss-disc') { app.disclaimerDismissed = true; renderFixtures(); }
      else if (a === 'refresh-live') {
        showToast('Refreshing live feeds...');
        if (app.sport === 'basketball') {
          if (app.tab === 'fixtures') loadBballFixtures(app.bFxDate, true);
          else if (app.tab === 'picks') loadBballPicks(app.bPicksDate);
          else if (app.tab === 'match' && app.bHydrated && app.bHydrated.id) openLiveBballMatch(app.bHydrated.id, app.bHydrated.league.slug);
          else if (app.tab === 'journal') loadJournal();
        } else {
          if (app.tab === 'fixtures') loadFixtures(app.fxDate, true);
          else if (app.tab === 'picks') loadDailyPicks(app.picksDate);
          else if (app.tab === 'match' && app.hydrated && app.hydrated.id) openLiveMatch(app.hydrated.id, app.hydrated.league.slug);
          else if (app.tab === 'journal') loadJournal();
        }
      }
      else if (a === 'load-af-extra') {
        try {
          showToast('Fetching API-Football fixtures...');
          app.afExtra = await apiGet(`/api/apifootball/fixtures?date=${fmtDateISO(app.fxDate)}`, { 'X-ApiFootball-Key': app.apiFootballKey });
          renderFixtures();
        } catch (err) { showToast('API-Football: ' + err.message); }
      }
      else if (a === 'open-af-custom') {
        const hn = actEl.dataset.h, an = actEl.dataset.a, lg = actEl.dataset.l;
        buildCustomMatchState(hn, hn.slice(0,3).toUpperCase(), an, an.slice(0,3).toUpperCase(), lg);
        switchTab('match');
      }
      else if (a === 'picks-date') loadDailyPicks(actEl.dataset.date);
      else if (a === 'picks-cat') { app.picksCat = actEl.dataset.v; renderPicks(); }
      else if (a === 'toggle-acca') {
        const id = actEl.dataset.id;
        const ix = app.accaSlip.findIndex(x => x.id === id);
        if (ix >= 0) app.accaSlip.splice(ix, 1);
        else app.accaSlip.push({ id, name: actEl.dataset.name, pick: actEl.dataset.pick, prob: parseFloat(actEl.dataset.prob), odd: parseFloat(actEl.dataset.odd) });
        renderPicks();
      }
      else if (a === 'clear-acca') { app.accaSlip = []; renderPicks(); }
      else if (a === 'match-sub') { app.matchSubTab = actEl.dataset.v; renderMatch(); }
      else if (a === 'ai-q') sendAiChat(actEl.dataset.q);
      else if (a === 'ai-send') { const i = document.getElementById('ai-chat-inp'); if (i) sendAiChat(i.value); }
      else if (a === 'sim-10k') { app.mMC = runMonteCarlo(app.mModel, 10000); renderMatch(); showToast('Simulated 10,000 matches!'); }
      else if (a === 'sim-single') playSingleSim();
      else if (a === 'toggle-factor') { const id = actEl.dataset.id; app.openFactors[id] = !app.openFactors[id]; const c = document.querySelector(`.factor-card[data-factor="${id}"]`); if (c) c.classList.toggle('open', app.openFactors[id]); }
      else if (a === 'expand-all') { FACTOR_META.forEach(f => app.openFactors[f.id] = true); renderMatch(); }
      else if (a === 'collapse-all') { app.openFactors = {}; renderMatch(); }
      else if (a === 'set-ffilter') { app.factorFilter = actEl.dataset.id; renderMatch(); }
      else if (a === 'set-wpreset') { const id = actEl.dataset.id; app.mState.weightPreset = id; app.mState.weights = Object.assign({}, WEIGHT_PRESETS[id]); recomputeMatch(true); renderMatch(); showToast(`Weight profile: ${WEIGHT_PRESETS[id].label}`); }
      else if (a === 'cycle-wdl') { const s = actEl.dataset.side, i = Number(actEl.dataset.idx); const cur = app.mState[s].form[i]; app.mState[s].form[i] = cur==='W'?'D':cur==='D'?'L':'W'; recomputeMatch(true); renderMatch(); }
      else if (a === 'cycle-h2h') { const i = Number(actEl.dataset.idx); const cur = app.mState.ctx.h2h[i]; app.mState.ctx.h2h[i] = cur==='H'?'D':cur==='D'?'A':'H'; recomputeMatch(true); renderMatch(); }
      else if (a === 'toggle-bool') { const p = actEl.dataset.path; setByPath(app.mState, p, !getByPath(app.mState, p)); recomputeMatch(true); renderMatch(); }
      else if (a === 'pick-score') { app.selectedScore.h = Number(actEl.dataset.h); app.selectedScore.a = Number(actEl.dataset.a); const p = app.mModel.mat[app.selectedScore.h][app.selectedScore.a]; app.selectedScore.bookOdds = Number(clamp(1/Math.max(p*1.12,0.005),1.5,150).toFixed(1)); renderMatch(); }
      else if (a === 'swap-match') {
        const tmp = app.mState.home; app.mState.home = app.mState.away; app.mState.away = tmp;
        const oh = app.mState.odds.h; app.mState.odds.h = app.mState.odds.a; app.mState.odds.a = oh;
        recomputeMatch(true); renderMatch();
      }
      else if (a === 'quick-save') {
        const m = app.mModel, S = app.mState;
        const pick = m.probs.pH >= m.probs.pA && m.probs.pH >= m.probs.pD ? 'Home' : m.probs.pA >= m.probs.pH ? 'Away' : 'Draw';
        const odd = pick==='Home' ? S.odds.h : pick==='Away' ? S.odds.a : S.odds.d;
        try {
          const r = await apiSend('/api/journal', 'POST', {
            eventId: S.eventId || '', leagueSlug: S.leagueSlug || '', league: m.league.name,
            date: (app.hydrated && app.hydrated.date ? app.hydrated.date.slice(0,10) : fmtDateISO(TODAY_YMD)),
            home: m.home.name, away: m.away.name, pH: m.probs.pH, pD: m.probs.pD, pA: m.probs.pA,
            xgH: m.lamH, xgA: m.lamA, pick, pickOdds: odd, stake: 1.0
          });
          app.journal = r.entries || [];
          showToast(`Saved ${m.home.code} vs ${m.away.code} (${pick}) to SQLite Journal!`);
        } catch (err) { showToast('Save failed: ' + err.message); }
      }
      else if (a === 'cap-style') { app.captionStyle = actEl.dataset.id; renderMatch(); }
      else if (a === 'copy-cap') {
        const ta = document.getElementById('cap-text');
        if (ta) { try { await navigator.clipboard.writeText(ta.value); } catch (er) { ta.select(); document.execCommand('copy'); } showToast('Copied preview text!'); }
      }
      else if (a === 'dl-poster') {
        const im = document.getElementById('poster-img');
        if (im && im.src) { const x = document.createElement('a'); x.href = im.src; x.download = `pitchiq-${app.mModel.home.code.toLowerCase()}-vs-${app.mModel.away.code.toLowerCase()}.png`; document.body.appendChild(x); x.click(); document.body.removeChild(x); showToast('Downloading PNG poster...'); }
      }
      else if (a === 'lg-region') { app.lgRegion = actEl.dataset.v; renderLeagues(); }
      else if (a === 'open-league') { app.activeLeagueView = 'fixtures'; openLeagueDetail(actEl.dataset.slug); }
      else if (a === 'close-league') { app.activeLeagueSlug = null; renderLeagues(); }
      else if (a === 'lg-view') { app.activeLeagueView = actEl.dataset.v; renderLeagues(); }
      else if (a === 'auto-settle') {
        try {
          showToast('Checking live FT scores...');
          const r = await apiSend('/api/journal/auto-settle', 'POST', {});
          app.journal = r.journal || [];
          renderJournal();
          showToast(`Checked ${r.checked}, auto-settled ${r.settled} matches!`);
        } catch (err) { showToast(err.message); }
      }
      else if (a === 'settle') {
        const id = actEl.dataset.id;
        const sh = parseInt(document.getElementById(`sh-${id}`)?.value, 10);
        const sa = parseInt(document.getElementById(`sa-${id}`)?.value, 10);
        if (isNaN(sh) || isNaN(sa)) { showToast('Enter both scores'); return; }
        const r = await apiSend(`/api/journal/${encodeURIComponent(id)}`, 'PATCH', { actualH: sh, actualA: sa });
        app.journal = r.entries || []; renderJournal(); showToast('Settled & Brier updated!');
      }
      else if (a === 'del-j') {
        const r = await apiSend(`/api/journal/${encodeURIComponent(actEl.dataset.id)}`, 'DELETE');
        app.journal = r.entries || []; renderJournal();
      }
      else if (a === 'clear-samples') {
        const r = await apiSend('/api/journal/samples', 'DELETE');
        app.journal = r.entries || []; renderJournal(); showToast('Cleared sample entries');
      }
      else if (a === 'export-csv') {
        const hdr = 'date,sport,league,home,away,pH,pD,pA,xgH,xgA,pick,odds,closingOdds,stake,actualH,actualA,settled';
        const lines = app.journal.map(x => [x.date,x.sport||'football',`"${x.league}"`,`"${x.home}"`,`"${x.away}"`,x.pH.toFixed(3),x.pD.toFixed(3),x.pA.toFixed(3),x.xgH.toFixed(2),x.xgA.toFixed(2),`"${x.pick}"`,x.pickOdds,x.closingOdds??'',x.stake,x.actualH??'',x.actualA??'',x.settled].join(','));
        dlBlob([hdr,...lines].join('\n'), 'pitchiq-journal.csv', 'text/csv');
      }
      else if (a === 'export-json') dlBlob(JSON.stringify(app.journal, null, 2), 'pitchiq-journal.json', 'application/json');
      else if (a === 'rerun-var') { app.varSimRes = runBankrollVarianceSim({ bankroll: app.bankroll, ...app.varSimCfg }); renderJournal(); }
      else if (a === 'var-preset') { app.varSimCfg.edgePct = parseFloat(actEl.dataset.e); app.varSimCfg.stakePct = parseFloat(actEl.dataset.s); app.varSimRes = runBankrollVarianceSim({ bankroll: app.bankroll, ...app.varSimCfg }); renderJournal(); }
      else if (a === 'open-settings') openSettingsModal();
      else if (a === 'save-settings') {
        app.oddsFormat = document.getElementById('s-ofmt').value;
        app.currency = document.getElementById('s-cur').value;
        app.bankroll = Math.max(1, parseFloat(document.getElementById('s-bank').value) || 100);
        app.kellyMult = parseFloat(document.getElementById('s-kel').value) || 0.25;
        app.openAiKey = document.getElementById('s-oai').value.trim();
        app.apiFootballKey = document.getElementById('s-af').value.trim();
        app.oddsApiKey = (document.getElementById('s-oa')?.value || '').trim();
        savePrefs();
        app.varSimRes = null;
        if (app.mState) recomputeMatch(false);
        if (app.bState) recomputeBball(false);
        closeModal();
        switchTab(app.tab);
        showToast('Settings saved!');
      }
      else if (a === 'new-custom') openRenameModal(true);
      else if (a === 'open-rename') openRenameModal(false);
      else if (a === 'create-custom') {
        const sp = document.getElementById('rn-sp')?.value || app.sport;
        const hn = document.getElementById('rn-hn').value.trim() || 'Home Team';
        const an = document.getElementById('rn-an').value.trim() || 'Away Team';
        const hc = (document.getElementById('rn-hc').value.trim() || hn.slice(0,3)).toUpperCase();
        const ac = (document.getElementById('rn-ac').value.trim() || an.slice(0,3)).toUpperCase();
        const lg = document.getElementById('rn-lg').value.trim() || 'Custom Match';
        closeModal();
        app.sport = sp;
        syncSportSwitchUI();
        if (sp === 'basketball') buildCustomBballState(hn, hc, an, ac, lg);
        else buildCustomMatchState(hn, hc, an, ac, lg);
        switchTab('match');
        showToast(`Created ${sp==='basketball'?'🏀':'⚽'} ${hn} vs ${an}`);
      }
      else if (a === 'apply-rename') {
        const hn = document.getElementById('rn-hn').value.trim();
        const an = document.getElementById('rn-an').value.trim();
        const hc = document.getElementById('rn-hc').value.trim().toUpperCase();
        const ac = document.getElementById('rn-ac').value.trim().toUpperCase();
        const lg = document.getElementById('rn-lg').value.trim();
        const target = app.sport === 'basketball' ? app.bState : app.mState;
        if (target) {
          if (hn) target.home.name = hn;
          if (an) target.away.name = an;
          if (hc) target.home.code = hc;
          if (ac) target.away.code = ac;
          if (lg) target.leagueProfile.name = lg;
          if (app.sport === 'basketball') { recomputeBball(false); closeModal(); renderBballMatch(); }
          else { recomputeMatch(false); closeModal(); renderMatch(); }
        }
      }
      else if (a === 'close-modal') closeModal();
      return;
    }

    if (tabEl) { switchTab(tabEl.dataset.tab); return; }
    if (e.target.id === 'modal-backdrop') closeModal();
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupEvents();
  loadLeaguesCatalog();
  loadBballLeaguesCatalog();
  loadFixtures(TODAY_YMD);
});
