"""
PitchIQ Live AI — Pro Quantitative Module (Zero pip dependencies)
- Real live per-player stats & team Four Factors / shooting metrics from ESPN public APIs
- Glicko-2 uncertainty (Rating ± RD & volatility) alongside Elo
- Strict chronological walk-forward OUT-OF-SAMPLE Backtester (zero data leakage)
- Optional The Odds API live multi-bookmaker odds comparison proxy
"""
import concurrent.futures
import json
import math
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from model_engine import clamp, dixon_coles_matrix, remove_vig
from basketball_engine import BBALL_BY_SLUG, norm_cdf

UA = 'Mozilla/5.0 (compatible; PitchIQ-LiveAI/3.0)'

BACKTEST_LEAGUES = {
    'football': [
        {'slug': 'eng.1', 'name': 'Premier League', 'avgG': 1.44, 'ha': 0.24},
        {'slug': 'esp.1', 'name': 'La Liga', 'avgG': 1.32, 'ha': 0.27},
        {'slug': 'ita.1', 'name': 'Serie A', 'avgG': 1.33, 'ha': 0.24},
        {'slug': 'ger.1', 'name': 'Bundesliga', 'avgG': 1.56, 'ha': 0.24},
        {'slug': 'fra.1', 'name': 'Ligue 1', 'avgG': 1.36, 'ha': 0.26},
    ],
    'basketball': [
        {'slug': 'euroleague', 'name': 'EuroLeague (E2026)', 'avgPts': 83.2, 'hca': 3.3, 'sigmaM': 10.6},
        {'slug': 'eurocup', 'name': 'EuroCup (U2026)', 'avgPts': 82.0, 'hca': 3.1, 'sigmaM': 11.2},
        {'slug': 'nba', 'name': 'NBA (2026-27)', 'avgPts': 114.2, 'hca': 2.8, 'sigmaM': 12.1},
    ],
}


def _http_json(url, timeout=9, headers=None):
    hdrs = {'User-Agent': UA, 'Accept': 'application/json'}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode('utf-8', 'replace'))


def _sf(val, default=0.0):
    try:
        if val is None or val == '':
            return default
        return float(val)
    except (TypeError, ValueError):
        return default


# ── Glicko-2 Style Rating Deviation (RD) ─────────────────────────────────────
def compute_glicko_summary(elo, gp=0, form_str='', is_bball=False):
    """Estimate Glicko-style rating, RD (rating deviation uncertainty), and volatility."""
    g = max(0, int(gp or 0))
    scale = 5.0 if is_bball else 3.5
    rd = round(clamp(165.0 / math.sqrt(1.0 + g / scale), 34.0, 165.0))
    # Consistency / volatility from form string (alternating W-L raises sigma slightly)
    flips = 0
    clean = [c for c in str(form_str or '').upper() if c in ('W', 'D', 'L')]
    for i in range(1, len(clean)):
        if clean[i] != clean[i - 1]:
            flips += 1
    vol = round(0.052 + (flips / max(1, len(clean) - 1)) * 0.024 if len(clean) > 1 else 0.060, 3)
    band_lo = round(elo - 1.96 * rd)
    band_hi = round(elo + 1.96 * rd)
    return {
        'rating': round(elo),
        'rd': rd,
        'vol': vol,
        'range95': f'{band_lo}–{band_hi}',
        'label': 'High Certainty' if rd <= 58 else 'Moderate RD' if rd <= 95 else 'Small Sample RD',
    }


