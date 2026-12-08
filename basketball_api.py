"""
PitchIQ Live AI — Live Basketball Data Fetchers (ESPN + Official EuroLeague/EuroCup v2 + optional API-Basketball).
Python 3 stdlib only. All upstream payloads are treated as untrusted data.
"""

import concurrent.futures
from datetime import datetime, timezone, timedelta
import json
import re
import urllib.parse
import urllib.request

from model_engine import clamp
from basketball_engine import (
    BASKETBALL_LEAGUES,
    BBALL_BY_SLUG,
    bball_league_profile,
    parse_bball_odds,
    quick_predict_basketball,
)

RE_DATE = re.compile(r'^\d{8}(-\d{8})?$')
RE_ISO_DATE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
RE_SLUG = re.compile(r'^[a-z0-9._-]{2,40}$')
RE_EL_ID = re.compile(r'^el_([EU]20\d{2})_(\d{1,4})$')
RE_ESPN_ID = re.compile(r'^\d{4,15}$')
RE_HEX = re.compile(r'^[0-9a-fA-F]{6}$')


def _safe_hex(val, fallback):
    s = str(val or '').lstrip('#').strip()
    return f'#{s}' if RE_HEX.match(s) else fallback


def _http_json(url, timeout=10, headers=None):
    hdrs = {'User-Agent': 'PitchIQ-Live-AI/2.1', 'Accept': 'application/json'}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode('utf-8', 'replace'))


def _parse_date_range(date_str):
    if '-' in date_str:
        a, b = date_str.split('-', 1)
    else:
        a = b = date_str
    return f'{a[:4]}-{a[4:6]}-{a[6:8]}', f'{b[:4]}-{b[4:6]}-{b[6:8]}'


def _days_between(iso_a, iso_b):
    try:
        da = datetime.fromisoformat(str(iso_a)[:10])
        db = datetime.fromisoformat(str(iso_b)[:10])
        return abs((db - da).days)
    except Exception:
        return None


def _compute_bball_rest(l5_sorted_asc, kickoff_iso):
    if not l5_sorted_asc:
        return {'restDays': 2, 'b2b': False, 'games7d': 2, 'l5Ppg': None, 'l5Oppg': None}
    last_d = l5_sorted_asc[-1].get('date', '')
    diff = _days_between(last_d, kickoff_iso)
    rest = int(clamp(diff if diff is not None else 2, 1, 14))
    g7 = 0
    for g in l5_sorted_asc:
        dd = _days_between(g.get('date', ''), kickoff_iso)
        if dd is not None and 0 < dd <= 7:
            g7 += 1
    pfs = [g['pf'] for g in l5_sorted_asc if isinstance(g.get('pf'), (int, float))]
    pas = [g['pa'] for g in l5_sorted_asc if isinstance(g.get('pa'), (int, float))]
    return {
        'restDays': rest,
        'b2b': rest <= 1,
        'games7d': int(clamp(g7, 0, 5)),
        'l5Ppg': round(sum(pfs) / len(pfs), 1) if pfs else None,
        'l5Oppg': round(sum(pas) / len(pas), 1) if pas else None,
    }


