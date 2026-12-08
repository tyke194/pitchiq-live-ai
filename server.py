"""
PitchIQ Live AI — Online Full-Stack Football Intelligence Server
Zero external pip dependencies (Python 3 stdlib + SQLite + concurrent live fetchers + TTL cache).
Run locally or deploy to Render / Railway / Fly.io / Docker with PORT env var.
"""
import concurrent.futures
import http.server
import json
import mimetypes
import os
import pathlib
import re
import socketserver
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from model_engine import (
    american_to_decimal,
    answer_ai_chat,
    clamp,
    classify_wmo_weather,
    compute_rest_and_load,
    generate_ai_scouting_report,
    infer_stakes,
    league_profile,
    parse_form_str,
    quick_predict_fixture,
)
from basketball_engine import (
    BASKETBALL_LEAGUES,
    answer_basketball_ai_chat,
)
from basketball_api import (
    check_bball_final_score,
    fetch_apibasketball_fixtures,
    fetch_bball_daily_picks,
    fetch_bball_fixtures,
    fetch_bball_standings,
    fetch_deep_bball_match,
)
from quant_pro import (
    BACKTEST_LEAGUES,
    fetch_bball_player_stats,
    fetch_football_player_stats,
    fetch_odds_api_compare,
    run_walkforward_backtest,
)

BASE_DIR = pathlib.Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / 'static'
DATA_DIR = BASE_DIR / 'data'
CATALOG_PATH = DATA_DIR / 'leagues_catalog.json'
DB_PATH = DATA_DIR / 'journal.db'

DATA_DIR.mkdir(parents=True, exist_ok=True)
STATIC_DIR.mkdir(parents=True, exist_ok=True)

# Regex validators (strict allowlists — zero SSRF / path traversal)
RE_SLUG = re.compile(r'^[a-z0-9._-]{2,48}$')
RE_EVENT_ID = re.compile(r'^\d{4,15}$')
RE_DATE = re.compile(r'^\d{8}(-\d{8})?$')
RE_ISO_DATE = re.compile(r'^\d{4}-\d{2}-\d{2}$')

# ── Load 245+ Leagues Catalog ────────────────────────────────────────────────
LEAGUE_CATALOG = []
LEAGUE_BY_ID = {}
LEAGUE_BY_SLUG = {}


def load_catalog():
    global LEAGUE_CATALOG, LEAGUE_BY_ID, LEAGUE_BY_SLUG
    if CATALOG_PATH.exists():
        LEAGUE_CATALOG = json.loads(CATALOG_PATH.read_text(encoding='utf-8'))
    LEAGUE_BY_ID = {str(x.get('id', '')): x for x in LEAGUE_CATALOG if x.get('id')}
    LEAGUE_BY_SLUG = {x['slug']: x for x in LEAGUE_CATALOG if x.get('slug')}


load_catalog()

# ── Thread-Safe TTL Cache ────────────────────────────────────────────────────
_cache_lock = threading.Lock()
_cache = {}
START_TIME = time.time()


def cache_get(key):
    now = time.time()
    with _cache_lock:
        item = _cache.get(key)
        if item and item[0] > now:
            return item[1]
        if item:
            del _cache[key]
    return None


def cache_set(key, val, ttl_sec=120):
    with _cache_lock:
        if len(_cache) > 600:
            # Prune expired + oldest
            now = time.time()
            dead = [k for k, v in _cache.items() if v[0] <= now]
            for k in dead:
                del _cache[k]
            if len(_cache) > 500:
                oldest = sorted(_cache.items(), key=lambda kv: kv[1][0])[:150]
                for k, _ in oldest:
                    del _cache[k]
        _cache[key] = (time.time() + ttl_sec, val)


def http_get_json(url, timeout=9, headers=None):
    hdrs = {'User-Agent': 'PitchIQ-LiveAI/2.0', 'Accept': 'application/json'}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode('utf-8'))


# ── SQLite Paper Journal ─────────────────────────────────────────────────────
_db_lock = threading.Lock()


def init_db():
    with _db_lock:
        con = sqlite3.connect(DB_PATH)
        con.execute("""
            CREATE TABLE IF NOT EXISTS journal (
                id TEXT PRIMARY KEY,
                event_id TEXT,
                league_slug TEXT,
                league_name TEXT,
                date TEXT NOT NULL,
                home TEXT NOT NULL,
                away TEXT NOT NULL,
                pH REAL NOT NULL,
                pD REAL NOT NULL,
                pA REAL NOT NULL,
                xgH REAL NOT NULL,
                xgA REAL NOT NULL,
                pick TEXT NOT NULL,
                pick_odds REAL NOT NULL,
                stake REAL NOT NULL DEFAULT 1.0,
                actual_h INTEGER,
                actual_a INTEGER,
                settled INTEGER NOT NULL DEFAULT 0,
                is_sample INTEGER NOT NULL DEFAULT 0,
                created_at REAL NOT NULL
            )
        """)
        cnt = con.execute("SELECT COUNT(*) FROM journal").fetchone()[0]
        if cnt == 0:
            now = time.time()
            samples = [
                ('s1', '', 'eng.1', 'Premier League', '2026-11-22', 'Arsenal', 'Chelsea', 0.56, 0.24, 0.20, 1.78, 0.98, 'Home', 1.88, 1.0, 2, 1, 1, 1, now - 600),
                ('s2', '', 'esp.1', 'La Liga', '2026-11-24', 'Real Betis', 'Sevilla', 0.46, 0.28, 0.26, 1.48, 1.08, 'Home', 2.24, 1.0, 0, 1, 1, 1, now - 500),
                ('s3', '', 'zam.1', 'Zambian Super League', '2026-11-28', 'Nkana FC', 'Zanaco FC', 0.51, 0.29, 0.20, 1.24, 0.72, 'Home', 2.12, 1.0, 1, 1, 1, 1, now - 400),
                ('s4', '', 'ger.1', 'Bundesliga', '2026-11-30', 'Borussia Dortmund', 'SC Freiburg', 0.54, 0.24, 0.22, 1.84, 1.12, 'Over 2.5', 1.78, 1.0, 2, 2, 1, 1, now - 300),
                ('s5', '', 'ita.1', 'Serie A', '2026-12-03', 'Inter Milan', 'Atalanta', 0.61, 0.22, 0.17, 2.02, 1.05, 'Home', 1.72, 1.0, 2, 0, 1, 1, now - 200),
                ('s6', '', 'eng.1', 'Premier League', '2026-12-05', 'Liverpool', 'Newcastle', 0.59, 0.23, 0.18, 1.90, 1.02, 'BTTS Yes', 1.76, 1.0, 1, 0, 1, 1, now - 100),
            ]
            con.executemany(
                "INSERT INTO journal VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                samples,
            )
        cols = [row[1] for row in con.execute("PRAGMA table_info(journal)").fetchall()]
        if 'sport' not in cols:
            con.execute("ALTER TABLE journal ADD COLUMN sport TEXT NOT NULL DEFAULT 'football'")
        if 'closing_odds' not in cols:
            con.execute("ALTER TABLE journal ADD COLUMN closing_odds REAL DEFAULT NULL")
        con.commit()
        con.close()


init_db()


def list_journal():
    with _db_lock:
        con = sqlite3.connect(DB_PATH)
        con.row_factory = sqlite3.Row
        rows = con.execute("SELECT * FROM journal ORDER BY created_at DESC LIMIT 300").fetchall()
        con.close()
    return [
        {
            'id': r['id'],
            'sport': r['sport'] if 'sport' in r.keys() and r['sport'] else 'football',
            'eventId': r['event_id'] or '',
            'leagueSlug': r['league_slug'] or '',
            'league': r['league_name'] or '',
            'date': r['date'],
            'home': r['home'],
            'away': r['away'],
            'pH': r['pH'],
            'pD': r['pD'],
            'pA': r['pA'],
            'xgH': r['xgH'],
            'xgA': r['xgA'],
            'pick': r['pick'],
            'pickOdds': r['pick_odds'],
            'closingOdds': r['closing_odds'] if 'closing_odds' in r.keys() else None,
            'stake': r['stake'],
            'actualH': r['actual_h'],
            'actualA': r['actual_a'],
            'settled': bool(r['settled']),
            'sample': bool(r['is_sample']),
        }
        for r in rows
    ]


