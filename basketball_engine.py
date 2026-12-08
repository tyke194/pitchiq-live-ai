"""
PitchIQ Live AI — Basketball Quantitative Engine (Python 3 stdlib only).
Tempo-free Gaussian Score & Margin Model + Overtime Adjustment + Batch Scanner +
AI Scouting Report + Free Deterministic Basketball AI Analyst.
"""

import math
from model_engine import clamp, american_to_decimal, remove_vig

SQRT2 = math.sqrt(2.0)


def norm_cdf(x):
    """Standard normal cumulative distribution function via math.erf."""
    return 0.5 * (1.0 + math.erf(x / SQRT2))


BASKETBALL_LEAGUES = [
    {
        'id': 'nba', 'slug': 'nba', 'source': 'espn',
        'name': 'NBA', 'shortName': 'NBA', 'abbr': 'NBA',
        'region': 'Americas', 'priority': 1, 'isTournament': False,
        'logo': 'https://a.espncdn.com/i/teamlogos/leagues/500/nba.png',
        'avgPts': 114.2, 'hca': 2.8, 'sigmaM': 12.1, 'sigmaT': 17.6, 'avgPace': 99.5, 'periods': 4, 'periodMin': 12,
    },
    {
        'id': 'euroleague', 'slug': 'euroleague', 'source': 'euroleague', 'compCode': 'E', 'seasonCode': 'E2026',
        'name': 'EuroLeague', 'shortName': 'EuroLeague', 'abbr': 'EL',
        'region': 'Europe', 'priority': 2, 'isTournament': False,
        'logo': '',
        'avgPts': 83.2, 'hca': 3.3, 'sigmaM': 10.6, 'sigmaT': 14.5, 'avgPace': 71.5, 'periods': 4, 'periodMin': 10,
    },
    {
        'id': 'mens-college-basketball', 'slug': 'mens-college-basketball', 'source': 'espn', 'espnGroups': '50',
        'name': "NCAA Men's Basketball (D1)", 'shortName': "NCAA Men's", 'abbr': 'NCAAM',
        'region': 'Americas', 'priority': 3, 'isTournament': False,
        'logo': 'https://a.espncdn.com/i/espn/misc_logos/500/ncaa.png',
        'avgPts': 74.2, 'hca': 3.5, 'sigmaM': 11.1, 'sigmaT': 14.8, 'avgPace': 68.5, 'periods': 2, 'periodMin': 20,
    },
    {
        'id': 'eurocup', 'slug': 'eurocup', 'source': 'euroleague', 'compCode': 'U', 'seasonCode': 'U2026',
        'name': 'BKT EuroCup', 'shortName': 'EuroCup', 'abbr': 'EC',
        'region': 'Europe', 'priority': 4, 'isTournament': False,
        'logo': '',
        'avgPts': 82.4, 'hca': 3.1, 'sigmaM': 11.2, 'sigmaT': 15.0, 'avgPace': 72.5, 'periods': 4, 'periodMin': 10,
    },
    {
        'id': 'womens-college-basketball', 'slug': 'womens-college-basketball', 'source': 'espn', 'espnGroups': '50',
        'name': "NCAA Women's Basketball (D1)", 'shortName': "NCAA Women's", 'abbr': 'NCAAW',
        'region': 'Americas', 'priority': 5, 'isTournament': False,
        'logo': 'https://a.espncdn.com/i/espn/misc_logos/500/ncaa.png',
        'avgPts': 68.5, 'hca': 3.2, 'sigmaM': 12.6, 'sigmaT': 15.6, 'avgPace': 69.5, 'periods': 4, 'periodMin': 10,
    },
    {
        'id': 'nba-development', 'slug': 'nba-development', 'source': 'espn',
        'name': 'NBA G League', 'shortName': 'G League', 'abbr': 'GLG',
        'region': 'Americas', 'priority': 6, 'isTournament': False,
        'logo': 'https://a.espncdn.com/i/teamlogos/leagues/500/nba_gleague.png',
        'avgPts': 115.5, 'hca': 2.4, 'sigmaM': 13.0, 'sigmaT': 18.8, 'avgPace': 102.0, 'periods': 4, 'periodMin': 12,
    },
    {
        'id': 'nbl', 'slug': 'nbl', 'source': 'espn',
        'name': 'NBL Australia', 'shortName': 'NBL', 'abbr': 'NBL',
        'region': 'Asia & Oceania', 'priority': 7, 'isTournament': False,
        'logo': 'https://a.espncdn.com/i/teamlogos/leagues/500/nbl.png',
        'avgPts': 89.5, 'hca': 3.2, 'sigmaM': 11.4, 'sigmaT': 15.4, 'avgPace': 76.0, 'periods': 4, 'periodMin': 10,
    },
    {
        'id': 'wnba', 'slug': 'wnba', 'source': 'espn',
        'name': 'WNBA', 'shortName': 'WNBA', 'abbr': 'WNBA',
        'region': 'Americas', 'priority': 8, 'isTournament': False,
        'logo': 'https://a.espncdn.com/i/teamlogos/leagues/500/wnba.png',
        'avgPts': 82.0, 'hca': 2.6, 'sigmaM': 10.8, 'sigmaT': 14.4, 'avgPace': 78.5, 'periods': 4, 'periodMin': 10,
    },
    {
        'id': 'acb', 'slug': 'acb', 'source': 'espn',
        'name': 'ACB Copa del Rey', 'shortName': 'ACB Cup', 'abbr': 'ACB',
        'region': 'Europe', 'priority': 9, 'isTournament': True,
        'logo': '',
        'avgPts': 83.0, 'hca': 2.8, 'sigmaM': 10.9, 'sigmaT': 14.8, 'avgPace': 72.0, 'periods': 4, 'periodMin': 10,
    },
    {
        'id': 'fiba', 'slug': 'fiba', 'source': 'espn',
        'name': 'FIBA World Cup', 'shortName': 'FIBA WC', 'abbr': 'FIBA',
        'region': 'International', 'priority': 10, 'isTournament': True,
        'logo': '',
        'avgPts': 81.5, 'hca': 2.2, 'sigmaM': 12.0, 'sigmaT': 15.4, 'avgPace': 72.0, 'periods': 4, 'periodMin': 10,
    },
    {
        'id': 'mens-olympics-basketball', 'slug': 'mens-olympics-basketball', 'source': 'espn',
        'name': "Olympics Men's Basketball", 'shortName': 'Olympics M', 'abbr': 'OLY',
        'region': 'International', 'priority': 11, 'isTournament': True,
        'logo': '',
        'avgPts': 84.0, 'hca': 1.8, 'sigmaM': 12.2, 'sigmaT': 15.6, 'avgPace': 73.0, 'periods': 4, 'periodMin': 10,
    },
    {
        'id': 'womens-olympics-basketball', 'slug': 'womens-olympics-basketball', 'source': 'espn',
        'name': "Olympics Women's Basketball", 'shortName': 'Olympics W', 'abbr': 'OLYW',
        'region': 'International', 'priority': 12, 'isTournament': True,
        'logo': '',
        'avgPts': 74.5, 'hca': 1.8, 'sigmaM': 12.8, 'sigmaT': 15.5, 'avgPace': 71.0, 'periods': 4, 'periodMin': 10,
    },
    {
        'id': 'nba-summer-las-vegas', 'slug': 'nba-summer-las-vegas', 'source': 'espn',
        'name': 'NBA Las Vegas Summer League', 'shortName': 'NBA Summer', 'abbr': 'SUM',
        'region': 'Americas', 'priority': 13, 'isTournament': True,
        'logo': '',
        'avgPts': 90.0, 'hca': 0.0, 'sigmaM': 12.8, 'sigmaT': 16.5, 'avgPace': 82.0, 'periods': 4, 'periodMin': 10,
    },
]