def _fetch_euroleague_season(slug, cache_get, cache_set):
    """Fetch full EuroLeague/EuroCup season from official public API v2 & build live standings + game maps."""
    lg = BBALL_BY_SLUG.get(slug)
    if not lg or lg.get('source') != 'euroleague':
        return {'games': [], 'standings': {'groups': [], 'byTeamId': {}}, 'byCode': {}, 'teamLogs': {}}
    ck = f'el_season:{slug}'
    cached = cache_get(ck)
    if cached is not None:
        return cached

    comp = lg['compCode']
    season = lg['seasonCode']
    try:
        raw = _http_json(f'https://api-live.euroleague.net/v2/competitions/{comp}/seasons/{season}/games', timeout=10)
        games = raw.get('data') or []
    except Exception:
        out = {'games': [], 'standings': {'groups': [], 'byTeamId': {}}, 'byCode': {}, 'teamLogs': {}}
        cache_set(ck, out, 300)
        return out

    # Build standings & team match logs directly from played games
    stats = {}
    logs = {}
    by_code = {}

    def ensure_tm(club_obj):
        code = str(club_obj.get('code') or club_obj.get('tvCode') or 'TM')[:6].upper()
        if code not in stats:
            imgs = club_obj.get('images') or {}
            crest = str(imgs.get('crest') or '')
            stats[code] = {
                'id': code,
                'name': str(club_obj.get('abbreviatedName') or club_obj.get('name') or code),
                'fullName': str(club_obj.get('name') or code),
                'abbr': str(club_obj.get('tvCode') or code)[:4].upper(),
                'logo': crest if crest.startswith('https://') else '',
                'gp': 0, 'w': 0, 'l': 0, 'pf': 0, 'pa': 0, 'results': [],
            }
            logs[code] = []
        return code

    sorted_games = sorted(games, key=lambda x: str(x.get('utcDate') or x.get('date') or ''))
    for g in sorted_games:
        gcode = str(g.get('gameCode') or '')
        if gcode:
            by_code[gcode] = g
        loc = g.get('local') or {}
        rd = g.get('road') or {}
        lc = loc.get('club') or {}
        rc = rd.get('club') or {}
        if not lc.get('code') or not rc.get('code'):
            continue
        hc = ensure_tm(lc)
        ac = ensure_tm(rc)
        if g.get('played') and (loc.get('score', 0) > 0 or rd.get('score', 0) > 0):
            hs = int(loc.get('score') or 0)
            as_ = int(rd.get('score') or 0)
            dt = str(g.get('utcDate') or g.get('date') or '')
            sh, sa = stats[hc], stats[ac]
            sh['gp'] += 1; sa['gp'] += 1
            sh['pf'] += hs; sh['pa'] += as_
            sa['pf'] += as_; sa['pa'] += hs
            if hs >= as_:
                sh['w'] += 1; sa['l'] += 1
                sh['results'].append('W'); sa['results'].append('L')
                hr, ar = 'W', 'L'
            else:
                sa['w'] += 1; sh['l'] += 1
                sa['results'].append('W'); sh['results'].append('L')
                hr, ar = 'L', 'W'
            logs[hc].append({'date': dt, 'atVs': 'vs', 'opp': sa['name'], 'score': f'{hs}-{as_}', 'pf': hs, 'pa': as_, 'result': hr})
            logs[ac].append({'date': dt, 'atVs': '@', 'opp': sh['name'], 'score': f'{as_}-{hs}', 'pf': as_, 'pa': hs, 'result': ar})

    rows = []
    by_team = {}
    base_elo = 1690 if slug == 'euroleague' else 1580
    for code, s in stats.items():
        gp = s['gp']
        ppg = round(s['pf'] / gp, 1) if gp else lg['avgPts']
        oppg = round(s['pa'] / gp, 1) if gp else lg['avgPts']
        diff = round(ppg - oppg, 1) if gp else 0.0
        wpct = round(s['w'] / gp, 3) if gp else 0.500
        # Streak
        res = s['results']
        streak = '-'
        if res:
            last = res[-1]
            cnt = 0
            for ch in reversed(res):
                if ch == last:
                    cnt += 1
                else:
                    break
            streak = f'{last}{cnt}'
        shrink = gp / (gp + 6.0) if gp else 0.0
        elo = int(clamp(base_elo + shrink * ((wpct - 0.5) * 320 + diff * 12), 1320, 2020))
        row = {
            'id': code,
            'rank': 1,
            'totalTeams': len(stats),
            'name': s['name'],
            'abbr': s['abbr'],
            'logo': s['logo'],
            'gp': gp, 'w': s['w'], 'l': s['l'],
            'wpct': wpct,
            'pf': s['pf'], 'pa': s['pa'],
            'ppg': ppg, 'oppg': oppg, 'diff': diff,
            'streak': streak,
            'form': res[-5:],
            'eloEst': elo,
            'note': '', 'noteColor': '',
        }
        rows.append(row)

    rows.sort(key=lambda r: (-r['w'], -r['wpct'], -r['diff'], r['name']))
    for i, r in enumerate(rows):
        r['rank'] = i + 1
        if slug == 'euroleague':
            if i < 6:
                r['noteColor'] = '#10b981'
            elif i < 10:
                r['noteColor'] = '#38bdf8'
        by_team[r['id']] = r

    out = {
        'games': sorted_games,
        'standings': {
            'league': lg,
            'groups': [{'name': f"{lg['name']} Standings ({season})", 'rows': rows}] if rows else [],
            'byTeamId': by_team,
        },
        'byCode': by_code,
        'teamLogs': logs,
    }
    cache_set(ck, out, 600)
    return out


def fetch_bball_standings(slug, cache_get, cache_set):
    if not slug or not RE_SLUG.match(slug):
        return {'groups': [], 'byTeamId': {}}
    lg = BBALL_BY_SLUG.get(slug)
    if lg and lg.get('source') == 'euroleague':
        return _fetch_euroleague_season(slug, cache_get, cache_set)['standings']

    ck = f'bball_st:{slug}'
    cached = cache_get(ck)
    if cached is not None:
        return cached
    try:
        raw = _http_json(f'https://site.api.espn.com/apis/v2/sports/basketball/{slug}/standings', timeout=8)
    except Exception:
        out = {'groups': [], 'byTeamId': {}}
        cache_set(ck, out, 300)
        return out

    lp = bball_league_profile(slug)
    avg_p = lp['avgPts']
    base_elo = 1720 if slug == 'nba' else (1600 if slug in ('wnba', 'nbl') else 1540)
    children = raw.get('children') or []
    if not children and (raw.get('standings') or {}).get('entries'):
        children = [{'name': raw.get('name', 'Standings'), 'standings': raw['standings']}]

    groups = []
    by_team = {}
    for ch in children:
        entries = ((ch.get('standings') or {}).get('entries') or [])
        n_tm = len(entries)
        g_rows = []
        for idx, ent in enumerate(entries):
            tm = ent.get('team') or {}
            tid = str(tm.get('id', ''))
            smap = {}
            dmap = {}
            for s in (ent.get('stats') or []):
                nm = s.get('name')
                if nm:
                    smap[nm] = s.get('value')
                    dmap[nm] = s.get('displayValue')
            w = int(smap.get('wins') or 0)
            l = int(smap.get('losses') or 0)
            gp = w + l
            pf = int(smap.get('pointsFor') or 0)
            pa = int(smap.get('pointsAgainst') or 0)
            ppg = round(float(smap.get('avgPointsFor') or (pf / gp if gp else avg_p)), 1)
            oppg = round(float(smap.get('avgPointsAgainst') or (pa / gp if gp else avg_p)), 1)
            diff = round(float(smap.get('differential') if smap.get('differential') is not None else (ppg - oppg)), 1)
            wpct = round(float(smap.get('winPercent') or (w / gp if gp else 0.5)), 3)
            rank = int(smap.get('playoffSeed') or smap.get('rank') or (idx + 1))
            streak = str(dmap.get('streak') or '-')
            shrink = gp / (gp + 8.0) if gp else 0.0
            elo = int(clamp(base_elo + shrink * ((wpct - 0.5) * 340 + diff * 11), 1240, 2060))
            logos = tm.get('logos') or []
            logo = str(logos[0].get('href', '') if logos else '')
            note_col = (ent.get('note') or {}).get('color', '')
            row = {
                'id': tid,
                'rank': rank,
                'totalTeams': n_tm,
                'name': str(tm.get('shortDisplayName') or tm.get('displayName') or 'Team'),
                'abbr': str(tm.get('abbreviation') or 'TM')[:4].upper(),
                'logo': logo if logo.startswith('https://') else '',
                'gp': gp, 'w': w, 'l': l,
                'wpct': wpct,
                'pf': pf, 'pa': pa,
                'ppg': ppg, 'oppg': oppg, 'diff': diff,
                'streak': streak,
                'eloEst': elo,
                'note': str((ent.get('note') or {}).get('description') or ''),
                'noteColor': _safe_hex(note_col, '') if note_col else '',
            }
            g_rows.append(row)
            if tid:
                by_team[tid] = row
        if g_rows:
            g_rows.sort(key=lambda r: (r['rank'], -r['wpct'], -r['diff']))
            for i, r in enumerate(g_rows):
                r['rank'] = i + 1
            groups.append({'name': str(ch.get('name') or 'Standings'), 'rows': g_rows})

    out = {'league': lg or {'slug': slug, 'name': slug}, 'groups': groups, 'byTeamId': by_team}
    cache_set(ck, out, 900)
    return out