# ── ESPN Parsing Helpers ─────────────────────────────────────────────────────
def extract_league_id(uid):
    for part in str(uid or '').split('~'):
        if part.startswith('l:'):
            return part[2:]
    return ''


def parse_odds_block(odds_list):
    if not odds_list or not isinstance(odds_list, list):
        return None
    o = odds_list[0] or {}
    # ESPN exposes moneyline inside homeTeamOdds/awayTeamOdds/drawOdds OR o['moneyline']
    h_ml = (o.get('homeTeamOdds') or {}).get('moneyLine')
    a_ml = (o.get('awayTeamOdds') or {}).get('moneyLine')
    d_ml = (o.get('drawOdds') or {}).get('moneyLine')

    ml_blk = o.get('moneyline') or {}
    if h_ml is None:
        h_ml = ((ml_blk.get('home') or {}).get('close') or {}).get('odds') or ((ml_blk.get('home') or {}).get('open') or {}).get('odds')
    if a_ml is None:
        a_ml = ((ml_blk.get('away') or {}).get('close') or {}).get('odds') or ((ml_blk.get('away') or {}).get('open') or {}).get('odds')
    if d_ml is None:
        d_ml = ((ml_blk.get('draw') or {}).get('close') or {}).get('odds') or ((ml_blk.get('draw') or {}).get('open') or {}).get('odds')

    h_dec = american_to_decimal(h_ml)
    a_dec = american_to_decimal(a_ml)
    d_dec = american_to_decimal(d_ml)
    ou_line = o.get('overUnder')
    over_dec = american_to_decimal(o.get('overOdds'))
    under_dec = american_to_decimal(o.get('underOdds'))
    prov = (o.get('provider') or {}).get('name') or 'Sportsbook'

    if not any([h_dec, a_dec, d_dec, ou_line]):
        return None
    return {
        'provider': prov,
        'h': round(h_dec, 2) if h_dec else None,
        'd': round(d_dec, 2) if d_dec else None,
        'a': round(a_dec, 2) if a_dec else None,
        'ouLine': float(ou_line) if isinstance(ou_line, (int, float)) else None,
        'overOdds': round(over_dec, 2) if over_dec else None,
        'underOdds': round(under_dec, 2) if under_dec else None,
        'details': str(o.get('details') or ''),
    }


def safe_hex_color(raw, fallback):
    s = str(raw or '').strip().lstrip('#')
    if re.match(r'^[0-9a-fA-F]{6}$', s):
        return '#' + s
    return fallback


def parse_scoreboard_event(ev, fallback_league=None, standings_map=None):
    comps = ev.get('competitions') or []
    if not comps:
        return None
    c = comps[0]
    competitors = c.get('competitors') or []
    if len(competitors) < 2:
        return None

    home_c = next((x for x in competitors if x.get('homeAway') == 'home'), competitors[0])
    away_c = next((x for x in competitors if x.get('homeAway') == 'away'), competitors[1])

    def build_team(tm_c, default_col):
        tm = tm_c.get('team') or {}
        recs = tm_c.get('records') or []
        overall_rec = ''
        for r in recs:
            if r.get('type') == 'total' or 'all' in str(r.get('name', '')).lower():
                overall_rec = r.get('summary') or ''
                break
        if not overall_rec and recs:
            overall_rec = recs[0].get('summary') or ''
        logo = tm.get('logo') or ''
        if not logo and tm.get('logos'):
            logo = (tm['logos'][0] or {}).get('href', '')
        score_raw = tm_c.get('score')
        try:
            score_val = int(score_raw) if score_raw not in (None, '') else None
        except ValueError:
            score_val = None
        return {
            'id': str(tm.get('id', '')),
            'name': str(tm.get('shortDisplayName') or tm.get('displayName') or tm.get('name') or 'Team'),
            'fullName': str(tm.get('displayName') or tm.get('name') or 'Team'),
            'abbr': str(tm.get('abbreviation') or 'TM')[:4].upper(),
            'logo': logo if str(logo).startswith('https://') else '',
            'c1': safe_hex_color(tm.get('color'), default_col),
            'c2': safe_hex_color(tm.get('alternateColor'), '#1e293b'),
            'score': score_val,
            'form': str(tm_c.get('form') or ''),
            'record': overall_rec,
            'winner': bool(tm_c.get('winner', False)),
        }

    home = build_team(home_c, '#10b981')
    away = build_team(away_c, '#38bdf8')

    lid = extract_league_id(ev.get('uid'))
    lg = LEAGUE_BY_ID.get(lid) or fallback_league or {
        'id': lid,
        'slug': 'all',
        'name': 'International Football',
        'shortName': 'Football',
        'region': 'Other',
        'priority': 250,
        'logo': '',
        'isTournament': False,
    }

    st_obj = (c.get('status') or ev.get('status') or {})
    st_type = st_obj.get('type') or {}
    state = str(st_type.get('state') or 'pre')  # pre | in | post
    short_detail = str(st_type.get('shortDetail') or st_type.get('description') or 'Scheduled')
    clock = str(st_obj.get('displayClock') or '')
    venue_obj = c.get('venue') or ev.get('venue') or {}
    addr = venue_obj.get('address') or {}
    neutral = bool(c.get('neutralSite', False))
    odds = parse_odds_block(c.get('odds'))

    pred = quick_predict_fixture(
        home, away, odds_obj=odds,
        slug=lg.get('slug', ''),
        region=lg.get('region', ''),
        standings_map=standings_map,
        neutral=neutral,
    )

    return {
        'id': str(ev.get('id', '')),
        'date': str(ev.get('date') or c.get('date') or ''),
        'name': f"{home['name']} vs {away['name']}",
        'league': {
            'id': str(lg.get('id', lid)),
            'slug': lg.get('slug', 'all'),
            'name': lg.get('name', 'Football'),
            'shortName': lg.get('shortName') or lg.get('name', 'Football'),
            'region': lg.get('region', 'Other'),
            'priority': lg.get('priority', 250),
            'logo': lg.get('logo', ''),
            'isTournament': bool(lg.get('isTournament', False)),
        },
        'status': {
            'state': state,
            'detail': short_detail,
            'clock': clock,
            'completed': bool(st_type.get('completed', False)),
        },
        'venue': {
            'name': str(venue_obj.get('fullName') or ''),
            'city': str(addr.get('city') or ''),
            'country': str(addr.get('country') or ''),
            'neutral': neutral,
        },
        'home': home,
        'away': away,
        'odds': odds,
        'prediction': pred,
    }