BBALL_BY_SLUG = {x['slug']: x for x in BASKETBALL_LEAGUES}


def bball_league_profile(slug):
    lg = BBALL_BY_SLUG.get(slug) or BASKETBALL_LEAGUES[0]
    return {
        'id': lg['slug'],
        'name': lg['name'],
        'short': lg['shortName'],
        'avgPts': lg['avgPts'],
        'hca': lg['hca'],
        'sigmaM': lg['sigmaM'],
        'sigmaT': lg['sigmaT'],
        'avgPace': lg['avgPace'],
        'periods': lg['periods'],
        'periodMin': lg['periodMin'],
    }


def parse_wl_record(summary):
    """Parse basketball W-L string like '14-8' -> {w, l, gp, wpct}."""
    if not summary or '-' not in str(summary):
        return None
    parts = str(summary).strip().split('-')
    if len(parts) < 2:
        return None
    try:
        w, l = int(parts[0]), int(parts[1])
        gp = w + l
        if gp <= 0:
            return None
        return {'w': w, 'l': l, 'gp': gp, 'wpct': w / gp}
    except ValueError:
        return None


def parse_bball_odds(odds_list):
    """Extract normalized spread (home perspective: negative = home favored), total, and moneyline."""
    if not odds_list:
        return None
    for item in odds_list:
        if not isinstance(item, dict):
            continue
        prov = str(((item.get('provider') or {}).get('name')) or 'Sportsbook')
        h_obj = item.get('homeTeamOdds') or {}
        a_obj = item.get('awayTeamOdds') or {}
        h_ml = american_to_decimal(h_obj.get('moneyLine'))
        a_ml = american_to_decimal(a_obj.get('moneyLine'))

        # ESPN 'spread' field is from home perspective (e.g. +4.5 when away is favored BOS -4.5, -4.5 when home is favored)
        sp_raw = item.get('spread')
        home_spread = None
        if sp_raw is not None:
            try:
                home_spread = float(sp_raw)
            except (ValueError, TypeError):
                home_spread = None

        ou_line = item.get('overUnder')
        try:
            ou_line = float(ou_line) if ou_line is not None else None
        except (ValueError, TypeError):
            ou_line = None

        over_odds = american_to_decimal(item.get('overOdds')) or 1.91
        under_odds = american_to_decimal(item.get('underOdds')) or 1.91
        h_sp_odds = american_to_decimal(h_obj.get('spreadOdds')) or 1.91
        a_sp_odds = american_to_decimal(a_obj.get('spreadOdds')) or 1.91

        # If moneyline missing but spread exists, note it cleanly (don't fake bad ML)
        if home_spread is not None or ou_line is not None or (h_ml and a_ml):
            return {
                'provider': prov,
                'h': h_ml,
                'a': a_ml,
                'homeSpread': home_spread,
                'homeSpreadOdds': h_sp_odds,
                'awaySpreadOdds': a_sp_odds,
                'ouLine': ou_line,
                'overOdds': over_odds,
                'underOdds': under_odds,
                'details': str(item.get('details') or ''),
            }
    return None