def _parse_espn_bball_event(ev, lg_obj, standings_map=None):
    comps = ev.get('competitions') or []
    if not comps:
        return None
    c = comps[0]
    competitors = c.get('competitors') or []
    if len(competitors) < 2:
        return None
    hc = next((x for x in competitors if x.get('homeAway') == 'home'), competitors[0])
    ac = next((x for x in competitors if x.get('homeAway') == 'away'), competitors[1])

    def mk_tm(tc, fb_col):
        tm = tc.get('team') or {}
        recs = tc.get('records') or []
        ov_rec = next((r.get('summary') for r in recs if r.get('type') == 'total' or r.get('name') == 'overall'), None)
        if not ov_rec and recs:
            ov_rec = recs[0].get('summary') or recs[0].get('displayValue') or ''
        sc_raw = tc.get('score')
        try:
            sc_i = int(float(sc_raw)) if sc_raw not in (None, '') else None
        except (ValueError, TypeError):
            sc_i = None
        ls = [str(x.get('displayValue') or int(float(x.get('value') or 0))) for x in (tc.get('linescores') or []) if x.get('displayValue') is not None or x.get('value') is not None]
        logo = str(tm.get('logo') or '')
        if not logo and tm.get('logos'):
            logo = str(tm['logos'][0].get('href', ''))
        rank_cur = (tc.get('curatedRank') or {}).get('current')
        rank_badge = f'#{rank_cur} ' if isinstance(rank_cur, int) and 1 <= rank_cur <= 25 else ''
        return {
            'id': str(tm.get('id', '')),
            'name': f"{rank_badge}{str(tm.get('shortDisplayName') or tm.get('displayName') or tm.get('name') or 'Team')}",
            'fullName': str(tm.get('displayName') or tm.get('name') or 'Team'),
            'abbr': str(tm.get('abbreviation') or 'TM')[:4].upper(),
            'logo': logo if logo.startswith('https://') else '',
            'c1': _safe_hex(tm.get('color'), fb_col),
            'c2': _safe_hex(tm.get('alternateColor'), '#1e293b'),
            'score': sc_i,
            'winner': bool(tc.get('winner', False)),
            'record': str(ov_rec or ''),
            'linescores': ls,
        }

    home = mk_tm(hc, '#10b981')
    away = mk_tm(ac, '#38bdf8')
    st_obj = c.get('status') or ev.get('status') or {}
    st_type = st_obj.get('type') or {}
    state = str(st_type.get('state') or 'pre')
    detail = str(st_type.get('shortDetail') or st_type.get('detail') or 'Scheduled')
    neutral = bool(c.get('neutralSite', False))
    odds = parse_bball_odds(c.get('odds'))
    pred = quick_predict_basketball(home, away, odds_obj=odds, slug=lg_obj['slug'], standings_map=standings_map, neutral=neutral)

    v_obj = c.get('venue') or {}
    v_addr = v_obj.get('address') or {}
    return {
        'id': str(ev.get('id', '')),
        'sport': 'basketball',
        'date': str(ev.get('date') or c.get('date') or ''),
        'name': f"{away['name']} @ {home['name']}",
        'league': {
            'id': lg_obj['id'],
            'slug': lg_obj['slug'],
            'name': lg_obj['name'],
            'shortName': lg_obj['shortName'],
            'region': lg_obj['region'],
            'priority': lg_obj['priority'],
            'logo': lg_obj.get('logo', ''),
            'isTournament': bool(lg_obj.get('isTournament', False)),
        },
        'status': {
            'state': state,
            'detail': detail,
            'completed': bool(st_type.get('completed', False)),
        },
        'venue': {
            'name': str(v_obj.get('fullName') or ''),
            'city': str(v_addr.get('city') or ''),
            'country': str(v_addr.get('country') or ''),
            'neutral': neutral,
        },
        'home': home,
        'away': away,
        'odds': odds,
        'prediction': pred,
    }