def fetch_standings_cached(slug):
    if not slug or slug == 'all' or not RE_SLUG.match(slug):
        return {'groups': [], 'byTeamId': {}}
    ck = f'standings:{slug}'
    cached = cache_get(ck)
    if cached is not None:
        return cached
    try:
        raw = http_get_json(f'https://site.api.espn.com/apis/v2/sports/soccer/{slug}/standings', timeout=8)
    except Exception:
        out = {'groups': [], 'byTeamId': {}}
        cache_set(ck, out, 300)
        return out

    groups = []
    by_team = {}
    children = raw.get('children') or []
    if not children and (raw.get('standings') or {}).get('entries'):
        children = [{'name': raw.get('name', 'Table'), 'standings': raw['standings']}]

    lp = league_profile(slug, (LEAGUE_BY_SLUG.get(slug) or {}).get('region', ''))
    avg_g = lp['avgGoals']

    for ch in children:
        entries = ((ch.get('standings') or {}).get('entries') or [])
        g_rows = []
        n_teams = len(entries)
        for idx, ent in enumerate(entries):
            tm = ent.get('team') or {}
            tid = str(tm.get('id', ''))
            smap = {}
            for s in (ent.get('stats') or []):
                nm = s.get('name')
                if nm:
                    smap[nm] = s.get('value')
            gp = int(smap.get('gamesPlayed') or 0)
            w = int(smap.get('wins') or 0)
            d = int(smap.get('ties') or 0)
            l = int(smap.get('losses') or 0)
            gf = int(smap.get('pointsFor') or 0)
            ga = int(smap.get('pointsAgainst') or 0)
            gd = int(smap.get('pointDifferential') or (gf - ga))
            pts = int(smap.get('points') or (w * 3 + d))
            rank = int(smap.get('rank') or (idx + 1))
            ppg = round(pts / gp, 2) if gp > 0 else 0.0
            atk_idx = round(((gf / gp) / avg_g) * 100) if gp > 0 else 100
            def_idx = round((avg_g / max(ga / gp, 0.25)) * 100) if gp > 0 else 100
            shrink = gp / (gp + 6.0) if gp > 0 else 0.0
            base_elo = 1720 if slug in ('uefa.champions', 'eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1') else (1640 if slug in ('uefa.europa', 'uefa.europa.conf', 'bra.1', 'por.1', 'ned.1') else 1540)
            elo_est = int(clamp(base_elo + shrink * ((ppg - 1.35) * 185 + (gd / max(gp, 1)) * 70), 1260, 2060))
            logos = tm.get('logos') or []
            logo = logos[0].get('href', '') if logos else ''
            note_desc = (ent.get('note') or {}).get('description', '')
            note_col = (ent.get('note') or {}).get('color', '')
            row = {
                'id': tid,
                'rank': rank,
                'totalTeams': n_teams,
                'name': str(tm.get('shortDisplayName') or tm.get('displayName') or 'Team'),
                'abbr': str(tm.get('abbreviation') or 'TM')[:4].upper(),
                'logo': logo if str(logo).startswith('https://') else '',
                'gp': gp, 'w': w, 'd': d, 'l': l,
                'gf': gf, 'ga': ga, 'gd': gd, 'pts': pts,
                'ppg': ppg, 'atkIdx': atk_idx, 'defIdx': def_idx, 'eloEst': elo_est,
                'note': note_desc, 'noteColor': safe_hex_color(note_col, '') if note_col else '',
            }
            g_rows.append(row)
            if tid:
                by_team[tid] = row
        if g_rows:
            g_rows.sort(key=lambda r: (r['rank'], -r['pts'], -r['gd']))
            groups.append({'name': str(ch.get('name') or 'Standings'), 'rows': g_rows})

    out = {'league': LEAGUE_BY_SLUG.get(slug, {'slug': slug, 'name': slug}), 'groups': groups, 'byTeamId': by_team}
    cache_set(ck, out, 900)
    return out


def fetch_weather_cached(city, country, kickoff_iso):
    if not city:
        return {'loaded': False, 'key': 'clear', 'label': 'Clear (Default)', 'tempC': 16, 'windKmh': 10, 'precipMm': 0.0, 'elevation': 100}
    ck = f'weather:{city.lower()}:{country.lower()}:{(kickoff_iso or "")[:13]}'
    cached = cache_get(ck)
    if cached is not None:
        return cached
    try:
        q = urllib.parse.quote(f"{city}")
        geo = http_get_json(f'https://geocoding-api.open-meteo.com/v1/search?name={q}&count=5&language=en&format=json', timeout=5)
        results = geo.get('results') or []
        if not results:
            raise ValueError('city not found')
        pick = results[0]
        if country:
            cl = country.lower()
            for r in results:
                rc = str(r.get('country') or '').lower()
                if cl in rc or rc in cl or (cl == 'england' and 'united kingdom' in rc) or (cl == 'scotland' and 'united kingdom' in rc):
                    pick = r
                    break
        lat, lon = pick['latitude'], pick['longitude']
        elev = int(round(float(pick.get('elevation') or 100)))

        fc = http_get_json(
            f'https://api.open-meteo.com/v1/forecast?latitude={lat:.4f}&longitude={lon:.4f}'
            f'&hourly=temperature_2m,precipitation,weather_code,wind_speed_10m'
            f'&current=temperature_2m,precipitation,weather_code,wind_speed_10m&forecast_days=10&timezone=UTC',
            timeout=5,
        )
        temp_c = None
        wind_kmh = None
        precip = 0.0
        wcode = None
        target_hr = (kickoff_iso or '')[:13] + ':00'
        hourly = fc.get('hourly') or {}
        times = hourly.get('time') or []
        if target_hr in times:
            i = times.index(target_hr)
            temp_c = hourly['temperature_2m'][i]
            wind_kmh = hourly['wind_speed_10m'][i]
            precip = hourly['precipitation'][i]
            wcode = hourly['weather_code'][i]
        else:
            cur = fc.get('current') or {}
            temp_c = cur.get('temperature_2m')
            wind_kmh = cur.get('wind_speed_10m')
            precip = cur.get('precipitation') or 0.0
            wcode = cur.get('weather_code')

        wkey, wlabel = classify_wmo_weather(wcode, temp_c, wind_kmh, precip)
        out = {
            'loaded': True,
            'city': pick.get('name', city),
            'country': pick.get('country', country),
            'lat': lat, 'lon': lon,
            'elevation': elev,
            'key': wkey,
            'label': wlabel,
            'tempC': int(round(temp_c)) if temp_c is not None else 16,
            'windKmh': int(round(wind_kmh)) if wind_kmh is not None else 10,
            'precipMm': round(float(precip or 0.0), 1),
        }
        cache_set(ck, out, 3600)
        return out
    except Exception:
        out = {'loaded': False, 'city': city, 'key': 'clear', 'label': 'Forecast unavailable', 'tempC': 16, 'windKmh': 10, 'precipMm': 0.0, 'elevation': 100}
        cache_set(ck, out, 600)
        return out