def margin_to_win_prob(margin, sigma_m):
    """Home win probability (including OT — zero draws in basketball)."""
    return clamp(norm_cdf(margin / max(sigma_m, 4.0)), 0.015, 0.985)


def win_prob_to_margin(p, sigma_m):
    """Inverse normal approximation via binary search to convert vig-free ML prob into expected point margin."""
    p = clamp(p, 0.015, 0.985)
    lo, hi = -38.0, 38.0
    for _ in range(28):
        mid = 0.5 * (lo + hi)
        if norm_cdf(mid / sigma_m) < p:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def ot_probability(margin, sigma_m):
    """Approx probability regulation finishes tied (within [-0.5, +0.5] continuous margin band)."""
    p = norm_cdf((0.5 - margin) / sigma_m) - norm_cdf((-0.5 - margin) / sigma_m)
    return clamp(p * 1.65, 0.008, 0.115)


def quick_predict_basketball(home_info, away_info, odds_obj=None, slug='nba', standings_map=None, neutral=False):
    """
    Fast batch tempo-free Gaussian AI prediction for every basketball fixture worldwide.
    Returns projected scores (ptsH, ptsA), margin, total, ML win probs, spread cover, O/U prob, OT%, grade & EV.
    """
    lp = bball_league_profile(slug)
    avg_p = lp['avgPts']
    sig_m = lp['sigmaM']
    sig_t = lp['sigmaT']
    hca = 0.0 if neutral else lp['hca']
    data_signals = 0

    st_h = (standings_map or {}).get(str(home_info.get('id', '')))
    st_a = (standings_map or {}).get(str(away_info.get('id', '')))

    if st_h and st_a and st_h.get('gp', 0) >= 3 and st_a.get('gp', 0) >= 3:
        data_signals += 2
        sh = clamp(5.0 / (st_h['gp'] + 5.0), 0.12, 0.62)
        sa = clamp(5.0 / (st_a['gp'] + 5.0), 0.12, 0.62)
        pf_h = (1 - sh) * st_h['ppg'] + sh * avg_p
        pa_h = (1 - sh) * st_h['oppg'] + sh * avg_p
        pf_a = (1 - sa) * st_a['ppg'] + sa * avg_p
        pa_a = (1 - sa) * st_a['oppg'] + sa * avg_p
        raw_h = clamp(avg_p + (pf_h - avg_p) * 0.62 + (pa_a - avg_p) * 0.52 + hca * 0.52, avg_p * 0.62, avg_p * 1.42)
        raw_a = clamp(avg_p + (pf_a - avg_p) * 0.62 + (pa_h - avg_p) * 0.52 - hca * 0.48, avg_p * 0.62, avg_p * 1.42)
    else:
        rec_h = parse_wl_record(home_info.get('record'))
        rec_a = parse_wl_record(away_info.get('record'))
        diff = 0.0
        if rec_h and rec_a:
            data_signals += 1
            cw = clamp(min(rec_h['gp'], rec_a['gp']) / 12.0, 0.25, 1.0)
            diff = clamp((rec_h['wpct'] - rec_a['wpct']) * 16.5 * cw, -14.0, 14.0)
        raw_h = avg_p + (diff + hca) * 0.5
        raw_a = avg_p - (diff + hca) * 0.5

    raw_margin = raw_h - raw_a
    raw_total = raw_h + raw_a

    # Blend with live DraftKings/ESPN spread, total, and moneyline when present
    margin = raw_margin
    total = raw_total
    mkt_ml = None
    has_full_st = bool(st_h and st_a and st_h.get('gp', 0) >= 8 and st_a.get('gp', 0) >= 8)

    if odds_obj:
        w_mkt = 0.60 if has_full_st else 0.78
        mkt_margin = None
        if odds_obj.get('homeSpread') is not None:
            # homeSpread -4.5 means home expected to win by +4.5
            mkt_margin = -float(odds_obj['homeSpread'])
            data_signals += 2
        elif odds_obj.get('h') and odds_obj.get('a'):
            mkt_ml = remove_vig([odds_obj['h'], odds_obj['a']])
            if mkt_ml:
                mkt_margin = win_prob_to_margin(mkt_ml['fairProbs'][0], sig_m)
                data_signals += 2

        if mkt_ml is None and odds_obj.get('h') and odds_obj.get('a'):
            mkt_ml = remove_vig([odds_obj['h'], odds_obj['a']])

        if mkt_margin is not None:
            margin = raw_margin * (1.0 - w_mkt) + mkt_margin * w_mkt
            # Prevent huge unrealistic quick-scan discrepancies against sharp spreads
            if abs(margin - mkt_margin) > 4.2:
                margin = mkt_margin + math.copysign(4.2, margin - mkt_margin)

        if odds_obj.get('ouLine') is not None:
            ou_l = float(odds_obj['ouLine'])
            total = raw_total * (1.0 - w_mkt * 0.85) + ou_l * (w_mkt * 0.85)
            if abs(total - ou_l) > 6.5:
                total = ou_l + math.copysign(6.5, total - ou_l)

    pts_h = clamp(0.5 * (total + margin), avg_p * 0.55, avg_p * 1.50)
    pts_a = clamp(0.5 * (total - margin), avg_p * 0.55, avg_p * 1.50)

    pH = margin_to_win_prob(margin, sig_m)
    pA = 1.0 - pH
    p_ot = ot_probability(margin, sig_m)

    # Active lines (live book line or rounded fair line)
    sp_line = odds_obj['homeSpread'] if (odds_obj and odds_obj.get('homeSpread') is not None) else round(-margin * 2.0) / 2.0
    ou_line = odds_obj['ouLine'] if (odds_obj and odds_obj.get('ouLine') is not None) else round(total * 2.0) / 2.0

    # P(Home covers sp_line) = P(Margin + sp_line > 0) = P(M > -sp_line)
    p_home_cov = clamp(1.0 - norm_cdf((-sp_line - margin) / sig_m), 0.05, 0.95)
    p_away_cov = 1.0 - p_home_cov
    p_over = clamp(1.0 - norm_cdf((ou_line - total) / sig_t), 0.05, 0.95)
    p_under = 1.0 - p_over

    # Best EV across realistic spread, total & moneyline
    best_ev = None
    if odds_obj:
        cands = []
        hc = home_info.get('abbr') or 'HOME'
        ac = away_info.get('abbr') or 'AWAY'
        if odds_obj.get('homeSpread') is not None:
            hsp_str = f"{hc} {sp_line:+.1f}"
            asp_str = f"{ac} {-sp_line:+.1f}"
            cands.append(('Spread', hsp_str, p_home_cov, odds_obj.get('homeSpreadOdds', 1.91)))
            cands.append(('Spread', asp_str, p_away_cov, odds_obj.get('awaySpreadOdds', 1.91)))
        if odds_obj.get('ouLine') is not None:
            cands.append(('Total', f"O {ou_line:.1f}", p_over, odds_obj.get('overOdds', 1.91)))
            cands.append(('Total', f"U {ou_line:.1f}", p_under, odds_obj.get('underOdds', 1.91)))
        if odds_obj.get('h') and 1.15 <= odds_obj['h'] <= 5.50:
            cands.append(('Moneyline', f"{hc} ML", pH, odds_obj['h']))
        if odds_obj.get('a') and 1.15 <= odds_obj['a'] <= 5.50:
            cands.append(('Moneyline', f"{ac} ML", pA, odds_obj['a']))

        ev_rows = []
        for mkt_name, code, mp, bo in cands:
            ev = (mp * bo - 1.0) * 100.0
            if ev <= 14.0:
                ev_rows.append({'label': mkt_name, 'code': code, 'modelP': round(mp, 4), 'odds': bo, 'evPct': round(ev, 1)})
        if ev_rows:
            ev_rows.sort(key=lambda x: x['evPct'], reverse=True)
            best_ev = ev_rows[0]

    # Primary concise AI pick
    hc = home_info.get('abbr') or 'H'
    ac = away_info.get('abbr') or 'A'
    if pH >= 0.62:
        ai_pick, ai_type, ai_p = f"{hc} ML", 'h', pH
    elif pA >= 0.62:
        ai_pick, ai_type, ai_p = f"{ac} ML", 'a', pA
    elif p_home_cov >= 0.545:
        ai_pick, ai_type, ai_p = f"{hc} {sp_line:+.1f}", 'h', p_home_cov
    elif p_away_cov >= 0.545:
        ai_pick, ai_type, ai_p = f"{ac} {-sp_line:+.1f}", 'a', p_away_cov
    elif p_over >= 0.555:
        ai_pick, ai_type, ai_p = f"Over {ou_line:.1f}", 'o', p_over
    elif p_under >= 0.555:
        ai_pick, ai_type, ai_p = f"Under {ou_line:.1f}", 'd', p_under
    elif pH >= pA:
        ai_pick, ai_type, ai_p = f"Lean {hc} ML", 'h', pH
    else:
        ai_pick, ai_type, ai_p = f"Lean {ac} ML", 'a', pA

    conf = int(clamp(44 + data_signals * 9 + abs(pH - 0.5) * 48, 35, 91))
    grade = 'A' if (conf >= 76 and max(pH, pA) >= 0.62) else ('B' if conf >= 64 else ('C' if conf >= 52 else 'D'))

    return {
        'sport': 'basketball',
        'ptsH': round(pts_h, 1),
        'ptsA': round(pts_a, 1),
        'margin': round(margin, 1),
        'total': round(total, 1),
        'pH': round(pH, 4),
        'pA': round(pA, 4),
        'pOT': round(p_ot, 4),
        'spreadLine': sp_line,
        'pHomeCover': round(p_home_cov, 4),
        'pAwayCover': round(p_away_cov, 4),
        'ouLine': ou_line,
        'pOver': round(p_over, 4),
        'pUnder': round(p_under, 4),
        'sigmaM': sig_m,
        'sigmaT': sig_t,
        'topScore': f"{int(round(pts_h))}–{int(round(pts_a))}",
        'aiPick': ai_pick,
        'aiPickType': ai_type,
        'aiPickP': round(ai_p, 4),
        'confidence': conf,
        'grade': grade,
        'dataSignals': data_signals,
        'bestEv': best_ev,
    }