def _parse_euroleague_event(g, lg_obj, standings_map=None):
    loc = g.get('local') or {}
    rd = g.get('road') or {}
    lc = loc.get('club') or {}
    rc = rd.get('club') or {}
    hc = str(lc.get('code') or 'HOM')[:6].upper()
    ac = str(rc.get('code') or 'AWY')[:6].upper()
    played = bool(g.get('played', False))
    gs = str(g.get('gameStatus') or '').lower()
    if played:
        state, detail = 'post', 'Final'
    elif 'live' in gs or 'progress' in gs:
        state, detail = 'in', 'Live'
    else:
        state, detail = 'pre', str(g.get('roundName') or 'Scheduled')

    def mk_ls(part_obj):
        if not isinstance(part_obj, dict) or not played:
            return []
        vals = []
        for k in ('partials1', 'partials2', 'partials3', 'partials4'):
            v = part_obj.get(k)
            if v is not None:
                vals.append(str(int(v)))
        for k in ('extraPeriods',):
            ep = part_obj.get(k)
            if isinstance(ep, dict):
                for ev_v in ep.values():
                    if ev_v:
                        vals.append(str(int(ev_v)))
        return vals

    st_h = (standings_map or {}).get(hc)
    st_a = (standings_map or {}).get(ac)
    hs = int(loc.get('score') or 0) if (played or state == 'in') else None
    as_ = int(rd.get('score') or 0) if (played or state == 'in') else None

    home = {
        'id': hc,
        'name': str(lc.get('abbreviatedName') or lc.get('name') or hc),
        'fullName': str(lc.get('name') or hc),
        'abbr': str(lc.get('tvCode') or hc)[:4].upper(),
        'logo': str(((lc.get('images') or {}).get('crest')) or ''),
        'c1': '#10b981', 'c2': '#064e3b',
        'score': hs, 'winner': played and (hs or 0) > (as_ or 0),
        'record': f"{st_h['w']}-{st_h['l']}" if st_h and st_h['gp'] else '',
        'linescores': mk_ls(loc.get('partials')),
    }
    away = {
        'id': ac,
        'name': str(rc.get('abbreviatedName') or rc.get('name') or ac),
        'fullName': str(rc.get('name') or ac),
        'abbr': str(rc.get('tvCode') or ac)[:4].upper(),
        'logo': str(((rc.get('images') or {}).get('crest')) or ''),
        'c1': '#38bdf8', 'c2': '#0c4a6e',
        'score': as_, 'winner': played and (as_ or 0) > (hs or 0),
        'record': f"{st_a['w']}-{st_a['l']}" if st_a and st_a['gp'] else '',
        'linescores': mk_ls(rd.get('partials')),
    }
    neutral = bool(g.get('isNeutralVenue', False))
    pred = quick_predict_basketball(home, away, odds_obj=None, slug=lg_obj['slug'], standings_map=standings_map, neutral=neutral)
    v_obj = g.get('venue') or {}
    utc_d = str(g.get('utcDate') or g.get('date') or '')
    if utc_d and not utc_d.endswith('Z'):
        utc_d = utc_d[:19] + 'Z'

    return {
        'id': f"el_{lg_obj['seasonCode']}_{g.get('gameCode')}",
        'sport': 'basketball',
        'date': utc_d,
        'name': f"{home['name']} vs {away['name']}",
        'league': {
            'id': lg_obj['id'],
            'slug': lg_obj['slug'],
            'name': lg_obj['name'],
            'shortName': lg_obj['shortName'],
            'region': lg_obj['region'],
            'priority': lg_obj['priority'],
            'logo': lg_obj.get('logo', ''),
            'isTournament': False,
        },
        'status': {'state': state, 'detail': detail, 'completed': played},
        'venue': {
            'name': str(v_obj.get('name') or '').title(),
            'city': '',
            'country': '',
            'capacity': v_obj.get('capacity'),
            'neutral': neutral,
        },
        'home': home,
        'away': away,
        'odds': None,
        'prediction': pred,
    }


def fetch_bball_fixtures(date_str, league_slug, cache_get, cache_set):
    today_str = datetime.now(timezone.utc).strftime('%Y%m%d')
    if not date_str or not RE_DATE.match(date_str):
        date_str = today_str
    if league_slug != 'all' and league_slug not in BBALL_BY_SLUG:
        league_slug = 'all'

    ck = f'bball_fx:{league_slug}:{date_str}'
    cached = cache_get(ck)
    if cached is not None:
        return cached

    d_start, d_end = _parse_date_range(date_str)
    targets = [BBALL_BY_SLUG[league_slug]] if league_slug != 'all' else [
        BBALL_BY_SLUG[s] for s in ('nba', 'euroleague', 'mens-college-basketball', 'eurocup', 'womens-college-basketball', 'nba-development', 'nbl', 'wnba')
        if s in BBALL_BY_SLUG
    ]

    def grab_one(lg):
        out = []
        sl = lg['slug']
        if lg['source'] == 'euroleague':
            el = _fetch_euroleague_season(sl, cache_get, cache_set)
            st_map = el['standings']['byTeamId']
            for g in el['games']:
                gd = str(g.get('utcDate') or g.get('date') or '')[:10]
                if d_start <= gd <= d_end:
                    out.append(_parse_euroleague_event(g, lg, st_map))
            return out

        # ESPN basketball scoreboard
        grp_q = f"&groups={lg['espnGroups']}" if lg.get('espnGroups') else ''
        # Note: NBL throws 400 on date-range strings; only query single date or default scoreboard
        if sl == 'nbl' and '-' in date_str:
            url = f'https://site.api.espn.com/apis/site/v2/sports/basketball/{sl}/scoreboard?limit=100'
        else:
            url = f'https://site.api.espn.com/apis/site/v2/sports/basketball/{sl}/scoreboard?dates={date_str}{grp_q}&limit=300'
        try:
            data = _http_json(url, timeout=10)
        except Exception:
            if sl == 'nbl':
                try:
                    data = _http_json(f'https://site.api.espn.com/apis/site/v2/sports/basketball/{sl}/scoreboard', timeout=8)
                except Exception:
                    return []
            else:
                return []
        st_map = fetch_bball_standings(sl, cache_get, cache_set)['byTeamId'] if sl in ('nba', 'wnba', 'nba-development', 'nbl') else {}
        for ev in (data.get('events') or []):
            gd = str(ev.get('date') or '')[:10]
            if sl == 'nbl' and '-' not in date_str and gd != d_start:
                continue
            parsed = _parse_espn_bball_event(ev, lg, st_map)
            if parsed:
                out.append(parsed)
        return out

    events_out = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        for batch in ex.map(grab_one, targets):
            events_out.extend(batch)

    # Sort: live first, then league priority, then kickoff date
    state_ord = {'in': 0, 'pre': 1, 'post': 2}
    events_out.sort(key=lambda x: (state_ord.get(x['status']['state'], 1), x['league']['priority'], x['date']))

    lg_counts = {}
    live_cnt = 0
    odds_cnt = 0
    for e in events_out:
        if e['status']['state'] == 'in':
            live_cnt += 1
        if e.get('odds'):
            odds_cnt += 1
        sl = e['league']['slug']
        if sl not in lg_counts:
            lg_counts[sl] = dict(e['league'], count=0)
        lg_counts[sl]['count'] += 1

    payload = {
        'sport': 'basketball',
        'date': date_str,
        'league': league_slug,
        'fetchedAt': datetime.now(timezone.utc).isoformat(),
        'totalFixtures': len(events_out),
        'liveCount': live_cnt,
        'withOddsCount': odds_cnt,
        'leagues': sorted(lg_counts.values(), key=lambda x: (x['priority'], x['name'])),
        'fixtures': events_out,
    }
    ttl = 60 if (today_str in date_str or live_cnt > 0) else 420
    cache_set(ck, payload, ttl)
    return payload