# ── Real Football Squad Player Stats & Team Event Rates ──────────────────────
def fetch_football_player_stats(league_slug, team_id, cache_get, cache_set):
    """Pull real per-player season stats (goals, assists, SOT, shots, cards, fouls) from ESPN roster."""
    if not league_slug or not team_id or league_slug in ('all', 'custom'):
        return {'source': 'estimated', 'players': [], 'teamRates': None}
    ck = f'fb_players:{league_slug}:{team_id}'
    cached = cache_get(ck)
    if cached is not None:
        return cached

    url = f'https://site.api.espn.com/apis/site/v2/sports/soccer/{league_slug}/teams/{team_id}/roster'
    try:
        raw = _http_json(url, timeout=7)
        athletes = raw.get('athletes') or []
    except Exception:
        out = {'source': 'estimated', 'players': [], 'teamRates': None}
        cache_set(ck, out, 900)
        return out

    players = []
    tot_shots = tot_sot = tot_fouls = tot_off = tot_yel = tot_red = tot_goals = 0.0
    max_app = 1.0

    for a in athletes:
        pos = str((a.get('position') or {}).get('abbreviation') or 'M')[:3].upper()
        name = str(a.get('displayName') or a.get('shortName') or '').strip()
        if not name:
            continue
        cats = ((a.get('statistics') or {}).get('splits') or {}).get('categories') or []
        st = {}
        for c in cats:
            for s in (c.get('stats') or []):
                st[s.get('name')] = _sf(s.get('value'), 0.0)
        app = st.get('appearances', 0.0)
        sub = st.get('subIns', 0.0)
        eff_g = max(app - 0.45 * sub, 0.5) if app > 0 else 0.0
        g = st.get('totalGoals', 0.0)
        ast = st.get('goalAssists', 0.0)
        sh = st.get('totalShots', 0.0)
        sot = st.get('shotsOnTarget', 0.0)
        yel = st.get('yellowCards', 0.0)
        red = st.get('redCards', 0.0)
        fl = st.get('foulsCommitted', 0.0)
        off = st.get('offsides', 0.0)

        max_app = max(max_app, app)
        tot_shots += sh
        tot_sot += sot
        tot_fouls += fl
        tot_off += off
        tot_yel += yel
        tot_red += red
        tot_goals += g

        if app >= 2 and pos != 'G':
            players.append({
                'name': name,
                'pos': pos,
                'jersey': str(a.get('jersey') or ''),
                'app': int(app),
                'goals': int(g),
                'assists': int(ast),
                'shots': int(sh),
                'sot': int(sot),
                'yellows': int(yel),
                'reds': int(red),
                'gpg': round(g / eff_g, 3),
                'apg': round(ast / eff_g, 3),
                'sotPg': round(sot / eff_g, 2),
                'shPg': round(sh / eff_g, 2),
                'cardPg': round((yel + red) / max(app, 1.0), 3),
                'foulPg': round(fl / max(app, 1.0), 2),
            })

    # Rank attackers / top contributors first
    players.sort(key=lambda x: (x['goals'] * 3.0 + x['sot'] * 0.4 + x['assists'] * 1.6 + x['app'] * 0.1), reverse=True)
    # Also retain top card candidates
    card_top = sorted(players, key=lambda x: (x['yellows'] + x['reds'] * 2, x['foulPg']), reverse=True)[:4]
    keep_names = set()
    final_players = []
    for p in players[:10] + card_top:
        if p['name'] not in keep_names:
            keep_names.add(p['name'])
            final_players.append(p)

    team_rates = None
    if max_app >= 3 and tot_shots > 0:
        team_rates = {
            'gamesEst': int(max_app),
            'shotsPg': round(clamp(tot_shots / max_app, 5.0, 24.0), 1),
            'sotPg': round(clamp(tot_sot / max_app, 1.8, 10.5), 1),
            'foulsPg': round(clamp(tot_fouls / max_app, 6.0, 19.0), 1),
            'offsidesPg': round(clamp(tot_off / max_app, 0.5, 4.8), 1),
            'yellowsPg': round(clamp(tot_yel / max_app, 0.6, 4.2), 2),
            'redsPg': round(clamp(tot_red / max_app, 0.0, 0.35), 2),
            'goalsPg': round(tot_goals / max_app, 2),
        }

    out = {
        'source': 'espn_roster_live' if final_players else 'estimated',
        'players': final_players[:12],
        'teamRates': team_rates,
    }
    cache_set(ck, out, 1800)
    return out