def fetch_fixtures(date_str, league_slug='all'):
    today_str = datetime.now(timezone.utc).strftime('%Y%m%d')
    if not date_str or not RE_DATE.match(date_str):
        date_str = today_str
    if league_slug != 'all' and not RE_SLUG.match(league_slug):
        league_slug = 'all'

    ck = f'fixtures:{league_slug}:{date_str}'
    cached = cache_get(ck)
    if cached is not None:
        return cached

    events_out = []
    seen_ids = set()

    if league_slug == 'all':
        urls = [
            (f'https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates={date_str}&limit=500', None),
            # Also query extra African national leagues in case ESPN global feed omits them on a given day
            (f'https://site.api.espn.com/apis/site/v2/sports/soccer/zam.1/scoreboard?dates={date_str}', LEAGUE_BY_SLUG.get('zam.1')),
            (f'https://site.api.espn.com/apis/site/v2/sports/soccer/rsa.1/scoreboard?dates={date_str}', LEAGUE_BY_SLUG.get('rsa.1')),
            (f'https://site.api.espn.com/apis/site/v2/sports/soccer/nga.1/scoreboard?dates={date_str}', LEAGUE_BY_SLUG.get('nga.1')),
            (f'https://site.api.espn.com/apis/site/v2/sports/soccer/ken.1/scoreboard?dates={date_str}', LEAGUE_BY_SLUG.get('ken.1')),
            (f'https://site.api.espn.com/apis/site/v2/sports/soccer/gha.1/scoreboard?dates={date_str}', LEAGUE_BY_SLUG.get('gha.1')),
        ]

        def _grab(pair):
            u, flg = pair
            try:
                return http_get_json(u, timeout=10), flg
            except Exception:
                return None, flg

        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
            for data, flg in ex.map(_grab, urls):
                if not data:
                    continue
                for ev in (data.get('events') or []):
                    eid = str(ev.get('id', ''))
                    if not eid or eid in seen_ids:
                        continue
                    parsed = parse_scoreboard_event(ev, fallback_league=flg)
                    if parsed:
                        seen_ids.add(eid)
                        events_out.append(parsed)
    else:
        st_data = fetch_standings_cached(league_slug)
        flg = LEAGUE_BY_SLUG.get(league_slug, {'id': '', 'slug': league_slug, 'name': league_slug, 'shortName': league_slug, 'region': 'Other', 'priority': 100, 'logo': '', 'isTournament': False})
        try:
            data = http_get_json(f'https://site.api.espn.com/apis/site/v2/sports/soccer/{league_slug}/scoreboard?dates={date_str}&limit=250', timeout=10)
            if data.get('leagues'):
                lg0 = data['leagues'][0]
                flg = dict(flg)
                flg['name'] = lg0.get('name') or flg['name']
                flg['shortName'] = lg0.get('shortName') or flg['name']
            for ev in (data.get('events') or []):
                eid = str(ev.get('id', ''))
                if eid in seen_ids:
                    continue
                parsed = parse_scoreboard_event(ev, fallback_league=flg, standings_map=st_data.get('byTeamId'))
                if parsed:
                    seen_ids.add(eid)
                    events_out.append(parsed)
        except Exception:
            pass

    events_out.sort(key=lambda e: (
        0 if e['status']['state'] == 'in' else 1 if e['status']['state'] == 'pre' else 2,
        e['league']['priority'],
        e['date'],
    ))

    # Build league summary counts
    lg_counts = {}
    for e in events_out:
        lk = e['league']['slug'] + '|' + e['league']['name']
        if lk not in lg_counts:
            lg_counts[lk] = {
                'slug': e['league']['slug'],
                'name': e['league']['name'],
                'region': e['league']['region'],
                'priority': e['league']['priority'],
                'logo': e['league']['logo'],
                'count': 0,
                'live': 0,
            }
        lg_counts[lk]['count'] += 1
        if e['status']['state'] == 'in':
            lg_counts[lk]['live'] += 1

    payload = {
        'date': date_str,
        'league': league_slug,
        'fetchedAt': datetime.now(timezone.utc).isoformat(),
        'totalFixtures': len(events_out),
        'liveCount': sum(1 for e in events_out if e['status']['state'] == 'in'),
        'withOddsCount': sum(1 for e in events_out if e['odds'] and e['odds'].get('h')),
        'leagues': sorted(lg_counts.values(), key=lambda x: (x['priority'], x['name'])),
        'fixtures': events_out,
    }
    ttl = 75 if (today_str in date_str or payload['liveCount'] > 0) else 480
    cache_set(ck, payload, ttl)
    return payload