def fetch_bball_daily_picks(date_str, cache_get, cache_set):
    fx = fetch_bball_fixtures(date_str, 'all', cache_get, cache_set)
    all_ev = fx['fixtures']
    pool = [e for e in all_ev if e['status']['state'] != 'post']
    mode = 'upcoming_and_live'
    if not pool:
        pool = all_ev
        mode = 'completed_review'

    high = sorted(
        pool,
        key=lambda e: (e['prediction']['confidence'], max(e['prediction']['pH'], e['prediction']['pA'])),
        reverse=True,
    )[:12]

    val = [e for e in pool if e['prediction'].get('bestEv') and e['prediction']['bestEv']['evPct'] >= 0.8]
    val.sort(key=lambda e: e['prediction']['bestEv']['evPct'], reverse=True)

    overs = sorted(pool, key=lambda e: (e['prediction']['pOver'], e['prediction']['total']), reverse=True)[:10]
    unders = sorted(pool, key=lambda e: (e['prediction']['pUnder'], -e['prediction']['total']), reverse=True)[:10]

    upsets = []
    for e in pool:
        od = e.get('odds') or {}
        pr = e['prediction']
        sp = od.get('homeSpread')
        if sp is not None and sp >= 4.0 and pr['pHomeCover'] >= 0.515:
            upsets.append((pr['pHomeCover'], e))
        elif sp is not None and sp <= -4.0 and pr['pAwayCover'] >= 0.515:
            upsets.append((pr['pAwayCover'], e))
        elif od.get('h') and od['h'] >= 2.40 and pr['pH'] >= 0.34:
            upsets.append((pr['pH'], e))
        elif od.get('a') and od['a'] >= 2.40 and pr['pA'] >= 0.34:
            upsets.append((pr['pA'], e))
    upsets.sort(key=lambda x: x[0], reverse=True)

    return {
        'sport': 'basketball',
        'date': fx['date'],
        'mode': mode,
        'scannedTotal': len(all_ev),
        'scannedPool': len(pool),
        'withOdds': fx['withOddsCount'],
        'highConfidence': high,
        'valueEdges': val[:12],
        'goalsOver': overs,
        'goalsUnder': unders,
        'upsetWatch': [x[1] for x in upsets[:10]],
        'disclaimer': 'Statistical tempo-free Gaussian AI estimates across global basketball leagues. Always verify late injury reports 30 min before tip-off — never guaranteed winning bets.',
    }


def _fetch_espn_team_l5(slug, team_id, kickoff_iso, cache_get, cache_set):
    if not team_id:
        return []
    ck = f'bball_l5:{slug}:{team_id}'
    cached = cache_get(ck)
    if cached is not None:
        return cached
    try:
        sch = _http_json(f'https://site.api.espn.com/apis/site/v2/sports/basketball/{slug}/teams/{team_id}/schedule', timeout=7)
    except Exception:
        cache_set(ck, [], 300)
        return []
    out = []
    for ev in (sch.get('events') or []):
        c = (ev.get('competitions') or [{}])[0]
        if not ((c.get('status') or {}).get('type') or {}).get('completed'):
            continue
        dt = str(ev.get('date') or '')
        if kickoff_iso and dt[:10] >= kickoff_iso[:10]:
            continue
        cmps = c.get('competitors') or []
        me = next((x for x in cmps if str((x.get('team') or {}).get('id', '')) == str(team_id)), None)
        opp = next((x for x in cmps if x is not me), None)
        if not me or not opp:
            continue
        try:
            pf = int(float((me.get('score') or {}).get('value') if isinstance(me.get('score'), dict) else me.get('score')))
            pa = int(float((opp.get('score') or {}).get('value') if isinstance(opp.get('score'), dict) else opp.get('score')))
        except Exception:
            continue
        otm = opp.get('team') or {}
        out.append({
            'date': dt,
            'atVs': 'vs' if me.get('homeAway') == 'home' else '@',
            'opp': str(otm.get('shortDisplayName') or otm.get('abbreviation') or 'Opp'),
            'score': f'{pf}-{pa}',
            'pf': pf, 'pa': pa,
            'result': 'W' if pf >= pa else 'L',
        })
    out.sort(key=lambda x: x['date'])
    res = out[-5:]
    cache_set(ck, res, 900)
    return res