def answer_basketball_ai_chat(question, ctx):
    """Free deterministic quantitative basketball AI analyst grounded in live 12-factor state."""
    q = (question or '').lower().strip()
    h = ctx.get('homeName', 'Home')
    a = ctx.get('awayName', 'Away')
    hc = ctx.get('homeCode', 'HOM')
    ac = ctx.get('awayCode', 'AWY')
    lg = ctx.get('league', 'Basketball')
    pH = float(ctx.get('pH', 0.5)) * 100
    pA = float(ctx.get('pA', 0.5)) * 100
    ptsH = float(ctx.get('ptsH', 100.0))
    ptsA = float(ctx.get('ptsA', 98.0))
    margin = ptsH - ptsA
    tot = ptsH + ptsA
    sp_line = float(ctx.get('spreadLine', 0.0))
    p_hcov = float(ctx.get('pHomeCover', 0.5)) * 100
    ou_line = float(ctx.get('ouLine', tot))
    p_over = float(ctx.get('pOver', 0.5)) * 100
    p_ot = float(ctx.get('pOT', 0.04)) * 100
    conf = int(ctx.get('confidence', 60))
    pace = float(ctx.get('expPace', 96.0))
    restH = ctx.get('restH', 2)
    restA = ctx.get('restA', 2)
    b2bH = bool(ctx.get('b2bH', False))
    b2bA = bool(ctx.get('b2bA', False))
    injH = int(ctx.get('injCountH', 0))
    injA = int(ctx.get('injCountA', 0))
    impacts = ctx.get('topImpacts') or []
    best_ev = ctx.get('bestEv')

    fav = h if pH >= pA else a
    fav_p = max(pH, pA)
    fav_m = abs(margin)
    fair_sp = f"{hc} {-margin:+.1f}" if margin >= 0 else f"{ac} {margin:+.1f}"

    if any(k in q for k in ('tiktok', 'script', 'caption', 'video', 'post')):
        return (
            f"🎬 **30-Second Basketball Preview Script — {a} @ {h}**\n\n"
            f"**HOOK (0–4s):** \"{a} at {h} in {lg} — here's what our 12-factor basketball AI projects.\"\n"
            f"**NUMBERS (4–15s):** \"Model score sits at **{int(round(ptsH))}–{int(round(ptsA))}** "
            f"({hc} `{pH:.1f}%` vs {ac} `{pA:.1f}%`, projected total `{tot:.1f}` at `{pace:.1f}` pace).\"\n"
            f"**SPREAD & TOTAL (15–24s):** \"Fair line is **{fair_sp}**. Against `{sp_line:+.1f}`, "
            f"{hc if p_hcov >= 50 else ac} covers `{max(p_hcov, 100 - p_hcov):.1f}%`. "
            f"Total `{ou_line:.1f}` leans **{'Over' if p_over >= 50 else 'Under'}** (`{max(p_over, 100 - p_over):.1f}%`).\"\n"
            f"**OUTRO (24–30s):** \"Clarity `{conf}/100` — basketball has big 3-point variance, nothing is guaranteed. Who covers?\""
        )

    if any(k in q for k in ('spread', 'handicap', 'cover', 'margin', 'blowout')):
        side = f"{hc} {sp_line:+.1f}" if p_hcov >= 50 else f"{ac} {-sp_line:+.1f}"
        cov_p = max(p_hcov, 100 - p_hcov)
        edge_pts = margin + sp_line
        return (
            f"📏 **Spread & Margin Analysis — {h} vs {a}**\n"
            f"• Projected score: `{ptsH:.1f} – {ptsA:.1f}` (Fair line: **{fair_sp}**)\n"
            f"• Active spread `{hc} {sp_line:+.1f}`: model differs by `{edge_pts:+.1f} pts`\n"
            f"• Cover probabilities: {hc} `{sp_line:+.1f}` = **`{p_hcov:.1f}%`** · {ac} `{-sp_line:+.1f}` = **`{100 - p_hcov:.1f}%`**\n"
            f"• Lean: **{side}** (`{cov_p:.1f}%`) · Overtime chance: `{p_ot:.1f}%`\n"
            f"• Remember: a single late foul sequence or hot 3-point quarter shifts basketball margins by 6–10 points easily."
        )

    if any(k in q for k in ('over', 'under', 'total', 'pace', 'tempo', 'point', 'score')):
        diff_t = tot - ou_line
        return (
            f"🔥 **Totals & Pace Breakdown — {h} vs {a}**\n"
            f"• Projected combined score: **`{tot:.1f} pts`** (`{hc} {ptsH:.1f}` · `{ac} {ptsA:.1f}`)\n"
            f"• Projected game tempo: **`{pace:.1f}` possessions** per team\n"
            f"• Active line `{ou_line:.1f}` (diff `{diff_t:+.1f} pts`): **Over `{p_over:.1f}%`** · **Under `{100 - p_over:.1f}%`**\n"
            f"• Lean: **{'Over' if p_over >= 50 else 'Under'} {ou_line:.1f}** (`{max(p_over, 100 - p_over):.1f}%`)\n"
            f"• Note: Overtime adds ~18–22 extra points when triggered (OT probability `{p_ot:.1f}%`)."
        )

    if any(k in q for k in ('fatigue', 'rest', 'b2b', 'back', 'injur', 'lineup', 'out', 'hurt')):
        flags = []
        if b2bH:
            flags.append(f"⚠️ **{h}** is on a **back-to-back** (historically ~1.5–2.2 pts fatigue drag).")
        if b2bA:
            flags.append(f"⚠️ **{a}** is on a **back-to-back** (road B2Bs hurt 3P% & defensive transition most).")
        if injH or injA:
            flags.append(f"🏥 Reported injury counts: **{hc} `{injH}` listed** · **{ac} `{injA}` listed**. Toggle star absences in **12 Factors → Factor 04** if a late scratch drops!")
        if not flags:
            flags.append("Neither team has a major back-to-back flag turned on right now.")
        return (
            f"🔋 **Rest, Back-to-Back & Injury Check**\n"
            f"• Days rest: **{hc} `{restH}d`** vs **{ac} `{restA}d`**\n"
            + "\n".join(f"• {x}" for x in flags)
        )

    if any(k in q for k in ('upset', 'risk', 'danger', 'safe', 'dog', 'underdog', 'variance')):
        dog = a if pH >= pA else h
        dog_p = min(pH, pA)
        risks = [
            f"**{dog}** still wins roughly **1 in {max(1, round(100 / max(dog_p, 1)))}** times (`{dog_p:.1f}%`) in our Gaussian simulation.",
            "Modern basketball has high **3-point shooting variance**: a ±10% 3P% swing on 35 attempts equals ~10.5 points.",
        ]
        if b2bH or b2bA:
            risks.append("Back-to-back fatigue raises late-4th-quarter collapse risk.")
        if conf < 62:
            risks.append(f"Data clarity is modest (`{conf}/100`) — confirm starting lineups 30 minutes before tip-off.")
        return (
            f"⚠️ **Upset & Variance Audit — {h} vs {a}**\n"
            + "\n".join(f"• {r}" for r in risks)
            + "\n\n_Statistical simulation only — no pick is ever a lock._"
        )

    if any(k in q for k in ('value', 'ev', 'odd', 'bet', 'kelly', 'edge')):
        if best_ev:
            ev = float(best_ev.get('evPct', 0))
            verdict = "shows a modest mathematical edge" if ev >= 2.0 else "is basically in line with market vig (no strong edge — consider passing)"
            return (
                f"📈 **Value & Odds Check — {h} vs {a}**\n"
                f"• Top market vs entered book odds: **{best_ev.get('selection')}** @ `{best_ev.get('odds')}` "
                f"(Fair `{best_ev.get('fairOdds')}`, EV **`{ev:+.1f}%`**) — {verdict}.\n"
                f"• Always double-check late injury reports (especially star rests) before trusting any model edge over sharp bookmakers."
            )
        return "Enter or verify live sportsbook spread/total/moneyline odds in the **Value EV** sub-tab to run the vig remover & Kelly calculator."

    # Default executive explanation ("Why this pick?")
    drv_lines = ""
    if impacts:
        drv_lines = "\n• **Top factor drivers:**\n" + "\n".join(
            f"  – {x.get('name')}: **{hc if x.get('ptsNet', 0) >= 0 else ac} {abs(float(x.get('ptsNet', 0))):.1f} pts**"
            for x in impacts[:3]
        )
    return (
        f"Right now the 12-factor basketball AI favors **{fav}** (`{fav_p:.1f}%`, by `{fav_m:.1f} pts`) with a projected score of "
        f"**`{ptsH:.1f} – {ptsA:.1f}`** (Total `{tot:.1f}`, Clarity `{conf}/100`)."
        f"{drv_lines}\n"
        f"• **Key lines:** Fair spread `{fair_sp}` · Active spread `{hc} {sp_line:+.1f}` (`{p_hcov:.1f}%` cover) · "
        f"O/U `{ou_line:.1f}` (**{'Over' if p_over >= 50 else 'Under'} `{max(p_over, 100 - p_over):.1f}%`**) · OT `{p_ot:.1f}%`.\n\n"
        f"Ask me about *spread*, *over/under & pace*, *upset risks*, *injuries & B2B*, *value/odds*, or say *\"write a TikTok script\"*!"
    )