def fetch_deep_match(event_id, league_hint='all'):
    if not RE_EVENT_ID.match(event_id):
        raise ValueError('Invalid event id')
    ck = f'match:{event_id}'
    cached = cache_get(ck)
    if cached is not None:
        return cached

    slug_try = league_hint if (league_hint and league_hint != 'all' and RE_SLUG.match(league_hint)) else 'all'
    summ = http_get_json(f'https://site.api.espn.com/apis/site/v2/sports/soccer/{slug_try}/summary?event={event_id}', timeout=10)

    hdr = summ.get('header') or {}
    h_lg = hdr.get('league') or {}
    slug = str(h_lg.get('slug') or slug_try or 'all')
    cat_lg = LEAGUE_BY_SLUG.get(slug) or LEAGUE_BY_ID.get(str(h_lg.get('id', ''))) or {}
    region = cat_lg.get('region', 'Other')
    lg_name = str(h_lg.get('name') or cat_lg.get('name') or 'Football')
    lp = league_profile(slug, region)

    comps = hdr.get('competitions') or [{}]
    comp = comps[0]
    kickoff_iso = str(comp.get('date') or '')
    neutral = bool(comp.get('neutralSite', False))
    st_obj = comp.get('status') or {}
    st_type = st_obj.get('type') or {}

    competitors = comp.get('competitors') or []
    home_c = next((x for x in competitors if x.get('homeAway') == 'home'), competitors[0] if competitors else {})
    away_c = next((x for x in competitors if x.get('homeAway') == 'away'), competitors[1] if len(competitors) > 1 else {})

    def base_tm(tc, fallback_c):
        tm = tc.get('team') or {}
        logos = tm.get('logos') or []
        logo = tm.get('logo') or (logos[0].get('href', '') if logos else '')
        recs = tc.get('record') or tc.get('records') or []
        rec_str = recs[0].get('displayValue') or recs[0].get('summary') or '' if recs else ''
        sc = tc.get('score')
        try:
            sc_i = int(sc) if sc not in (None, '') else None
        except ValueError:
            sc_i = None
        return {
            'id': str(tm.get('id', '')),
            'name': str(tm.get('shortDisplayName') or tm.get('displayName') or tm.get('name') or 'Team'),
            'fullName': str(tm.get('displayName') or tm.get('name') or 'Team'),
            'abbr': str(tm.get('abbreviation') or 'TM')[:4].upper(),
            'logo': logo if str(logo).startswith('https://') else '',
            'c1': safe_hex_color(tm.get('color'), fallback_c),
            'c2': safe_hex_color(tm.get('alternateColor'), '#1e293b'),
            'score': sc_i,
            'record': rec_str,
        }

    home = base_tm(home_c, '#10b981')
    away = base_tm(away_c, '#38bdf8')

    # GameInfo: venue, attendance, referee/officials
    gi = summ.get('gameInfo') or {}
    v_obj = gi.get('venue') or {}
    v_addr = v_obj.get('address') or {}
    venue_city = str(v_addr.get('city') or '')
    venue_country = str(v_addr.get('country') or '')
    attendance = gi.get('attendance')
    officials = gi.get('officials') or []
    referee_name = str((officials[0] or {}).get('fullName') or (officials[0] or {}).get('displayName') or '') if officials else ''

    # Fetch live standings & live stadium weather IN PARALLEL!
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
        f_st = ex.submit(fetch_standings_cached, slug)
        f_wx = ex.submit(fetch_weather_cached, venue_city, venue_country, kickoff_iso)
        st_data = f_st.result()
        weather = f_wx.result()

    # Fallback: parse standings embedded inside summary if API table was empty
    by_team = dict(st_data.get('byTeamId') or {})
    if home['id'] not in by_team or away['id'] not in by_team:
        emb = summ.get('standings') or {}
        for grp in (emb.get('groups') or []):
            ents = ((grp.get('standings') or {}).get('entries') or [])
            nt = len(ents)
            for idx, ent in enumerate(ents):
                tm_id = str(ent.get('id') or (ent.get('team') or {}).get('id') or '')
                if not tm_id or tm_id in by_team:
                    continue
                smap = {s.get('name'): s.get('value') for s in (ent.get('stats') or []) if s.get('name')}
                gp = int(smap.get('gamesPlayed') or 0)
                gf = int(smap.get('pointsFor') or 0)
                ga = int(smap.get('pointsAgainst') or 0)
                pts = int(smap.get('points') or 0)
                rk = int(smap.get('rank') or (idx + 1))
                by_team[tm_id] = {
                    'id': tm_id, 'rank': rk, 'totalTeams': nt,
                    'gp': gp, 'w': int(smap.get('wins') or 0), 'd': int(smap.get('ties') or 0),
                    'l': int(smap.get('losses') or 0), 'gf': gf, 'ga': ga, 'gd': gf - ga, 'pts': pts,
                    'ppg': round(pts / gp, 2) if gp else 0.0,
                    'eloEst': int(clamp((1720 if slug in ('uefa.champions', 'eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1') else 1540) + (gp / (gp + 6.0) if gp else 0.0) * (((pts / max(gp, 1)) - 1.35) * 185 + ((gf - ga) / max(gp, 1)) * 70), 1260, 2060)),
                }

    st_h = by_team.get(home['id'])
    st_a = by_team.get(away['id'])

    # Parse lastFiveGames for BOTH teams (scores, opponents, dates, real W/D/L!)
    l5_map = {}
    for blk in (summ.get('lastFiveGames') or []):
        tid = str((blk.get('team') or {}).get('id', ''))
        games = []
        for g in (blk.get('events') or [])[:5]:
            res = str(g.get('gameResult') or 'D').upper()[:1]
            if res not in ('W', 'D', 'L'):
                res = 'D'
            at_vs = str(g.get('atVs') or 'vs')
            try:
                hs = int(g.get('homeTeamScore'))
                as_ = int(g.get('awayTeamScore'))
                tg, og = (hs, as_) if at_vs == 'vs' else (as_, hs)
            except (TypeError, ValueError):
                tg, og = None, None
            opp = g.get('opponent') or {}
            games.append({
                'date': str(g.get('gameDate') or ''),
                'result': res,
                'score': str(g.get('score') or ''),
                'atVs': at_vs,
                'opp': str(opp.get('shortDisplayName') or opp.get('displayName') or opp.get('abbreviation') or 'Opp'),
                'oppAbbr': str(opp.get('abbreviation') or '')[:4],
                'teamGoals': tg,
                'oppGoals': og,
                'league': str(g.get('leagueAbbreviation') or g.get('leagueName') or ''),
            })
        l5_map[tid] = games

    l5_h = l5_map.get(home['id']) or []
    l5_a = l5_map.get(away['id']) or []
    # ESPN lists newest-first or oldest-first — sort oldest -> newest by date
    l5_h_sorted = sorted(l5_h, key=lambda x: x['date'])
    l5_a_sorted = sorted(l5_a, key=lambda x: x['date'])
    form_h = [g['result'] for g in l5_h_sorted[-5:]] or ['D', 'D', 'D', 'D', 'D']
    form_a = [g['result'] for g in l5_a_sorted[-5:]] or ['D', 'D', 'D', 'D', 'D']
    while len(form_h) < 5:
        form_h.insert(0, 'D')
    while len(form_a) < 5:
        form_a.insert(0, 'D')

    rest_h = compute_rest_and_load(l5_h, kickoff_iso)
    rest_a = compute_rest_and_load(l5_a, kickoff_iso)

    # Parse Head-to-Head if available
    h2h_list = []
    for blk in (summ.get('headToHeadGames') or []):
        if str((blk.get('team') or {}).get('id', '')) != home['id'] and h2h_list:
            continue
        for g in (blk.get('events') or [])[:5]:
            gr = str(g.get('gameResult') or 'D').upper()[:1]
            res = 'H' if gr == 'W' else 'A' if gr == 'L' else 'D'
            try:
                tot = int(g.get('homeTeamScore')) + int(g.get('awayTeamScore'))
            except (TypeError, ValueError):
                tot = None
            h2h_list.append({
                'date': str(g.get('gameDate') or '')[:10],
                'score': str(g.get('score') or ''),
                'result': res,
                'totalGoals': tot,
                'league': str(g.get('leagueAbbreviation') or ''),
            })
        if h2h_list:
            break

    # Parse Confirmed Lineups / Rosters
    rosters = summ.get('rosters') or []
    lineups = {'home': [], 'away': [], 'homeFormation': '', 'awayFormation': '', 'confirmed': False}
    for rb in rosters:
        side = 'home' if rb.get('homeAway') == 'home' else 'away'
        lineups[f'{side}Formation'] = str(rb.get('formation') or '')
        starters = []
        for pl in (rb.get('roster') or []):
            if pl.get('starter'):
                ath = pl.get('athlete') or {}
                pos = (pl.get('position') or {}).get('abbreviation', '')
                starters.append({
                    'name': str(ath.get('shortName') or ath.get('displayName') or ''),
                    'pos': str(pos),
                    'jersey': str(pl.get('jersey') or ''),
                })
        lineups[side] = starters[:11]
    if len(lineups['home']) >= 10 and len(lineups['away']) >= 10:
        lineups['confirmed'] = True

    # Live Boxscore stats (for in-play or FT fixtures)
    live_stats = []
    bx_teams = ((summ.get('boxscore') or {}).get('teams') or [])
    if len(bx_teams) == 2:
        t0 = bx_teams[0]
        t1 = bx_teams[1]
        if str((t0.get('team') or {}).get('id', '')) != home['id']:
            t0, t1 = t1, t0
        s0 = {s.get('name'): (s.get('label'), s.get('displayValue')) for s in (t0.get('statistics') or [])}
        s1 = {s.get('name'): (s.get('label'), s.get('displayValue')) for s in (t1.get('statistics') or [])}
        for key in ['possessionPct', 'totalShots', 'shotsOnTarget', 'wonCorners', 'foulsCommitted', 'yellowCards', 'redCards', 'saves']:
            if key in s0 and key in s1:
                live_stats.append({'label': s0[key][0] or key, 'home': s0[key][1], 'away': s1[key][1]})

    # Live Odds (prefer pickcenter / odds)
    odds = parse_odds_block(summ.get('pickcenter') or summ.get('odds') or comp.get('odds'))

    # Derive realistic editable 12-Factor initial stats from REAL standings + L5
    avg_g = lp['avgGoals']

    is_tourn = bool(cat_lg.get('isTournament', False)) or 'champions' in slug or 'europa' in slug or 'cup' in slug

    def derive_rates(st, rest_info):
        if st and st.get('gp', 0) >= 2:
            gp = st['gp']
            k_prior = 4.5  # Empirical-Bayes shrinkage prevents noisy 4-5 match cup streaks from dominating
            gf_s = (st['gf'] + k_prior * avg_g) / (gp + k_prior)
            ga_s = (st['ga'] + k_prior * avg_g) / (gp + k_prior)
            if rest_info['l5AvgGf'] is not None:
                gf = 0.65 * gf_s + 0.35 * ((rest_info['l5AvgGf'] * 5 + 3 * avg_g) / 8.0)
                ga = 0.65 * ga_s + 0.35 * ((rest_info['l5AvgGa'] * 5 + 3 * avg_g) / 8.0)
            else:
                gf, ga = gf_s, ga_s
            elo = st['eloEst']
            stakes = 'top4' if is_tourn else infer_stakes(st['rank'], st['totalTeams'])
        elif rest_info['l5AvgGf'] is not None:
            gf = 0.50 * rest_info['l5AvgGf'] + 0.50 * avg_g
            ga = 0.50 * rest_info['l5AvgGa'] + 0.50 * avg_g
            elo = int(clamp(1580 + (gf - ga) * 120, 1340, 1940))
            stakes = 'top4'
        else:
            gf, ga, elo, stakes = avg_g, avg_g, 1600, 'top4'
        gf = round(clamp(gf, 0.35, 3.6), 2)
        ga = round(clamp(ga, 0.25, 3.1), 2)
        # Regressed xG estimate gently pulled toward league average (explicitly labeled as editable estimate!)
        xg = round(clamp(gf * 0.78 + avg_g * 0.22, 0.35, 3.4), 2)
        xga = round(clamp(ga * 0.78 + avg_g * 0.22, 0.30, 3.0), 2)
        return {'gf': gf, 'ga': ga, 'xg': xg, 'xga': xga, 'elo': elo, 'stakes': stakes}

    rh = derive_rates(st_h, rest_h)
    ra = derive_rates(st_a, rest_a)

    home.update({
        'standings': st_h,
        'lastFive': list(reversed(l5_h_sorted[-5:])),  # newest first for display
        'form': form_h,
        'rest': rest_h,
        'rates': rh,
        'tag': f"#{st_h['rank']} · {st_h['pts']} pts ({st_h['gp']}P)" if st_h else (home['record'] or 'Live Club'),
    })
    away.update({
        'standings': st_a,
        'lastFive': list(reversed(l5_a_sorted[-5:])),
        'form': form_a,
        'rest': rest_a,
        'rates': ra,
        'tag': f"#{st_a['rank']} · {st_a['pts']} pts ({st_a['gp']}P)" if st_a else (away['record'] or 'Live Club'),
    })

    pred = quick_predict_fixture(
        {'id': home['id'], 'abbr': home['abbr'], 'form': ''.join(form_h), 'record': home['record']},
        {'id': away['id'], 'abbr': away['abbr'], 'form': ''.join(form_a), 'record': away['record']},
        odds_obj=odds,
        slug=slug,
        region=region,
        standings_map=by_team,
        neutral=neutral,
    )

    h2h_goals = [g['totalGoals'] for g in h2h_list if g.get('totalGoals') is not None]
    h2h_avg = round(sum(h2h_goals) / len(h2h_goals), 1) if h2h_goals else round(avg_g * 2, 1)
    h2h_chips = [g['result'] for g in reversed(h2h_list[:5])]
    while len(h2h_chips) < 5:
        h2h_chips.insert(0, 'D')

    data_badges = [
        {'label': 'Live Standings', 'ok': bool(st_h and st_a)},
        {'label': 'Last 5 & Rest Days', 'ok': bool(l5_h or l5_a)},
        {'label': 'Stadium Weather', 'ok': bool(weather.get('loaded'))},
        {'label': 'Live Odds', 'ok': bool(odds and odds.get('h'))},
        {'label': 'Starting XI', 'ok': bool(lineups['confirmed'])},
        {'label': 'H2H History', 'ok': bool(h2h_list)},
    ]

    hydrated = {
        'id': event_id,
        'date': kickoff_iso,
        'league': {
            'slug': slug,
            'name': lg_name,
            'region': region,
            'isTournament': bool(h_lg.get('isTournament', False)),
            'logo': cat_lg.get('logo', ''),
            'profile': lp,
        },
        'status': {
            'state': str(st_type.get('state') or 'pre'),
            'detail': str(st_type.get('shortDetail') or 'Scheduled'),
            'completed': bool(st_type.get('completed', False)),
        },
        'venue': {
            'name': str(v_obj.get('fullName') or ''),
            'city': venue_city,
            'country': venue_country,
            'attendance': attendance,
            'neutral': neutral,
            'referee': referee_name,
        },
        'weather': weather,
        'home': home,
        'away': away,
        'h2h': h2h_list,
        'h2hChips': h2h_chips,
        'h2hAvgGoals': h2h_avg,
        'lineups': lineups,
        'liveStats': live_stats,
        'odds': odds,
        'ctx': {
            'lineupsConfirmed': lineups['confirmed'],
            'neutralVenue': neutral,
            'compType': 'knockout_1' if ('cup' in slug or 'knockout' in str(hdr.get('season', {}).get('name', '')).lower()) else 'friendly' if 'friendly' in slug else 'league',
        },
        'dataBadges': data_badges,
        'prediction': pred,
    }
    hydrated['aiReport'] = generate_ai_scouting_report(hydrated)

    ttl = 60 if hydrated['status']['state'] == 'in' else 240
    cache_set(ck, hydrated, ttl)
    return hydrated