def fetch_deep_bball_match(event_id, league_hint, cache_get, cache_set):
    ck = f'bball_match:{event_id}'
    cached = cache_get(ck)
    if cached is not None:
        return cached

    # Case 1: Official EuroLeague / EuroCup event
    m_el = RE_EL_ID.match(event_id)
    if m_el:
        season_code, gcode = m_el.group(1), m_el.group(2)
        slug = 'euroleague' if season_code.startswith('E') else 'eurocup'
        lg = BBALL_BY_SLUG[slug]
        lp = bball_league_profile(slug)
        el = _fetch_euroleague_season(slug, cache_get, cache_set)
        g = el['byCode'].get(gcode)
        if not g:
            raise ValueError('EuroLeague game not found')
        ev = _parse_euroleague_event(g, lg, el['standings']['byTeamId'])
        hc, ac = ev['home']['id'], ev['away']['id']
        st_h = el['standings']['byTeamId'].get(hc)
        st_a = el['standings']['byTeamId'].get(ac)
        l5_h_asc = [x for x in el['teamLogs'].get(hc, []) if x['date'][:10] < ev['date'][:10]][-5:]
        l5_a_asc = [x for x in el['teamLogs'].get(ac, []) if x['date'][:10] < ev['date'][:10]][-5:]
        rest_h = _compute_bball_rest(l5_h_asc, ev['date'])
        rest_a = _compute_bball_rest(l5_a_asc, ev['date'])
        refs = [str((g.get(k) or {}).get('name') or '') for k in ('referee1', 'referee2', 'referee3') if isinstance(g.get(k), dict) and g.get(k).get('name')]

        def mk_rates(st, rinfo):
            if st and st['gp'] >= 2:
                sh = clamp(4.0 / (st['gp'] + 4.0), 0.14, 0.6)
                ppg = round((1 - sh) * st['ppg'] + sh * lp['avgPts'], 1)
                oppg = round((1 - sh) * st['oppg'] + sh * lp['avgPts'], 1)
                elo = st['eloEst']
            else:
                ppg, oppg, elo = lp['avgPts'], lp['avgPts'], 1660
            return {'ppg': ppg, 'oppg': oppg, 'elo': elo, 'pace': lp['avgPace'], 'fgPct': 47.0, 'tpPct': 36.2, 'rpg': 34.5, 'apg': 18.2, 'tov': 12.1, 'spg': 6.8, 'bpg': 2.8}

        ev['league']['profile'] = lp
        ev['venue']['referee'] = ', '.join(refs[:3])
        ev['home'].update({
            'standings': st_h,
            'lastFive': list(reversed(l5_h_asc)),
            'form': [x['result'] for x in l5_h_asc][-5:],
            'rest': rest_h,
            'rates': mk_rates(st_h, rest_h),
            'injuries': [],
            'tag': f"#{st_h['rank']} · {st_h['w']}-{st_h['l']} ({st_h['streak']})" if st_h and st_h['gp'] else 'EuroLeague Club',
        })
        ev['away'].update({
            'standings': st_a,
            'lastFive': list(reversed(l5_a_asc)),
            'form': [x['result'] for x in l5_a_asc][-5:],
            'rest': rest_a,
            'rates': mk_rates(st_a, rest_a),
            'injuries': [],
            'tag': f"#{st_a['rank']} · {st_a['w']}-{st_a['l']} ({st_a['streak']})" if st_a and st_a['gp'] else 'EuroLeague Club',
        })
        ev['liveStats'] = []
        ev['leaders'] = []
        ev['dataBadges'] = [
            {'label': 'Official Standings', 'ok': bool(st_h and st_a)},
            {'label': 'Last 5 & Rest/B2B', 'ok': bool(l5_h_asc or l5_a_asc)},
            {'label': 'Arena Info', 'ok': bool(ev['venue'].get('name'))},
            {'label': 'Live Odds (Editable)', 'ok': False},
            {'label': 'Injury Report', 'ok': False},
        ]
        cache_set(ck, ev, 120)
        return ev

    # Case 2: ESPN Basketball event
    if not RE_ESPN_ID.match(event_id):
        raise ValueError('Invalid basketball event id')
    slug = league_hint if (league_hint in BBALL_BY_SLUG and BBALL_BY_SLUG[league_hint]['source'] == 'espn') else 'nba'
    lg = BBALL_BY_SLUG[slug]
    lp = bball_league_profile(slug)

    summ = _http_json(f'https://site.api.espn.com/apis/site/v2/sports/basketball/{slug}/summary?event={event_id}', timeout=10)
    hdr = summ.get('header') or {}
    comp = (hdr.get('competitions') or [{}])[0]
    kickoff_iso = str(comp.get('date') or '')
    neutral = bool(comp.get('neutralSite', False))
    st_type = (comp.get('status') or {}).get('type') or {}
    cmps = comp.get('competitors') or []
    hc = next((x for x in cmps if x.get('homeAway') == 'home'), cmps[0] if cmps else {})
    ac = next((x for x in cmps if x.get('homeAway') == 'away'), cmps[1] if len(cmps) > 1 else {})

    def base_tm(tc, fb):
        tm = tc.get('team') or {}
        logos = tm.get('logos') or []
        logo = str(tm.get('logo') or (logos[0].get('href', '') if logos else ''))
        recs = tc.get('record') or tc.get('records') or []
        rec_s = str(recs[0].get('displayValue') or recs[0].get('summary') or '') if recs else ''
        sc = tc.get('score')
        try:
            sc_i = int(float(sc)) if sc not in (None, '') else None
        except Exception:
            sc_i = None
        ls = [str(x.get('displayValue') or '') for x in (tc.get('linescores') or []) if x.get('displayValue') is not None]
        return {
            'id': str(tm.get('id', '')),
            'name': str(tm.get('shortDisplayName') or tm.get('displayName') or tm.get('name') or 'Team'),
            'fullName': str(tm.get('displayName') or tm.get('name') or 'Team'),
            'abbr': str(tm.get('abbreviation') or 'TM')[:4].upper(),
            'logo': logo if logo.startswith('https://') else '',
            'c1': _safe_hex(tm.get('color'), fb),
            'c2': _safe_hex(tm.get('alternateColor'), '#1e293b'),
            'score': sc_i,
            'record': rec_s,
            'linescores': ls,
        }

    home = base_tm(hc, '#10b981')
    away = base_tm(ac, '#38bdf8')

    # Fetch standings + both teams' Last-5 schedules IN PARALLEL!
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
        f_st = ex.submit(fetch_bball_standings, slug, cache_get, cache_set)
        f_lh = ex.submit(_fetch_espn_team_l5, slug, home['id'], kickoff_iso, cache_get, cache_set)
        f_la = ex.submit(_fetch_espn_team_l5, slug, away['id'], kickoff_iso, cache_get, cache_set)
        st_data = f_st.result()
        l5_h = f_lh.result()
        l5_a = f_la.result()

    st_h = st_data['byTeamId'].get(home['id'])
    st_a = st_data['byTeamId'].get(away['id'])
    rest_h = _compute_bball_rest(l5_h, kickoff_iso)
    rest_a = _compute_bball_rest(l5_a, kickoff_iso)

    # Boxscore team season / live stats
    bx_teams = ((summ.get('boxscore') or {}).get('teams') or [])
    live_stats = []
    tstats_h, tstats_a = {}, {}
    if len(bx_teams) == 2:
        t0, t1 = bx_teams[0], bx_teams[1]
        if str((t0.get('team') or {}).get('id', '')) != home['id']:
            t0, t1 = t1, t0
        for s in (t0.get('statistics') or []):
            tstats_h[s.get('name', '')] = (s.get('label', ''), s.get('displayValue', ''))
        for s in (t1.get('statistics') or []):
            tstats_a[s.get('name', '')] = (s.get('label', ''), s.get('displayValue', ''))
        for k in ('fieldGoalPct', 'threePointFieldGoalPct', 'freeThrowPct', 'totalRebounds', 'avgRebounds', 'assists', 'avgAssists', 'turnovers', 'avgTotalTurnovers', 'steals', 'avgSteals', 'blocks', 'avgBlocks', 'pointsInPaint', 'fastBreakPoints'):
            if k in tstats_h and k in tstats_a and len(live_stats) < 9:
                live_stats.append({'label': tstats_h[k][0] or k, 'home': tstats_h[k][1], 'away': tstats_a[k][1]})

    def num_stat(mp, keys, default):
        for k in keys:
            if k in mp:
                try:
                    return float(str(mp[k][1]).replace('%', '').split('-')[0].strip())
                except Exception:
                    pass
        return default

    # Injuries (REAL ESPN official injury report!)
    inj_h, inj_a = [], []
    for blk in (summ.get('injuries') or []):
        tid = str((blk.get('team') or {}).get('id', ''))
        arr = inj_h if tid == home['id'] else inj_a
        for it in (blk.get('injuries') or [])[:10]:
            ath = it.get('athlete') or {}
            det = it.get('details') or {}
            arr.append({
                'name': str(ath.get('shortName') or ath.get('displayName') or ''),
                'pos': str((ath.get('position') or {}).get('abbreviation') or ''),
                'status': str(it.get('status') or ''),
                'type': str(det.get('type') or it.get('shortComment') or '')[:60],
            })

    # Odds
    odds = parse_bball_odds(summ.get('pickcenter') or summ.get('odds') or comp.get('odds'))
    pred = quick_predict_basketball(home, away, odds_obj=odds, slug=slug, standings_map=st_data['byTeamId'], neutral=neutral)

    # Derive editable 12-factor initial rates
    avg_p = lp['avgPts']
    def mk_rates(st, rinfo, tmap):
        if st and st['gp'] >= 2:
            sh = clamp(5.0 / (st['gp'] + 5.0), 0.12, 0.58)
            ppg = (1 - sh) * st['ppg'] + sh * avg_p
            oppg = (1 - sh) * st['oppg'] + sh * avg_p
            elo = st['eloEst']
        elif rinfo['l5Ppg'] is not None:
            ppg = 0.52 * rinfo['l5Ppg'] + 0.48 * avg_p
            oppg = 0.52 * rinfo['l5Oppg'] + 0.48 * avg_p
            elo = int(clamp(1580 + (ppg - oppg) * 14, 1300, 1940))
        else:
            ppg = num_stat(tmap, ('avgPoints',), avg_p)
            oppg = num_stat(tmap, ('avgPointsAgainst',), avg_p)
            elo = 1600
        # Slight blend with L5 recent scoring if available
        if st and st['gp'] >= 4 and rinfo['l5Ppg'] is not None:
            ppg = 0.78 * ppg + 0.22 * rinfo['l5Ppg']
            oppg = 0.78 * oppg + 0.22 * rinfo['l5Oppg']
        pace_est = clamp(lp['avgPace'] * ((ppg + oppg) / (2.0 * avg_p)) ** 0.55, lp['avgPace'] * 0.85, lp['avgPace'] * 1.15)
        return {
            'ppg': round(clamp(ppg, avg_p * 0.62, avg_p * 1.42), 1),
            'oppg': round(clamp(oppg, avg_p * 0.62, avg_p * 1.42), 1),
            'elo': elo,
            'pace': round(pace_est, 1),
            'fgPct': round(clamp(num_stat(tmap, ('fieldGoalPct',), 46.5), 34.0, 58.0), 1),
            'tpPct': round(clamp(num_stat(tmap, ('threePointFieldGoalPct',), 35.8), 24.0, 46.0), 1),
            'rpg': round(clamp(num_stat(tmap, ('avgRebounds',), 43.0 if lp['periodMin'] == 12 else 35.5), 24.0, 56.0), 1),
            'apg': round(clamp(num_stat(tmap, ('avgAssists',), 25.5 if lp['periodMin'] == 12 else 15.0), 8.0, 34.0), 1),
            'tov': round(clamp(num_stat(tmap, ('avgTotalTurnovers',), 13.5 if lp['periodMin'] == 12 else 12.2), 7.0, 22.0), 1),
            'spg': round(clamp(num_stat(tmap, ('avgSteals',), 7.5), 3.0, 14.0), 1),
            'bpg': round(clamp(num_stat(tmap, ('avgBlocks',), 4.8), 1.0, 10.0), 1),
        }

    gi = summ.get('gameInfo') or {}
    v_obj = gi.get('venue') or {}
    v_addr = v_obj.get('address') or {}
    refs = [str((o or {}).get('fullName') or (o or {}).get('displayName') or '') for o in (gi.get('officials') or [])[:3]]
    city_l = str(v_addr.get('city') or '').lower()
    elev = 1609 if 'denver' in city_l else (1288 if 'salt lake' in city_l else (2240 if 'mexico' in city_l else 150))

    home.update({
        'standings': st_h,
        'lastFive': list(reversed(l5_h)),
        'form': [x['result'] for x in l5_h][-5:] if l5_h else ['W', 'L', 'W', 'L', 'W'],
        'rest': rest_h,
        'rates': mk_rates(st_h, rest_h, tstats_h),
        'injuries': inj_h,
        'tag': f"#{st_h['rank']} · {st_h['w']}-{st_h['l']} ({st_h['streak']})" if st_h else (home['record'] or 'Live Club'),
    })
    away.update({
        'standings': st_a,
        'lastFive': list(reversed(l5_a)),
        'form': [x['result'] for x in l5_a][-5:] if l5_a else ['L', 'W', 'L', 'W', 'L'],
        'rest': rest_a,
        'rates': mk_rates(st_a, rest_a, tstats_a),
        'injuries': inj_a,
        'tag': f"#{st_a['rank']} · {st_a['w']}-{st_a['l']} ({st_a['streak']})" if st_a else (away['record'] or 'Live Club'),
    })

    out = {
        'id': str(event_id),
        'sport': 'basketball',
        'date': kickoff_iso,
        'league': {
            'slug': slug, 'name': lg['name'], 'shortName': lg['shortName'],
            'region': lg['region'], 'logo': lg.get('logo', ''), 'profile': lp,
        },
        'status': {
            'state': str(st_type.get('state') or 'pre'),
            'detail': str(st_type.get('shortDetail') or st_type.get('detail') or 'Scheduled'),
            'completed': bool(st_type.get('completed', False)),
        },
        'venue': {
            'name': str(v_obj.get('fullName') or ''),
            'city': str(v_addr.get('city') or ''),
            'country': str(v_addr.get('state') or v_addr.get('country') or ''),
            'capacity': v_obj.get('capacity'),
            'elevation': elev,
            'referee': ', '.join([r for r in refs if r]),
            'neutral': neutral,
        },
        'home': home,
        'away': away,
        'odds': odds,
        'liveStats': live_stats,
        'prediction': pred,
        'dataBadges': [
            {'label': 'Live Standings', 'ok': bool(st_h or st_a)},
            {'label': 'Last 5 & B2B Rest', 'ok': bool(l5_h or l5_a)},
            {'label': 'Injury Report', 'ok': bool(summ.get('injuries'))},
            {'label': 'Live Spread / O-U', 'ok': bool(odds)},
            {'label': 'Team Boxscore Stats', 'ok': bool(live_stats)},
        ],
    }
    cache_set(ck, out, 45 if out['status']['state'] == 'in' else 180)
    return out