# ── Real Basketball Player Props & Dean Oliver Four Factors ──────────────────
def fetch_bball_player_stats(league_slug, team_id, cache_get, cache_set):
    """Pull real per-game basketball player stats + team Four Factors (ORtg, eFG%, TOV%, OREB%, FTR)."""
    lg = BBALL_BY_SLUG.get(league_slug)
    if not lg or lg.get('source') != 'espn' or not team_id:
        return {'source': 'estimated', 'players': [], 'fourFactors': None}
    ck = f'bb_players:{league_slug}:{team_id}'
    cached = cache_get(ck)
    if cached is not None:
        return cached

    url = f'https://site.api.espn.com/apis/site/v2/sports/basketball/{league_slug}/teams/{team_id}/athletes/statistics'
    try:
        raw = _http_json(url, timeout=7)
    except Exception:
        out = {'source': 'estimated', 'players': [], 'fourFactors': None}
        cache_set(ck, out, 900)
        return out

    players = []
    results = raw.get('results') or []
    ldrs = results[0].get('leaders', []) if (isinstance(results, list) and results) else []

    for item in ldrs:
        ath = item.get('athlete') or {}
        name = str(ath.get('displayName') or ath.get('shortName') or '').strip()
        if not name:
            continue
        pos = str((ath.get('position') or {}).get('abbreviation') or 'G')[:3].upper()
        st = {}
        for cat in (item.get('statistics') or []):
            for s in (cat.get('stats') or []):
                st[s.get('name')] = _sf(s.get('value'), 0.0)
        gp = st.get('gamesPlayed', 0.0)
        if gp < 1:
            continue
        mins = st.get('avgMinutes', 0.0)
        pts = st.get('avgPoints', 0.0)
        reb = st.get('avgRebounds', 0.0)
        ast = st.get('avgAssists', 0.0)
        if ast == 0.0 and st.get('assists', 0.0) > 0:
            ast = st['assists'] / gp
        tpm = st.get('avgThreePointFieldGoalsMade', 0.0)
        tpa = st.get('avgThreePointFieldGoalsAttempted', 0.0)
        stl = st.get('avgSteals', 0.0)
        blk = st.get('avgBlocks', 0.0)
        tov = st.get('avgTurnovers', 0.0)
        fg_pct = st.get('fieldGoalPct', 0.0)
        if fg_pct == 0.0 and st.get('avgFieldGoalsAttempted', 0.0) > 0:
            fg_pct = 100.0 * st.get('avgFieldGoalsMade', 0.0) / st['avgFieldGoalsAttempted']

        players.append({
            'name': name,
            'pos': pos,
            'gp': int(gp),
            'min': round(mins, 1),
            'pts': round(pts, 1),
            'reb': round(reb, 1),
            'ast': round(ast, 1),
            'tpm': round(tpm, 1),
            'tpa': round(tpa, 1),
            'stl': round(stl, 1),
            'blk': round(blk, 1),
            'tov': round(tov, 1),
            'fgPct': round(fg_pct, 1),
            'pra': round(pts + reb + ast, 1),
        })

    players.sort(key=lambda x: (x['pts'] * 1.4 + x['min'] * 0.25 + x['pra'] * 0.3), reverse=True)

    # Extract Dean Oliver's exact Four Factors from teamTotals!
    tt = {}
    for cat in (raw.get('teamTotals') or []):
        for s in (cat.get('stats') or []):
            tt[s.get('name')] = _sf(s.get('value'), 0.0)
    ff = None
    fga = tt.get('avgFieldGoalsAttempted', 0.0)
    if fga > 25:
        fgm = tt.get('avgFieldGoalsMade', 0.0)
        tpm = tt.get('avgThreePointFieldGoalsMade', 0.0)
        fta = tt.get('avgFreeThrowsAttempted', 0.0)
        oreb = tt.get('avgOffensiveRebounds', 0.0)
        dreb = tt.get('avgDefensiveRebounds', 0.0)
        tov = tt.get('avgTurnovers', 0.0) or tt.get('avgTotalTurnovers', 13.0)
        pts = tt.get('avgPoints', lg['avgPts'])
        poss = max(55.0, fga - oreb + tov + 0.44 * fta)
        efg = (fgm + 0.5 * tpm) / fga * 100.0
        tov_pct = tov / (fga + 0.44 * fta + tov) * 100.0
        oreb_pct = oreb / max(18.0, oreb + max(28.0, dreb)) * 100.0
        ftr = (fta / fga) * 100.0
        ortg = (pts / poss) * 100.0
        ff = {
            'poss': round(poss, 1),
            'ortg': round(clamp(ortg, 82.0, 134.0), 1),
            'efgPct': round(clamp(efg, 38.0, 66.0), 1),
            'tovPct': round(clamp(tov_pct, 7.0, 24.0), 1),
            'orebPct': round(clamp(oreb_pct, 12.0, 42.0), 1),
            'ftr': round(clamp(ftr, 10.0, 48.0), 1),
            'threeRate': round(clamp((tt.get('avgThreePointFieldGoalsAttempted', 0.0) / fga) * 100.0, 15.0, 58.0), 1),
        }

    out = {
        'source': 'espn_live_stats' if players else 'estimated',
        'players': players[:10],
        'fourFactors': ff,
    }
    cache_set(ck, out, 1800)
    return out