def build_daily_picks(date_str):
    fx = fetch_fixtures(date_str, 'all')
    all_f = fx['fixtures']
    # Focus primarily on upcoming + live; if all finished (e.g. yesterday), evaluate all so user can review accuracy!
    upcoming = [e for e in all_f if e['status']['state'] in ('pre', 'in')]
    pool = upcoming if len(upcoming) >= 3 else all_f
    mode = 'upcoming' if len(upcoming) >= 3 else 'completed_review'

    high_conf = sorted(
        pool,
        key=lambda e: (e['prediction']['confidence'] * 0.65 + e['prediction']['aiPickP'] * 40),
        reverse=True,
    )[:10]

    value_edges = sorted(
        [e for e in pool if e['prediction'].get('bestEv') and e['prediction']['bestEv']['evPct'] >= 0.5],
        key=lambda e: e['prediction']['bestEv']['evPct'],
        reverse=True,
    )[:10]

    goals_over = sorted(pool, key=lambda e: (e['prediction']['o25'] * 0.7 + e['prediction']['btts'] * 0.3), reverse=True)[:8]
    goals_under = sorted(pool, key=lambda e: e['prediction']['o25'])[:8]

    upsets = sorted(
        [
            e for e in pool
            if e['odds'] and e['odds'].get('h') and e['odds'].get('a')
            and (
                (e['odds']['h'] >= 2.8 and e['prediction']['pH'] >= 0.30)
                or (e['odds']['a'] >= 2.8 and e['prediction']['pA'] >= 0.30)
            )
        ],
        key=lambda e: max(
            e['prediction']['pH'] * e['odds']['h'] if e['odds']['h'] >= 2.8 else 0,
            e['prediction']['pA'] * e['odds']['a'] if e['odds']['a'] >= 2.8 else 0,
        ),
        reverse=True,
    )[:8]

    return {
        'date': fx['date'],
        'mode': mode,
        'scannedTotal': len(all_f),
        'scannedPool': len(pool),
        'withOdds': fx['withOddsCount'],
        'highConfidence': high_conf,
        'valueEdges': value_edges,
        'goalsOver': goals_over,
        'goalsUnder': goals_under,
        'upsetWatch': upsets,
        'disclaimer': 'Automated AI probability scans across live global fixtures. Higher probability lowers variance—it never guarantees wins.',
    }


def auto_settle_journal():
    entries = list_journal()
    pending = [e for e in entries if (not e['settled']) and e.get('eventId')]
    settled_now = 0
    for e in pending[:20]:
        try:
            if e.get('sport') == 'basketball':
                sc = check_bball_final_score(e['eventId'], e.get('leagueSlug', 'nba'), cache_get, cache_set)
                if not sc:
                    continue
                sh, sa = sc
            else:
                if not RE_EVENT_ID.match(e['eventId']):
                    continue
                summ = http_get_json(f"https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event={e['eventId']}", timeout=7)
                comp = ((summ.get('header') or {}).get('competitions') or [{}])[0]
                st_type = (comp.get('status') or {}).get('type') or {}
                if not st_type.get('completed'):
                    continue
                cs = comp.get('competitors') or []
                hc = next((x for x in cs if x.get('homeAway') == 'home'), None)
                ac = next((x for x in cs if x.get('homeAway') == 'away'), None)
                if not (hc and ac):
                    continue
                sh = int(hc['score'])
                sa = int(ac['score'])
            with _db_lock:
                con = sqlite3.connect(DB_PATH)
                con.execute("UPDATE journal SET actual_h=?, actual_a=?, settled=1 WHERE id=?", (sh, sa, e['id']))
                con.commit()
                con.close()
            settled_now += 1
        except Exception:
            continue
    return {'checked': len(pending), 'settled': settled_now, 'journal': list_journal()}