def fetch_apibasketball_fixtures(date_iso, api_key):
    if not RE_ISO_DATE.match(date_iso or ''):
        raise ValueError('Invalid date (YYYY-MM-DD required)')
    if not api_key:
        raise ValueError('Missing API-Sports key')
    raw = _http_json(
        f'https://v1.basketball.api-sports.io/games?date={date_iso}',
        timeout=12,
        headers={'x-apisports-key': api_key},
    )
    items = []
    for g in (raw.get('response') or [])[:300]:
        lg = g.get('league') or {}
        tms = g.get('teams') or {}
        sc = g.get('scores') or {}
        st = g.get('status') or {}
        items.append({
            'id': str(g.get('id', '')),
            'league': f"{(g.get('country') or {}).get('name', '')} · {lg.get('name', 'Basketball')}".strip(' ·'),
            'home': str((tms.get('home') or {}).get('name') or 'Home'),
            'away': str((tms.get('away') or {}).get('name') or 'Away'),
            'scoreH': (sc.get('home') or {}).get('total'),
            'scoreA': (sc.get('away') or {}).get('total'),
            'status': str(st.get('short') or st.get('long') or ''),
        })
    return {'date': date_iso, 'count': len(items), 'fixtures': items}


def check_bball_final_score(event_id, league_slug, cache_get, cache_set):
    """Return (score_h, score_a) if basketball event is final, else None."""
    try:
        m_el = RE_EL_ID.match(str(event_id or ''))
        if m_el:
            sc_code, gcode = m_el.group(1), m_el.group(2)
            sl = 'euroleague' if sc_code.startswith('E') else 'eurocup'
            el = _fetch_euroleague_season(sl, cache_get, cache_set)
            g = el['byCode'].get(gcode)
            if g and g.get('played'):
                return int((g.get('local') or {}).get('score') or 0), int((g.get('road') or {}).get('score') or 0)
            return None
        if RE_ESPN_ID.match(str(event_id or '')):
            sl = league_slug if (league_slug in BBALL_BY_SLUG and BBALL_BY_SLUG[league_slug]['source'] == 'espn') else 'nba'
            summ = _http_json(f'https://site.api.espn.com/apis/site/v2/sports/basketball/{sl}/summary?event={event_id}', timeout=7)
            comp = ((summ.get('header') or {}).get('competitions') or [{}])[0]
            if ((comp.get('status') or {}).get('type') or {}).get('completed'):
                cmps = comp.get('competitors') or []
                hc = next((x for x in cmps if x.get('homeAway') == 'home'), None)
                ac = next((x for x in cmps if x.get('homeAway') == 'away'), None)
                if hc and ac:
                    return int(float(hc.get('score'))), int(float(ac.get('score')))
    except Exception:
        pass
    return None