# ── Strict Walk-Forward OUT-OF-SAMPLE Backtester ─────────────────────────────
def _collect_espn_season_games(sport, slug, max_teams=20):
    """Collect deduplicated completed season games in parallel via standings + team schedules."""
    ep_sport = 'soccer' if sport == 'football' else 'basketball'
    st_url = f'https://site.api.espn.com/apis/v2/sports/{ep_sport}/{slug}/standings'
    raw = _http_json(st_url, timeout=9)
    tids = []
    for ch in (raw.get('children') or [raw]):
        for ent in ((ch.get('standings') or {}).get('entries') or []):
            tid = str((ent.get('team') or {}).get('id') or '')
            if tid and tid not in tids:
                tids.append(tid)
    tids = tids[:max_teams]

    def grab(tid):
        u = f'https://site.api.espn.com/apis/site/v2/sports/{ep_sport}/{slug}/teams/{tid}/schedule'
        try:
            d = _http_json(u, timeout=8)
            return d.get('events') or []
        except Exception:
            return []

    by_id = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        for evs in ex.map(grab, tids):
            for ev in evs:
                eid = str(ev.get('id') or '')
                if not eid or eid in by_id:
                    continue
                comp = (ev.get('competitions') or [{}])[0]
                if not ((comp.get('status') or {}).get('type') or {}).get('completed'):
                    continue
                # Filter regular season / league matches only
                stype = (ev.get('seasonType') or {}).get('type')
                if stype == 1:  # preseason
                    continue
                cs = comp.get('competitors') or []
                hc = next((c for c in cs if c.get('homeAway') == 'home'), None)
                ac = next((c for c in cs if c.get('homeAway') == 'away'), None)
                if not (hc and ac):
                    continue
                sh_raw = hc.get('score')
                sa_raw = ac.get('score')
                sh = _sf(sh_raw.get('value') if isinstance(sh_raw, dict) else sh_raw, -1)
                sa = _sf(sa_raw.get('value') if isinstance(sa_raw, dict) else sa_raw, -1)
                if sh < 0 or sa < 0:
                    continue
                by_id[eid] = {
                    'id': eid,
                    'date': str(ev.get('date') or '')[:16],
                    'hId': str((hc.get('team') or {}).get('id') or ''),
                    'aId': str((ac.get('team') or {}).get('id') or ''),
                    'home': str((hc.get('team') or {}).get('shortDisplayName') or (hc.get('team') or {}).get('displayName') or 'Home'),
                    'away': str((ac.get('team') or {}).get('shortDisplayName') or (ac.get('team') or {}).get('displayName') or 'Away'),
                    'sh': int(round(sh)),
                    'sa': int(round(sa)),
                }

    games = sorted(by_id.values(), key=lambda x: x['date'])
    return games