def optional_openai_chat(api_key, question, ctx):
    """If user explicitly passes their own OpenAI key, generate grounded LLM response."""
    is_bb = (ctx.get('sport') == 'basketball')
    sys_msg = (
        "You are PitchIQ AI, a disciplined, honest basketball analytics assistant. "
        "Base all answers strictly on the supplied 12-factor tempo-free Gaussian score, spread, total, and live stats. "
        "Never claim guaranteed wins or fixed outcomes. Be concise, sharp, and mobile-readable."
    ) if is_bb else (
        "You are PitchIQ AI, a disciplined, honest football analytics assistant. "
        "Base all answers strictly on the supplied 12-factor Dixon-Coles match probabilities and live stats. "
        "Never claim guaranteed wins or fixed outcomes. Be concise, sharp, and mobile-readable."
    )
    payload = json.dumps({
        'model': 'gpt-4o-mini',
        'temperature': 0.4,
        'max_tokens': 320,
        'messages': [
            {'role': 'system', 'content': sys_msg},
            {'role': 'user', 'content': f"Match data JSON:\n{json.dumps(ctx)[:3200]}\n\nUser question: {question[:500]}"},
        ],
    }).encode('utf-8')
    req = urllib.request.Request(
        'https://api.openai.com/v1/chat/completions',
        data=payload,
        headers={
            'Authorization': f'Bearer {api_key.strip()}',
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=14) as resp:
        data = json.loads(resp.read().decode('utf-8'))
        return data['choices'][0]['message']['content']


# ── HTTP Request Handler ─────────────────────────────────────────────────────
class PitchIQServerHandler(http.server.BaseHTTPRequestHandler):
    def _send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-OpenAI-Key, X-ApiFootball-Key, X-OddsApi-Key')
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, fpath):
        data = fpath.read_bytes()
        ctype, _ = mimetypes.guess_type(str(fpath))
        if not ctype:
            ctype = 'application/octet-stream'
        if ctype.startswith('text/') or ctype in ('application/javascript', 'application/json', 'application/manifest+json'):
            ctype += '; charset=utf-8'
        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        self.wfile.write(data)

    def _read_body_json(self):
        cl = int(self.headers.get('Content-Length') or 0)
        if cl <= 0 or cl > 200_000:
            return {}
        raw = self.rfile.read(cl)
        return json.loads(raw.decode('utf-8'))

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-OpenAI-Key, X-ApiFootball-Key, X-OddsApi-Key')
        self.end_headers()

    def do_HEAD(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in ('/', '/index.html'):
            fp = STATIC_DIR / 'index.html'
            if fp.exists():
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(fp.stat().st_size))
                self.end_headers()
                return
        self.send_response(200)
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        try:
            if path == '/api/health':
                return self._send_json({
                    'status': 'ok',
                    'uptimeSec': round(time.time() - START_TIME, 1),
                    'leaguesCount': len(LEAGUE_CATALOG),
                    'bballLeaguesCount': len(BASKETBALL_LEAGUES),
                    'cacheEntries': len(_cache),
                    'serverDateUtc': datetime.now(timezone.utc).strftime('%Y-%m-%d'),
                })

            if path == '/api/leagues':
                return self._send_json({'count': len(LEAGUE_CATALOG), 'leagues': LEAGUE_CATALOG})

            # ── Basketball Endpoints ──
            if path == '/api/bball/leagues':
                return self._send_json({'count': len(BASKETBALL_LEAGUES), 'leagues': BASKETBALL_LEAGUES})

            if path == '/api/bball/fixtures':
                raw_d = (qs.get('date') or [''])[0].strip()
                date_str = raw_d if re.match(r'^\d{8}-\d{8}$', raw_d) else raw_d.replace('-', '')
                league = (qs.get('league') or ['all'])[0].strip().lower()
                return self._send_json(fetch_bball_fixtures(date_str, league, cache_get, cache_set))

            if path == '/api/bball/daily-picks':
                date_str = (qs.get('date') or [''])[0].replace('-', '')
                return self._send_json(fetch_bball_daily_picks(date_str, cache_get, cache_set))

            if path.startswith('/api/bball/match/'):
                eid = path[len('/api/bball/match/'):].strip('/')
                lhint = (qs.get('league') or ['nba'])[0].strip().lower()
                try:
                    return self._send_json(fetch_deep_bball_match(eid, lhint, cache_get, cache_set))
                except ValueError as ve:
                    return self._send_json({'error': str(ve)}, 400)

            if path.startswith('/api/bball/standings/'):
                slug = path[len('/api/bball/standings/'):].strip('/').lower()
                if not RE_SLUG.match(slug):
                    return self._send_json({'error': 'Invalid basketball league slug'}, 400)
                return self._send_json(fetch_bball_standings(slug, cache_get, cache_set))

            if path == '/api/apibasketball/fixtures':
                key = (self.headers.get('X-ApiFootball-Key') or '').strip()
                if not key:
                    return self._send_json({'error': 'Add your API-Sports key in Settings to fetch 400+ extra global basketball leagues.'}, 400)
                dt = (qs.get('date') or [datetime.now(timezone.utc).strftime('%Y-%m-%d')])[0]
                return self._send_json(fetch_apibasketball_fixtures(dt, key))

            # ── Pro Quant Endpoints (Real Player Stats, Out-of-Sample Backtest, The Odds API) ──
            if path.startswith('/api/players/football/'):
                parts = path[len('/api/players/football/'):].strip('/').split('/')
                if len(parts) != 2 or not RE_SLUG.match(parts[0]) or not re.match(r'^\d{1,12}$', parts[1]):
                    return self._send_json({'error': 'Invalid slug or team ID'}, 400)
                return self._send_json(fetch_football_player_stats(parts[0].lower(), parts[1], cache_get, cache_set))

            if path.startswith('/api/players/basketball/'):
                parts = path[len('/api/players/basketball/'):].strip('/').split('/')
                if len(parts) != 2 or not RE_SLUG.match(parts[0]) or not re.match(r'^[A-Za-z0-9_-]{1,20}$', parts[1]):
                    return self._send_json({'error': 'Invalid slug or team ID'}, 400)
                return self._send_json(fetch_bball_player_stats(parts[0].lower(), parts[1], cache_get, cache_set))

            if path == '/api/backtest/leagues':
                return self._send_json(BACKTEST_LEAGUES)

            if path == '/api/backtest':
                sp = (qs.get('sport') or ['basketball'])[0].strip().lower()
                lg = (qs.get('league') or ['euroleague' if sp == 'basketball' else 'eng.1'])[0].strip().lower()
                return self._send_json(run_walkforward_backtest(sp, lg, cache_get, cache_set))

            if path == '/api/oddsapi/compare':
                key = (self.headers.get('X-OddsApi-Key') or '').strip()
                if not key:
                    return self._send_json({'error': 'Add your free The Odds API key in Settings (the-odds-api.com) to compare live multi-bookmaker lines.'}, 400)
                sp = (qs.get('sport') or ['nba'])[0].strip().lower()
                return self._send_json(fetch_odds_api_compare(sp, key))

            if path == '/api/fixtures':
                raw_d = (qs.get('date') or [''])[0].strip()
                date_str = raw_d if re.match(r'^\d{8}-\d{8}$', raw_d) else raw_d.replace('-', '')
                league = (qs.get('league') or ['all'])[0].strip().lower()
                return self._send_json(fetch_fixtures(date_str, league))

            if path == '/api/daily-picks':
                date_str = (qs.get('date') or [''])[0].replace('-', '')
                return self._send_json(build_daily_picks(date_str))

            if path.startswith('/api/match/'):
                eid = path[len('/api/match/'):].strip('/')
                if not RE_EVENT_ID.match(eid):
                    return self._send_json({'error': 'Invalid event ID'}, 400)
                lhint = (qs.get('league') or ['all'])[0].strip().lower()
                return self._send_json(fetch_deep_match(eid, lhint))

            if path.startswith('/api/standings/'):
                slug = path[len('/api/standings/'):].strip('/').lower()
                if not RE_SLUG.match(slug):
                    return self._send_json({'error': 'Invalid league slug'}, 400)
                return self._send_json(fetch_standings_cached(slug))

            if path == '/api/journal':
                return self._send_json({'entries': list_journal()})

            if path == '/api/apifootball/fixtures':
                key = (self.headers.get('X-ApiFootball-Key') or '').strip()
                if not key:
                    return self._send_json({'error': 'Pass your free API-Football key in Settings to fetch 1,100+ extra minor leagues.'}, 400)
                dt = (qs.get('date') or [datetime.now(timezone.utc).strftime('%Y-%m-%d')])[0]
                if not RE_ISO_DATE.match(dt):
                    return self._send_json({'error': 'Invalid date format (YYYY-MM-DD)'}, 400)
                data = http_get_json(f'https://v3.football.api-sports.io/fixtures?date={dt}', timeout=12, headers={'x-apisports-key': key})
                items = []
                for r in (data.get('response') or [])[:400]:
                    fx = r.get('fixture') or {}
                    lg = r.get('league') or {}
                    tms = r.get('teams') or {}
                    gls = r.get('goals') or {}
                    items.append({
                        'id': f"af_{fx.get('id')}",
                        'date': fx.get('date'),
                        'league': f"{lg.get('country', '')} · {lg.get('name', '')}".strip(' ·'),
                        'leagueLogo': lg.get('logo', ''),
                        'status': (fx.get('status') or {}).get('short', 'NS'),
                        'home': (tms.get('home') or {}).get('name', 'Home'),
                        'away': (tms.get('away') or {}).get('name', 'Away'),
                        'homeLogo': (tms.get('home') or {}).get('logo', ''),
                        'awayLogo': (tms.get('away') or {}).get('logo', ''),
                        'scoreH': gls.get('home'),
                        'scoreA': gls.get('away'),
                    })
                return self._send_json({'date': dt, 'count': len(items), 'fixtures': items})

            # Static files
            if path in ('/', '/index.html'):
                return self._send_file(STATIC_DIR / 'index.html')

            rel = path.lstrip('/')
            target = (STATIC_DIR / rel).resolve()
            if str(target).startswith(str(STATIC_DIR.resolve())) and target.is_file():
                return self._send_file(target)

            return self._send_json({'error': 'Not found'}, 404)
        except urllib.error.HTTPError as he:
            return self._send_json({'error': f'Upstream feed returned HTTP {he.code}'}, 502)
        except Exception as exc:
            return self._send_json({'error': str(exc)}, 500)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        try:
            body = self._read_body_json()
            if path == '/api/ai-chat':
                q = str(body.get('question') or '').strip()
                ctx = body.get('context') or {}
                if not q:
                    return self._send_json({'error': 'Empty question'}, 400)
                oai_key = (self.headers.get('X-OpenAI-Key') or '').strip()
                is_bb = (ctx.get('sport') == 'basketball')
                fallback_fn = answer_basketball_ai_chat if is_bb else answer_ai_chat
                engine_used = 'PitchIQ Quant AI'
                if oai_key:
                    try:
                        reply = optional_openai_chat(oai_key, q, ctx)
                        engine_used = 'OpenAI + PitchIQ 12-Factor'
                    except Exception:
                        reply = fallback_fn(q, ctx) + "\n\n_(OpenAI key call failed — answered using built-in PitchIQ Quant AI.)_"
                else:
                    reply = fallback_fn(q, ctx)
                return self._send_json({'reply': reply, 'engine': engine_used})

            if path == '/api/journal':
                eid = str(body.get('id') or f"j_{int(time.time()*1000)}")
                sport_val = 'basketball' if body.get('sport') == 'basketball' else 'football'
                with _db_lock:
                    con = sqlite3.connect(DB_PATH)
                    con.execute(
                        """INSERT OR REPLACE INTO journal
                           (id, event_id, league_slug, league_name, date, home, away, pH, pD, pA, xgH, xgA,
                            pick, pick_odds, stake, actual_h, actual_a, settled, is_sample, created_at, sport, closing_odds)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                        (
                            eid[:48],
                            str(body.get('eventId') or '')[:32],
                            str(body.get('leagueSlug') or '')[:48],
                            str(body.get('league') or ('Basketball' if sport_val == 'basketball' else 'Football'))[:80],
                            str(body.get('date') or datetime.now(timezone.utc).strftime('%Y-%m-%d'))[:20],
                            str(body.get('home') or 'Home')[:80],
                            str(body.get('away') or 'Away')[:80],
                            float(body.get('pH', 0.50 if sport_val == 'basketball' else 0.34)),
                            float(body.get('pD', 0.0 if sport_val == 'basketball' else 0.33)),
                            float(body.get('pA', 0.50 if sport_val == 'basketball' else 0.33)),
                            float(body.get('xgH', 100.0 if sport_val == 'basketball' else 1.2)),
                            float(body.get('xgA', 98.0 if sport_val == 'basketball' else 1.1)),
                            str(body.get('pick') or 'Home')[:60],
                            max(1.01, float(body.get('pickOdds', 2.0))),
                            max(0.05, float(body.get('stake', 1.0))),
                            None if body.get('actualH') is None else int(body['actualH']),
                            None if body.get('actualA') is None else int(body['actualA']),
                            1 if body.get('settled') else 0,
                            0,
                            time.time(),
                            sport_val,
                            None if body.get('closingOdds') in (None, '') else max(1.01, float(body['closingOdds'])),
                        ),
                    )
                    con.commit()
                    con.close()
                return self._send_json({'ok': True, 'id': eid, 'entries': list_journal()}, 201)

            if path == '/api/journal/auto-settle':
                return self._send_json(auto_settle_journal())

            return self._send_json({'error': 'Not found'}, 404)
        except Exception as exc:
            return self._send_json({'error': str(exc)}, 500)

    def do_PATCH(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith('/api/journal/'):
            jid = parsed.path[len('/api/journal/'):].strip('/')
            try:
                body = self._read_body_json()
                with _db_lock:
                    con = sqlite3.connect(DB_PATH)
                    if 'closingOdds' in body and 'actualH' not in body:
                        co = None if body['closingOdds'] in (None, '') else float(body['closingOdds'])
                        if co is not None and (co < 1.01 or co > 200):
                            con.close()
                            return self._send_json({'error': 'Invalid closing odds'}, 400)
                        con.execute("UPDATE journal SET closing_odds=? WHERE id=?", (co, jid))
                    else:
                        sh = int(body['actualH'])
                        sa = int(body['actualA'])
                        if sh < 0 or sa < 0 or sh > 260 or sa > 260:
                            con.close()
                            return self._send_json({'error': 'Invalid score'}, 400)
                        if 'closingOdds' in body and body['closingOdds'] not in (None, ''):
                            co = max(1.01, float(body['closingOdds']))
                            con.execute("UPDATE journal SET actual_h=?, actual_a=?, settled=1, closing_odds=? WHERE id=?", (sh, sa, co, jid))
                        else:
                            con.execute("UPDATE journal SET actual_h=?, actual_a=?, settled=1 WHERE id=?", (sh, sa, jid))
                    con.commit()
                    con.close()
                return self._send_json({'ok': True, 'entries': list_journal()})
            except Exception as exc:
                return self._send_json({'error': str(exc)}, 400)
        return self._send_json({'error': 'Not found'}, 404)

    def do_DELETE(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == '/api/journal/samples':
            with _db_lock:
                con = sqlite3.connect(DB_PATH)
                con.execute("DELETE FROM journal WHERE is_sample=1")
                con.commit()
                con.close()
            return self._send_json({'ok': True, 'entries': list_journal()})
        if parsed.path.startswith('/api/journal/'):
            jid = parsed.path[len('/api/journal/'):].strip('/')
            with _db_lock:
                con = sqlite3.connect(DB_PATH)
                con.execute("DELETE FROM journal WHERE id=?", (jid,))
                con.commit()
                con.close()
            return self._send_json({'ok': True, 'entries': list_journal()})
        return self._send_json({'error': 'Not found'}, 404)

    def log_message(self, fmt, *args):
        pass


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == '__main__':
    port = int(os.environ.get('PORT', '8080'))
    srv = ThreadedHTTPServer(('0.0.0.0', port), PitchIQServerHandler)
    print(f'PitchIQ Live AI server listening on http://0.0.0.0:{port} ({len(LEAGUE_CATALOG)} football + {len(BASKETBALL_LEAGUES)} basketball leagues loaded)', flush=True)
    srv.serve_forever()