def _collect_euroleague_games(slug):
    lg = BBALL_BY_SLUG[slug]
    raw = _http_json(f"https://api-live.euroleague.net/v2/competitions/{lg['compCode']}/seasons/{lg['seasonCode']}/games", timeout=10)
    out = []
    for g in (raw.get('data') or []):
        if not g.get('played'):
            continue
        loc = g.get('local') or {}
        rd = g.get('road') or {}
        lc = loc.get('club') or {}
        rc = rd.get('club') or {}
        sh = loc.get('score')
        sa = rd.get('score')
        if sh is None or sa is None:
            continue
        out.append({
            'id': str(g.get('gameCode') or ''),
            'date': str(g.get('utcDate') or g.get('date') or '')[:16],
            'hId': str(lc.get('code') or ''),
            'aId': str(rc.get('code') or ''),
            'home': str(lc.get('abbreviatedName') or lc.get('name') or 'Home'),
            'away': str(rc.get('abbreviatedName') or rc.get('name') or 'Away'),
            'sh': int(sh),
            'sa': int(sa),
        })
    out.sort(key=lambda x: x['date'])
    return out


def run_walkforward_backtest(sport, league_slug, cache_get, cache_set):
    """
    Strict chronological walk-forward OUT-OF-SAMPLE backtest.
    For every game t after warmup, predictions ONLY use games [0 .. t-1] — zero look-ahead leakage!
    """
    sport = 'basketball' if sport == 'basketball' else 'football'
    allowed = {x['slug']: x for x in BACKTEST_LEAGUES[sport]}
    if league_slug not in allowed:
        league_slug = BACKTEST_LEAGUES[sport][0]['slug']
    cfg = allowed[league_slug]

    ck = f'bt_v1:{sport}:{league_slug}'
    cached = cache_get(ck)
    if cached is not None:
        return cached

    if sport == 'basketball' and league_slug in ('euroleague', 'eurocup'):
        games = _collect_euroleague_games(league_slug)
    else:
        games = _collect_espn_season_games(sport, league_slug, max_teams=30 if league_slug == 'nba' else 20)

    n = len(games)
    if n < 25:
        return {'error': f'Not enough completed games found for {cfg["name"]} ({n} found). Try another league.'}

    warmup = max(20, min(40, int(n * 0.28)))
    teams = {}  # id -> {elo, gp, pf, pa}

    def get_tm(tid, avg_s):
        if tid not in teams:
            teams[tid] = {'elo': 1500.0, 'gp': 0, 'pf': 0.0, 'pa': 0.0}
        return teams[tid]

    # Calibration buckets (predicted win prob bins)
    bins = [{'lo': i * 10, 'hi': (i + 1) * 10, 'sumP': 0.0, 'sumY': 0.0, 'n': 0} for i in range(10)]
    tiers = {
        'high': {'label': 'High Conf (≥65%)', 'hits': 0, 'n': 0},
        'med': {'label': 'Medium (52–65%)', 'hits': 0, 'n': 0},
        'low': {'label': 'Close / Coin-Flip (<52%)', 'hits': 0, 'n': 0},
    }

    hits = 0
    ou_hits = 0
    brier_sum = 0.0
    ll_sum = 0.0
    tested = 0
    equity = [0.0]
    cum_u = 0.0
    samples = []
    eps = 1e-6

    for idx, g in enumerate(games):
        avg_s = cfg['avgPts'] if sport == 'basketball' else cfg['avgG']
        th = get_tm(g['hId'], avg_s)
        ta = get_tm(g['aId'], avg_s)

        if idx >= warmup:
            if sport == 'basketball':
                k_pr = 5.0
                h_pf = (th['pf'] + k_pr * avg_s) / (th['gp'] + k_pr)
                h_pa = (th['pa'] + k_pr * avg_s) / (th['gp'] + k_pr)
                a_pf = (ta['pf'] + k_pr * avg_s) / (ta['gp'] + k_pr)
                a_pa = (ta['pa'] + k_pr * avg_s) / (ta['gp'] + k_pr)
                pts_h = avg_s + (h_pf - avg_s) * 0.56 + (a_pa - avg_s) * 0.48 + cfg['hca'] * 0.5
                pts_a = avg_s + (a_pf - avg_s) * 0.56 + (h_pa - avg_s) * 0.48 - cfg['hca'] * 0.5
                elo_m = ((th['elo'] - ta['elo']) / 28.0) * (avg_s / 100.0)
                margin = (pts_h - pts_a) * 0.65 + (elo_m + cfg['hca']) * 0.35
                pH = clamp(norm_cdf(margin / cfg['sigmaM']), 0.03, 0.97)
                pA = 1.0 - pH
                yH = 1.0 if g['sh'] > g['sa'] else 0.0
                brier_sum += (pH - yH) ** 2
                ll_sum += -(yH * math.log(max(pH, eps)) + (1 - yH) * math.log(max(pA, eps)))
                pick_h = pH >= 0.5
                won = (pick_h and g['sh'] > g['sa']) or ((not pick_h) and g['sa'] > g['sh'])
                top_p = max(pH, pA)
                pred_tot = pts_h + pts_a
                ou_line = round(avg_s * 2 * 2) / 2
                ou_ok = (pred_tot > ou_line and (g['sh'] + g['sa']) > ou_line) or (pred_tot <= ou_line and (g['sh'] + g['sa']) <= ou_line)
                if ou_ok:
                    ou_hits += 1
                # Bin both perspectives for symmetrical calibration
                for pv, yv in ((pH, yH), (pA, 1.0 - yH)):
                    bi = min(9, int(pv * 10))
                    bins[bi]['sumP'] += pv
                    bins[bi]['sumY'] += yv
                    bins[bi]['n'] += 1
                # Benchmark flat-stake sim against synthetic -4.5% vig line centered on base HCA
                base_p = clamp(norm_cdf(cfg['hca'] / cfg['sigmaM']), 0.4, 0.72)
                mkt_p = base_p if pick_h else (1.0 - base_p)
                synth_odd = clamp(0.955 / mkt_p, 1.15, 6.0)
                if top_p >= 0.58:
                    cum_u += (synth_odd - 1.0) if won else -1.0
                pick_lbl = f"{'H' if pick_h else 'A'} ML"
                pred_str = f"{round(pH*100)}/{round(pA*100)}"
            else:
                k_pr = 4.8
                h_gf = (th['pf'] + k_pr * avg_s) / (th['gp'] + k_pr)
                h_ga = (th['pa'] + k_pr * avg_s) / (th['gp'] + k_pr)
                a_gf = (ta['pf'] + k_pr * avg_s) / (ta['gp'] + k_pr)
                a_ga = (ta['pa'] + k_pr * avg_s) / (ta['gp'] + k_pr)
                elo_t = clamp((th['elo'] - ta['elo']) / 480.0, -0.45, 0.45)
                lam_h = clamp(avg_s * ((h_gf / avg_s) * 0.55 + (a_ga / avg_s) * 0.45) * math.exp(cfg['ha'] * 0.5 + elo_t * 0.45), 0.35, 3.8)
                lam_a = clamp(avg_s * ((a_gf / avg_s) * 0.55 + (h_ga / avg_s) * 0.45) * math.exp(-cfg['ha'] * 0.4 - elo_t * 0.45), 0.30, 3.5)
                mat, _ = dixon_coles_matrix(lam_h, lam_a, rho_raw=-0.09)
                pH = sum(mat[i][j] for i in range(len(mat)) for j in range(len(mat[i])) if i > j)
                pD = sum(mat[i][j] for i in range(len(mat)) for j in range(len(mat[i])) if i == j)
                pA = sum(mat[i][j] for i in range(len(mat)) for j in range(len(mat[i])) if i < j)
                o25 = sum(mat[i][j] for i in range(len(mat)) for j in range(len(mat[i])) if i + j > 2.5)
                yH = 1.0 if g['sh'] > g['sa'] else 0.0
                yD = 1.0 if g['sh'] == g['sa'] else 0.0
                yA = 1.0 if g['sa'] > g['sh'] else 0.0
                brier_sum += (pH - yH) ** 2 + (pD - yD) ** 2 + (pA - yA) ** 2
                act_p = pH if yH else (pD if yD else pA)
                ll_sum += -math.log(max(act_p, eps))
                best = max((pH, 'H', yH), (pD, 'D', yD), (pA, 'A', yA))
                won = best[2] == 1.0
                top_p = best[0]
                ou_ok = (o25 >= 0.5 and (g['sh'] + g['sa']) > 2.5) or (o25 < 0.5 and (g['sh'] + g['sa']) < 2.5)
                if ou_ok:
                    ou_hits += 1
                for pv, yv in ((pH, yH), (pD, yD), (pA, yA)):
                    bi = min(9, int(pv * 10))
                    bins[bi]['sumP'] += pv
                    bins[bi]['sumY'] += yv
                    bins[bi]['n'] += 1
                # Benchmark flat-stake vs static league base-rate odds (4.5% vig)
                base_r = {'H': 0.44, 'D': 0.27, 'A': 0.29}[best[1]]
                synth_odd = clamp(0.955 / base_r, 1.25, 6.0)
                if top_p >= 0.50:
                    cum_u += (synth_odd - 1.0) if won else -1.0
                pick_lbl = {'H': 'Home', 'D': 'Draw', 'A': 'Away'}[best[1]]
                pred_str = f"{round(pH*100)}/{round(pD*100)}/{round(pA*100)}"

            tested += 1
            if won:
                hits += 1
            tkey = 'high' if top_p >= 0.65 else 'med' if top_p >= 0.52 else 'low'
            tiers[tkey]['n'] += 1
            if won:
                tiers[tkey]['hits'] += 1
            equity.append(round(cum_u, 2))
            samples.append({
                'date': g['date'][:10],
                'match': f"{g['home']} vs {g['away']}",
                'probs': pred_str,
                'pick': pick_lbl,
                'score': f"{g['sh']}–{g['sa']}",
                'won': won,
                'topP': round(top_p * 100, 1),
            })

        # Update team state STRICTLY AFTER predicting match idx (no leakage!)
        th['gp'] += 1
        ta['gp'] += 1
        th['pf'] += g['sh']
        th['pa'] += g['sa']
        ta['pf'] += g['sa']
        ta['pa'] += g['sh']
        exp_h = 1.0 / (1.0 + 10.0 ** ((ta['elo'] - (th['elo'] + (65 if sport == 'basketball' else 55))) / 400.0))
        act_h = 1.0 if g['sh'] > g['sa'] else (0.5 if g['sh'] == g['sa'] else 0.0)
        mov = abs(g['sh'] - g['sa'])
        k_val = (22.0 * math.log(mov + 2.0) * 0.55) if sport == 'basketball' else (28.0 * (1.0 + 0.35 * min(mov, 3)))
        th['elo'] += k_val * (act_h - exp_h)
        ta['elo'] -= k_val * (act_h - exp_h)

    brier = brier_sum / max(1, tested)
    ref_brier = 0.250 if sport == 'basketball' else 0.667
    bss_pct = (1.0 - brier / ref_brier) * 100.0
    cal_points = [
        {
            'bin': f"{b['lo']}–{b['hi']}%",
            'pred': round((b['sumP'] / b['n']) * 100, 1),
            'actual': round((b['sumY'] / b['n']) * 100, 1),
            'n': b['n'],
        }
        for b in bins if b['n'] >= 5
    ]

    # Sample curve to max 60 points for clean SVG
    step = max(1, len(equity) // 60)
    curve_s = equity[::step]
    if curve_s[-1] != equity[-1]:
        curve_s.append(equity[-1])

    out = {
        'sport': sport,
        'league': cfg['slug'],
        'leagueName': cfg['name'],
        'totalSeasonGames': n,
        'warmupGames': warmup,
        'testedGames': tested,
        'accuracyPct': round((hits / max(1, tested)) * 100, 1),
        'hits': hits,
        'ouAccuracyPct': round((ou_hits / max(1, tested)) * 100, 1),
        'ouLabel': f"O/U {round(cfg['avgPts']*2*2)/2}" if sport == 'basketball' else 'O/U 2.5 Goals',
        'brierScore': round(brier, 3),
        'refBrier': ref_brier,
        'brierSkillPct': round(bss_pct, 1),
        'logLoss': round(ll_sum / max(1, tested), 3),
        'tiers': [
            {
                'label': v['label'],
                'n': v['n'],
                'hits': v['hits'],
                'pct': round((v['hits'] / v['n']) * 100, 1) if v['n'] else 0.0,
            }
            for v in tiers.values()
        ],
        'calibration': cal_points,
        'equityCurve': curve_s,
        'netUnitsVsBase': round(cum_u, 2),
        'recentSample': list(reversed(samples[-15:])),
        'note': (
            'Strict chronological walk-forward test: every game t is predicted using ONLY completed games 1..t-1 '
            '(zero future data leakage). Equity curve compares confident model picks against static league base-rate '
            'odds (-4.5% vig), NOT live historical closing bookmaker lines (which are much sharper).'
        ),
    }
    cache_set(ck, out, 1800)
    return out


# ── Optional The Odds API Multi-Bookmaker Live Comparison ────────────────────
ODDS_API_SPORTS = {
    'epl': 'soccer_epl',
    'laliga': 'soccer_spain_la_liga',
    'seriea': 'soccer_italy_serie_a',
    'bundesliga': 'soccer_germany_bundesliga',
    'ucl': 'soccer_uefa_champs_league',
    'nba': 'basketball_nba',
    'euroleague': 'basketball_euroleague',
    'ncaab': 'basketball_ncaab',
}


def fetch_odds_api_compare(sport_alias, api_key):
    if not api_key:
        return {'error': 'Add your free The Odds API key in Settings (500 free req/mo at the-odds-api.com).'}
    skey = ODDS_API_SPORTS.get(sport_alias, 'basketball_nba')
    qs = urllib.parse.urlencode({
        'regions': 'eu,uk,us',
        'markets': 'h2h,spreads,totals',
        'oddsFormat': 'decimal',
        'apiKey': api_key.strip(),
    })
    url = f'https://api.the-odds-api.com/v4/sports/{skey}/odds/?{qs}'
    data = _http_json(url, timeout=12)
    items = []
    for ev in (data or [])[:35]:
        h_name = str(ev.get('home_team') or 'Home')
        a_name = str(ev.get('away_team') or 'Away')
        best_h = (0.0, '')
        best_d = (0.0, '')
        best_a = (0.0, '')
        books_count = len(ev.get('bookmakers') or [])
        sample_spread = None
        sample_total = None
        for bk in (ev.get('bookmakers') or []):
            btitle = str(bk.get('title') or bk.get('key') or '')
            for mk in (bk.get('markets') or []):
                mkey = mk.get('key')
                if mkey == 'h2h':
                    for oc in (mk.get('outcomes') or []):
                        pr = _sf(oc.get('price'), 0.0)
                        nm = str(oc.get('name') or '')
                        if nm == h_name and pr > best_h[0]:
                            best_h = (pr, btitle)
                        elif nm == a_name and pr > best_a[0]:
                            best_a = (pr, btitle)
                        elif nm.lower() == 'draw' and pr > best_d[0]:
                            best_d = (pr, btitle)
                elif mkey == 'spreads' and sample_spread is None:
                    outs = mk.get('outcomes') or []
                    ho = next((o for o in outs if o.get('name') == h_name), None)
                    if ho:
                        sample_spread = f"{ho.get('point')} @{ho.get('price')} ({btitle})"
                elif mkey == 'totals' and sample_total is None:
                    outs = mk.get('outcomes') or []
                    ov = next((o for o in outs if str(o.get('name')).lower() == 'over'), None)
                    if ov:
                        sample_total = f"O/U {ov.get('point')} @{ov.get('price')} ({btitle})"

        vig = None
        if best_h[0] > 1.01 and best_a[0] > 1.01:
            arr = [best_h[0], best_a[0]] + ([best_d[0]] if best_d[0] > 1.01 else [])
            vig = round((sum(1.0 / x for x in arr) - 1.0) * 100.0, 2)
        items.append({
            'id': str(ev.get('id') or ''),
            'date': str(ev.get('commence_time') or ''),
            'home': h_name,
            'away': a_name,
            'booksCount': books_count,
            'bestH': {'odd': best_h[0], 'book': best_h[1]} if best_h[0] > 0 else None,
            'bestD': {'odd': best_d[0], 'book': best_d[1]} if best_d[0] > 0 else None,
            'bestA': {'odd': best_a[0], 'book': best_a[1]} if best_a[0] > 0 else None,
            'bestLineVigPct': vig,
            'isArb': vig is not None and vig < 0,
            'spread': sample_spread,
            'total': sample_total,
        })
    return {'sport': skey, 'count': len(items), 'events': items}
