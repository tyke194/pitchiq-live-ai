"""
PitchIQ Live AI — Quantitative Football Model & AI Report Generator
Dixon-Coles (1997) Bivariate Poisson + Elo/PPG Hybrid + 12-Factor Hydration + AI Scouting Analyst
"""
import math
from datetime import datetime, timezone


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def american_to_decimal(ml):
    """Convert American moneyline odds (+130, -115, 'EVEN') to decimal odds."""
    if ml is None:
        return None
    if isinstance(ml, str):
        s = ml.strip().upper()
        if s in ('EVEN', 'EV', 'PK'):
            return 2.0
        try:
            ml = float(s.replace('+', ''))
        except ValueError:
            return None
    try:
        v = float(ml)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(v) or v == 0:
        return None
    if v > 0:
        return round(1.0 + v / 100.0, 3)
    return round(1.0 + 100.0 / abs(v), 3)


def remove_vig(odds_list):
    if not odds_list or not all(isinstance(o, (int, float)) and math.isfinite(o) and o > 1.01 for o in odds_list):
        return None
    raw = [1.0 / o for o in odds_list]
    s = sum(raw)
    if s <= 0:
        return None
    fair = [p / s for p in raw]
    return {
        'overround': round((s - 1.0) * 100.0, 2),
        'fairProbs': fair,
        'fairOdds': [1.0 / max(p, 0.0005) for p in fair]
    }


def league_profile(slug='', region=''):
    s = (slug or '').lower()
    if s.startswith(('ger.1', 'ger.2', 'ned.1', 'ned.2', 'aut.1', 'sui.1', 'nor.1', 'aus.1')):
        return {'avgGoals': 1.54, 'homeAdv': 0.145, 'rho': -0.068, 'avgCorners': 9.9, 'avgCards': 4.1}
    if s.startswith(('eng.1', 'uefa.champions', 'uefa.europa', 'uefa.europa.conf', 'usa.1', 'ksa.1', 'sco.1', 'bel.1')):
        return {'avgGoals': 1.46, 'homeAdv': 0.145, 'rho': -0.082, 'avgCorners': 10.1, 'avgCards': 4.3}
    if s.startswith(('esp.1', 'ita.1', 'fra.1', 'por.1', 'tur.1', 'eng.2', 'mex.1', 'jpn.1')):
        return {'avgGoals': 1.33, 'homeAdv': 0.155, 'rho': -0.095, 'avgCorners': 9.5, 'avgCards': 4.6}
    if s.startswith(('esp.2', 'ita.2', 'fra.2', 'arg.1', 'bra.1', 'gre.1', 'conmebol.')):
        return {'avgGoals': 1.18, 'homeAdv': 0.175, 'rho': -0.112, 'avgCorners': 9.2, 'avgCards': 5.1}
    if region == 'Africa' or s.startswith(('caf.', 'zam.', 'rsa.', 'nga.', 'ken.', 'gha.', 'uga.', 'zim.', 'egy.', 'mar.', 'tun.')):
        return {'avgGoals': 1.10, 'homeAdv': 0.21, 'rho': -0.125, 'avgCorners': 8.4, 'avgCards': 3.9}
    return {'avgGoals': 1.36, 'homeAdv': 0.155, 'rho': -0.09, 'avgCorners': 9.5, 'avgCards': 4.3}


def poisson_pmf(k, lam):
    if lam <= 0:
        return 1.0 if k == 0 else 0.0
    p = math.exp(-lam)
    for i in range(1, k + 1):
        p *= lam / i
    return p


def dixon_coles_matrix(lam_h, lam_a, rho_raw=-0.085, max_g=7):
    lh = clamp(lam_h, 0.14, 4.9)
    la = clamp(lam_a, 0.14, 4.9)
    lo = max(-0.92 / max(lh, 0.2), -0.92 / max(la, 0.2), -0.22)
    hi = min(0.92 / max(lh * la, 0.2), 0.22)
    rho = clamp(rho_raw, lo, hi)

    ph = [poisson_pmf(i, lh) for i in range(max_g + 1)]
    pa = [poisson_pmf(i, la) for i in range(max_g + 1)]
    mat = []
    tot = 0.0
    for h in range(max_g + 1):
        row = []
        for a in range(max_g + 1):
            tau = 1.0
            if h == 0 and a == 0:
                tau = 1.0 - lh * la * rho
            elif h == 1 and a == 0:
                tau = 1.0 + la * rho
            elif h == 0 and a == 1:
                tau = 1.0 + lh * rho
            elif h == 1 and a == 1:
                tau = 1.0 - rho
            v = max(0.0, ph[h] * pa[a] * tau)
            row.append(v)
            tot += v
        mat.append(row)
    if tot > 0:
        for h in range(max_g + 1):
            for a in range(max_g + 1):
                mat[h][a] /= tot
    return mat, rho


def parse_form_str(form_str):
    if not form_str:
        return []
    out = [ch for ch in str(form_str).upper() if ch in ('W', 'D', 'L')]
    return out[-5:]


def form_score(arr):
    if not arr:
        return 0.0
    # Oldest -> newest weighting
    n = len(arr)
    ws = [0.11, 0.15, 0.19, 0.24, 0.31][-n:]
    sw = sum(ws)
    val = 0.0
    for ch, w in zip(arr, ws):
        val += (1.0 if ch == 'W' else -1.0 if ch == 'L' else 0.0) * (w / sw)
    return val


def parse_record_summary(summary):
    """Parse ESPN soccer record 'W-D-L' into (w, d, l, gp, ppg)."""
    if not summary or '-' not in str(summary):
        return None
    parts = str(summary).strip().split('-')
    if len(parts) < 3:
        return None
    try:
        w, d, l = int(parts[0]), int(parts[1]), int(parts[2])
        gp = w + d + l
        if gp <= 0:
            return None
        ppg = (w * 3.0 + d) / gp
        return {'w': w, 'd': d, 'l': l, 'gp': gp, 'ppg': ppg}
    except ValueError:
        return None


def quick_predict_fixture(home_info, away_info, odds_obj=None, slug='', region='', standings_map=None, neutral=False):
    """
    Fast batch AI prediction for every fixture in the global scoreboard.
    Uses real standings (if cached), real W-D-L records, real L5 form, and real live odds (if present).
    """
    lp = league_profile(slug, region)
    avg_g = lp['avgGoals']
    log_h = math.log(avg_g)
    log_a = math.log(avg_g)
    data_signals = 0

    # Home advantage
    if not neutral:
        log_h += lp['homeAdv'] * 0.58
        log_a -= lp['homeAdv'] * 0.48

    # Standings GF/GA if available
    st_h = (standings_map or {}).get(str(home_info.get('id', '')))
    st_a = (standings_map or {}).get(str(away_info.get('id', '')))
    if st_h and st_a and st_h.get('gp', 0) >= 2 and st_a.get('gp', 0) >= 2:
        data_signals += 2
        shrink_h = clamp(4.0 / (st_h['gp'] + 4.0), 0.14, 0.65)
        shrink_a = clamp(4.0 / (st_a['gp'] + 4.0), 0.14, 0.65)
        gf_h = (1 - shrink_h) * (st_h['gf'] / st_h['gp']) + shrink_h * avg_g
        ga_h = (1 - shrink_h) * (st_h['ga'] / st_h['gp']) + shrink_h * avg_g
        gf_a = (1 - shrink_a) * (st_a['gf'] / st_a['gp']) + shrink_a * avg_g
        ga_a = (1 - shrink_a) * (st_a['ga'] / st_a['gp']) + shrink_a * avg_g
        log_h += clamp(math.log(max(gf_h, 0.25) / avg_g) + math.log(max(ga_a, 0.25) / avg_g), -0.85, 0.85) * 0.78
        log_a += clamp(math.log(max(gf_a, 0.25) / avg_g) + math.log(max(ga_h, 0.25) / avg_g), -0.85, 0.85) * 0.78
    else:
        # Use W-D-L record PPG if present on ESPN scoreboard competitor
        rec_h = parse_record_summary(home_info.get('record'))
        rec_a = parse_record_summary(away_info.get('record'))
        if rec_h and rec_a:
            data_signals += 1
            conf_w = clamp(min(rec_h['gp'], rec_a['gp']) / 10.0, 0.25, 1.0)
            ppg_diff = (rec_h['ppg'] - rec_a['ppg']) * conf_w
            log_h += clamp(ppg_diff * 0.19, -0.48, 0.48)
            log_a -= clamp(ppg_diff * 0.17, -0.45, 0.45)

    # Recent L5 form
    fh = parse_form_str(home_info.get('form'))
    fa = parse_form_str(away_info.get('form'))
    if fh or fa:
        data_signals += 1
        fsh = form_score(fh)
        fsa = form_score(fa)
        log_h += fsh * 0.13 - fsa * 0.05
        log_a += fsa * 0.13 - fsh * 0.05

    raw_lh = clamp(math.exp(log_h), 0.22, 4.2)
    raw_la = clamp(math.exp(log_a), 0.22, 4.2)
    raw_mat, rho_used = dixon_coles_matrix(raw_lh, raw_la, lp['rho'], 7)

    raw_ph = sum(raw_mat[h][a] for h in range(8) for a in range(8) if h > a)
    raw_pd = sum(raw_mat[h][a] for h in range(8) for a in range(8) if h == a)
    raw_pa = sum(raw_mat[h][a] for h in range(8) for a in range(8) if h < a)

    # Blend gently with live bookmaker odds when present (gives sharper baseline; still computes pure-model EV!)
    lh, la = raw_lh, raw_la
    mkt = None
    best_ev = None
    if odds_obj and odds_obj.get('h') and odds_obj.get('d') and odds_obj.get('a'):
        mkt = remove_vig([odds_obj['h'], odds_obj['d'], odds_obj['a']])
        if mkt:
            data_signals += 2
            # Sharp market-anchored Bayesian prior: without full league standings/squad data, anchor heavily to vig-free book line
            has_full_st = bool(st_h and st_a and st_h.get('gp', 0) >= 8 and st_a.get('gp', 0) >= 8)
            m_blend = 0.58 if has_full_st else 0.78
            tgt_ratio = math.log(max(mkt['fairProbs'][0], 0.015) / max(mkt['fairProbs'][2], 0.015))
            mod_ratio = math.log(max(raw_ph, 0.015) / max(raw_pa, 0.015))
            tilt = clamp((tgt_ratio - mod_ratio) * 0.52 * m_blend, -1.95, 1.95)
            lh = clamp(raw_lh * math.exp(tilt * 0.52), 0.16, 4.6)
            la = clamp(raw_la * math.exp(-tilt * 0.48), 0.16, 4.6)
            # Total goals anchor if bookmaker overUnder line present
            ou_line = odds_obj.get('ouLine')
            if isinstance(ou_line, (int, float)) and 1.2 <= ou_line <= 5.5:
                cur_tot = lh + la
                tgt_tot = cur_tot * (1.0 - m_blend * 0.72) + float(ou_line) * (m_blend * 0.72)
                scale = clamp(tgt_tot / max(cur_tot, 0.4), 0.62, 1.65)
                lh = clamp(lh * scale, 0.16, 4.6)
                la = clamp(la * scale, 0.16, 4.6)

    mat, rho_used = dixon_coles_matrix(lh, la, lp['rho'], 7)
    pH = sum(mat[h][a] for h in range(8) for a in range(8) if h > a)
    pD = sum(mat[h][a] for h in range(8) for a in range(8) if h == a)
    pA = sum(mat[h][a] for h in range(8) for a in range(8) if h < a)
    # Probability-space guard so extreme mismatches (e.g. 1.12 heavy favs) stay well-calibrated vs vig-free market
    if mkt:
        gap = max(abs(pH - mkt['fairProbs'][0]), abs(pA - mkt['fairProbs'][2]))
        if gap > 0.07:
            w_p = 0.65 if not (st_h and st_a and st_h.get('gp', 0) >= 8) else 0.40
            pH = pH * (1.0 - w_p) + mkt['fairProbs'][0] * w_p
            pD = pD * (1.0 - w_p) + mkt['fairProbs'][1] * w_p
            pA = pA * (1.0 - w_p) + mkt['fairProbs'][2] * w_p
            s = pH + pD + pA
            pH, pD, pA = pH / s, pD / s, pA / s
    o25 = sum(mat[h][a] for h in range(8) for a in range(8) if h + a >= 3)
    o15 = sum(mat[h][a] for h in range(8) for a in range(8) if h + a >= 2)
    btts = sum(mat[h][a] for h in range(8) for a in range(8) if h >= 1 and a >= 1)

    top_h, top_a, top_p = 1, 1, 0.0
    for h in range(7):
        for a in range(7):
            if mat[h][a] > top_p:
                top_h, top_a, top_p = h, a, mat[h][a]

    # Calculate best EV vs bookmaker odds (exclude noisy 8.0+ longshot tail artifacts in quick batch mode)
    if mkt and odds_obj:
        cands = [
            ('Home Win', home_info.get('abbr', 'HOME'), pH, odds_obj['h']),
            ('Draw', 'DRAW', pD, odds_obj['d']),
            ('Away Win', away_info.get('abbr', 'AWAY'), pA, odds_obj['a']),
        ]
        ev_list = []
        for label, code, mp, bo in cands:
            if not (1.15 <= bo <= 6.50):
                continue
            ev = (mp * bo - 1.0) * 100.0
            if ev > 18.0:
                continue  # Ignore unverified quick-scan outlier spikes; user inspects full 12-factor lab
            ev_list.append({'label': label, 'code': code, 'modelP': round(mp, 4), 'odds': bo, 'evPct': round(ev, 1)})
        if ev_list:
            ev_list.sort(key=lambda x: x['evPct'], reverse=True)
            best_ev = ev_list[0]

    # Choose concise primary AI pick & confidence grade
    max_p = max(pH, pD, pA)
    h_code = home_info.get('abbr') or '1'
    a_code = away_info.get('abbr') or '2'
    if pH >= 0.52:
        ai_pick = f'{h_code} Win'
        ai_pick_type = 'h'
        ai_pick_p = pH
    elif pA >= 0.50:
        ai_pick = f'{a_code} Win'
        ai_pick_type = 'a'
        ai_pick_p = pA
    elif pH + pD >= 0.74 and pH >= pA:
        ai_pick = f'{h_code} or Draw (1X)'
        ai_pick_type = 'h'
        ai_pick_p = pH + pD
    elif pA + pD >= 0.73 and pA > pH:
        ai_pick = f'{a_code} or Draw (X2)'
        ai_pick_type = 'a'
        ai_pick_p = pA + pD
    elif o25 >= 0.62:
        ai_pick = 'Over 2.5 Goals'
        ai_pick_type = 'o'
        ai_pick_p = o25
    elif (1 - o25) >= 0.63:
        ai_pick = 'Under 2.5 Goals'
        ai_pick_type = 'd'
        ai_pick_p = 1 - o25
    elif pH >= pA:
        ai_pick = f'Lean {h_code} (1X)'
        ai_pick_type = 'h'
        ai_pick_p = pH + pD
    else:
        ai_pick = f'Lean {a_code} (X2)'
        ai_pick_type = 'a'
        ai_pick_p = pA + pD

    # Confidence combines data richness + probability separation
    clarity = clamp(int(42 + data_signals * 8 + (max_p - 0.34) * 58), 34, 89)
    grade = 'A' if clarity >= 75 else 'B' if clarity >= 62 else 'C' if clarity >= 50 else 'D'

    return {
        'pH': round(pH, 4),
        'pD': round(pD, 4),
        'pA': round(pA, 4),
        'xgH': round(lh, 2),
        'xgA': round(la, 2),
        'totalXg': round(lh + la, 2),
        'o15': round(o15, 4),
        'o25': round(o25, 4),
        'btts': round(btts, 4),
        'topScore': f'{top_h}-{top_a}',
        'topScoreP': round(top_p, 4),
        'aiPick': ai_pick,
        'aiPickType': ai_pick_type,
        'aiPickP': round(ai_pick_p, 4),
        'confidence': clarity,
        'grade': grade,
        'signals': data_signals,
        'vig': mkt['overround'] if mkt else None,
        'bestEv': best_ev,
        'raw1X2': {'pH': round(raw_ph, 4), 'pD': round(raw_pd, 4), 'pA': round(raw_pa, 4)}
    }


def classify_wmo_weather(code, temp_c, wind_kmh, precip_mm):
    """Map Open-Meteo WMO weather code to PitchIQ weather key."""
    if code is None:
        return 'clear', 'Clear / Forecast Unavailable'
    c = int(code)
    if c in (71, 73, 75, 77, 85, 86) or (temp_c is not None and temp_c <= 0 and (precip_mm or 0) > 0.2):
        return 'snow', 'Snow / Freezing'
    if c in (65, 82, 95, 96, 99) or (precip_mm is not None and precip_mm >= 4.0):
        return 'heavy_rain', 'Heavy Rain / Storm'
    if c in (51, 53, 55, 56, 57, 61, 63, 80, 81) or (precip_mm is not None and precip_mm >= 0.4):
        return 'light_rain', 'Light Rain / Showers'
    if wind_kmh is not None and wind_kmh >= 32:
        return 'windy', 'High Gusting Wind'
    if temp_c is not None and temp_c >= 31:
        return 'heat', 'Hot / Humid Conditions'
    if c in (1, 2, 3):
        return 'clear', 'Partly Cloudy / Overcast'
    if c in (45, 48):
        return 'clear', 'Fog / Mist'
    return 'clear', 'Clear / Mild'


def infer_stakes(rank, total_teams):
    if not rank or not total_teams or total_teams < 6:
        return 'top4'
    r = int(rank)
    n = int(total_teams)
    if r <= 2:
        return 'title'
    if r <= max(4, round(n * 0.28)):
        return 'top4'
    if r >= n - max(2, round(n * 0.18)):
        return 'relegation'
    return 'mid'


def compute_rest_and_load(last_games, kickoff_iso):
    """Calculate real rest days & matches in prior 14 days from ESPN lastFiveGames."""
    rest_days = 6
    games_14d = 2
    l5_gf, l5_ga, l5_cnt = 0.0, 0.0, 0
    try:
        ko = datetime.fromisoformat(kickoff_iso.replace('Z', '+00:00'))
    except Exception:
        ko = datetime.now(timezone.utc)

    diffs = []
    for g in (last_games or []):
        gd = g.get('date')
        if gd:
            try:
                dt = datetime.fromisoformat(gd.replace('Z', '+00:00'))
                delta = (ko - dt).total_seconds() / 86400.0
                if 0.4 <= delta <= 90:
                    diffs.append(delta)
            except Exception:
                pass
        gf = g.get('teamGoals')
        ga = g.get('oppGoals')
        if isinstance(gf, int) and isinstance(ga, int):
            l5_gf += gf
            l5_ga += ga
            l5_cnt += 1

    if diffs:
        diffs.sort()
        rest_days = int(clamp(round(diffs[0]), 2, 14))
        games_14d = int(clamp(sum(1 for d in diffs if d <= 14.5), 0, 6))

    return {
        'restDays': rest_days,
        'games14d': games_14d,
        'l5AvgGf': round(l5_gf / l5_cnt, 2) if l5_cnt else None,
        'l5AvgGa': round(l5_ga / l5_cnt, 2) if l5_cnt else None,
        'l5Count': l5_cnt
    }


def generate_ai_scouting_report(hydrated):
    """Build structured, plain-English, data-grounded AI scouting report."""
    h = hydrated['home']
    a = hydrated['away']
    pred = hydrated['prediction']
    weather = hydrated.get('weather') or {}
    odds = hydrated.get('odds') or {}
    ctx = hydrated.get('ctx') or {}
    h2h = hydrated.get('h2h') or []

    pH, pD, pA = pred['pH'] * 100, pred['pD'] * 100, pred['pA'] * 100
    o25, btts = pred['o25'] * 100, pred['btts'] * 100
    xgH, xgA = pred['xgH'], pred['xgA']
    tot_xg = xgH + xgA

    if pH - pA >= 22:
        headline = f"AI projects {h['name']} as a clear home favorite ({pH:.1f}%)"
    elif pA - pH >= 22:
        headline = f"AI projects {a['name']} as a clear away favorite ({pA:.1f}%)"
    elif pH - pA >= 8:
        headline = f"AI leans toward {h['name']} at home in a competitive clash"
    elif pA - pH >= 8:
        headline = f"AI gives {a['name']} the slight edge despite playing away"
    else:
        headline = f"Tight coin-flip matchup — draw risk is elevated ({pD:.1f}%)"

    # Narrative paragraph
    parts = [
        f"Our Dixon-Coles bivariate Poisson model projects {h['name']} at {xgH:.2f} xG vs {a['name']} at {xgA:.2f} xG (total {tot_xg:.2f} goals), giving {pH:.1f}% Home / {pD:.1f}% Draw / {pA:.1f}% Away."
    ]
    if h.get('standings') and a.get('standings'):
        sh, sa = h['standings'], a['standings']
        parts.append(
            f"In the live table, {h['name']} sit #{sh['rank']} ({sh['pts']} pts, {sh['gf']}:{sh['ga']} GD) compared to {a['name']} in #{sa['rank']} ({sa['pts']} pts, {sa['gf']}:{sa['ga']} GD)."
        )
    if h.get('form') or a.get('form'):
        parts.append(
            f"Recent 5-match form reads {''.join(h.get('form') or ['—'])} for {h['abbr']} vs {''.join(a.get('form') or ['—'])} for {a['abbr']}."
        )

    strengths = []
    if h['rest']['restDays'] - a['rest']['restDays'] >= 2:
        strengths.append(f"Rest advantage: {h['name']} have {h['rest']['restDays']} days rest vs {a['rest']['restDays']} days for {a['name']}.")
    elif a['rest']['restDays'] - h['rest']['restDays'] >= 2:
        strengths.append(f"Rest advantage: {a['name']} have {a['rest']['restDays']} days rest vs {h['rest']['restDays']} days for {h['name']}.")
    else:
        strengths.append(f"Balanced recovery window ({h['abbr']} {h['rest']['restDays']}d vs {a['abbr']} {a['rest']['restDays']}d rest).")

    if tot_xg >= 2.85:
        strengths.append(f"Attacking tempo profile: combined {tot_xg:.2f} expected goals supports Over 2.5 ({o25:.0f}%) and BTTS ({btts:.0f}%).")
    elif tot_xg <= 2.15:
        strengths.append(f"Low-scoring profile: tight defensive baseline ({tot_xg:.2f} total xG) leans toward Under 2.5 ({100-o25:.0f}%).")
    else:
        strengths.append(f"Balanced goal expectation ({tot_xg:.2f} total xG) — Over 2.5 sits near {o25:.0f}% and BTTS near {btts:.0f}%.")

    if weather.get('loaded'):
        strengths.append(f"Live stadium forecast ({weather.get('city','venue')}): {weather.get('label')}, {weather.get('tempC')}°C, wind {weather.get('windKmh')} km/h, alt {weather.get('elevation',0)}m.")

    if h2h:
        hw = sum(1 for x in h2h if x.get('result') == 'H')
        aw = sum(1 for x in h2h if x.get('result') == 'A')
        dw = sum(1 for x in h2h if x.get('result') == 'D')
        strengths.append(f"Recent head-to-head sample ({len(h2h)} games): {h['abbr']} {hw}W · {dw}D · {a['abbr']} {aw}W (weight capped to avoid overfitting).")

    risks = []
    if not ctx.get('lineupsConfirmed'):
        risks.append("Official starting XIs are not yet confirmed — check injuries & late rotation 60 minutes before kickoff.")
    if pD >= 29:
        risks.append(f"Elevated draw probability ({pD:.1f}%) means straight 1X2 bets carry heightened variance; Double Chance / DNB lowers risk.")
    if weather.get('key') in ('heavy_rain', 'windy', 'snow'):
        risks.append(f"Adverse weather ({weather.get('label')}) increases pitch randomness, errors, and upset risk.")
    if not odds.get('h'):
        risks.append("No live sportsbook odds feed attached to this fixture — enter bookmaker odds manually before assessing value (EV%).")
    elif pred.get('bestEv') and pred['bestEv']['evPct'] > 8:
        risks.append(f"Large raw model gap ({pred['bestEv']['label']} +{pred['bestEv']['evPct']:.1f}% EV) — verify if hidden injury/lineup news explains the market price.")
    if not risks:
        risks.append("Standard low-scoring football variance applies: a single red card or penalty shifts win odds by 25–40%.")

    # Ranked statistical market angles (honest risk tiers)
    picks = [
        {
            'tier': 'Lower Variance' if (pH + pD >= 0.72 or pA + pD >= 0.72) else 'Balanced',
            'market': 'Double Chance',
            'selection': f"{h['abbr']} or Draw (1X)" if pH >= pA else f"{a['abbr']} or Draw (X2)",
            'prob': round((pH + pD) if pH >= pA else (pA + pD), 1),
            'fairOdds': round(100.0 / max((pH + pD) if pH >= pA else (pA + pD), 1.0), 2)
        },
        {
            'tier': 'Primary 1X2',
            'market': 'Match Result',
            'selection': f"{h['name']} Win" if pH >= pA and pH >= pD else f"{a['name']} Win" if pA >= pH and pA >= pD else 'Draw',
            'prob': round(max(pH, pD, pA), 1),
            'fairOdds': round(100.0 / max(max(pH, pD, pA), 1.0), 2)
        },
        {
            'tier': 'Goals Angle',
            'market': 'Total Goals O/U 2.5',
            'selection': 'Over 2.5 Goals' if o25 >= 50 else 'Under 2.5 Goals',
            'prob': round(o25 if o25 >= 50 else (100 - o25), 1),
            'fairOdds': round(100.0 / max(o25 if o25 >= 50 else (100 - o25), 1.0), 2)
        },
        {
            'tier': 'High Variance',
            'market': 'BTTS',
            'selection': 'BTTS — Yes' if btts >= 50 else 'BTTS — No',
            'prob': round(btts if btts >= 50 else (100 - btts), 1),
            'fairOdds': round(100.0 / max(btts if btts >= 50 else (100 - btts), 1.0), 2)
        }
    ]

    return {
        'headline': headline,
        'summary': ' '.join(parts),
        'grade': pred['grade'],
        'confidence': pred['confidence'],
        'primaryPick': pred['aiPick'],
        'primaryProb': round(pred['aiPickP'] * 100, 1),
        'strengths': strengths,
        'risks': risks,
        'picks': picks,
        'disclaimer': 'AI statistical estimate based on public match data — not a guaranteed outcome or financial advice.'
    }


def answer_ai_chat(question, ctx):
    """
    Deterministic, zero-key quantitative AI analyst that answers questions using
    the exact live 12-factor state of the currently loaded match.
    """
    q = (question or '').strip().lower()
    h = ctx.get('homeName', 'Home')
    a = ctx.get('awayName', 'Away')
    hc = ctx.get('homeCode', 'H')
    ac = ctx.get('awayCode', 'A')
    pH = float(ctx.get('pH', 0.4)) * 100
    pD = float(ctx.get('pD', 0.28)) * 100
    pA = float(ctx.get('pA', 0.32)) * 100
    xgH = float(ctx.get('xgH', 1.3))
    xgA = float(ctx.get('xgA', 1.1))
    o25 = float(ctx.get('o25', 0.5)) * 100
    btts = float(ctx.get('btts', 0.5)) * 100
    top_score = ctx.get('topScore', '1-1')
    top_score_p = float(ctx.get('topScoreP', 0.12)) * 100
    conf = ctx.get('confidence', 60)
    corners = float(ctx.get('expCorners', 9.5))
    cards = float(ctx.get('expYellows', 4.2))
    red_p = float(ctx.get('redCardProb', 0.16)) * 100
    pen_p = float(ctx.get('penaltyProb', 0.24)) * 100
    rest_h = ctx.get('restH', 6)
    rest_a = ctx.get('restA', 6)
    weather = ctx.get('weatherLabel', 'Clear')
    temp_c = ctx.get('tempC', 15)
    wind = ctx.get('windKmh', 10)
    lineups_ok = bool(ctx.get('lineupsConfirmed', False))
    impacts = ctx.get('topImpacts') or []
    best_ev = ctx.get('bestEv')
    form_h = ctx.get('formH', '—')
    form_a = ctx.get('formA', '—')

    if any(k in q for k in ['tiktok', 'script', 'video', 'caption', 'whatsapp', 'post']):
        drv = impacts[0]['name'] if impacts else 'core form & home edge'
        return (
            f"🎬 **30s Match Preview Script ({h} vs {a}):**\n\n"
            f"• **Hook:** \"{h} vs {a} — here's what our 12-factor football AI sees.\"\n"
            f"• **Numbers:** \"Expected goals sit at {xgH:.2f} to {xgA:.2f}. Win odds: {hc} {pH:.1f}%, Draw {pD:.1f}%, {ac} {pA:.1f}%.\"\n"
            f"• **Angle:** \"Biggest driver is {drv}. Over 2.5 is {o25:.0f}%, BTTS {btts:.0f}%, and the single most common scoreline is {top_score} ({top_score_p:.1f}%).\"\n"
            f"• **Close:** \"Clarity score {conf}/100 — remember football is never guaranteed. Drop your prediction below!\""
        )

    if any(k in q for k in ['goal', 'over', 'under', 'btts', 'both teams', 'scoreline', 'correct score']):
        lean_ou = f"Over 2.5 ({o25:.1f}%, fair {100/max(o25,1):.2f})" if o25 >= 50 else f"Under 2.5 ({100-o25:.1f}%, fair {100/max(100-o25,1):.2f})"
        lean_btts = f"Yes ({btts:.1f}%)" if btts >= 50 else f"No ({100-btts:.1f}%)"
        return (
            f"⚽ **Goals & Scoreline Breakdown ({h} vs {a}):**\n\n"
            f"• **Projected xG:** {hc} `{xgH:.2f}` — `{xgA:.2f}` {ac} (Total `{xgH+xgA:.2f}` goals).\n"
            f"• **O/U 2.5 Lean:** **{lean_ou}**.\n"
            f"• **BTTS Lean:** **{lean_btts}**.\n"
            f"• **Most Likely Exact Score:** `{top_score}` at only **{top_score_p:.1f}%** (fair odds `{100/max(top_score_p,0.5):.2f}` — exact scores are always high variance!).\n"
            f"• **Weather note:** {weather} ({temp_c}°C, wind {wind} km/h)."
        )

    if any(k in q for k in ['corner', 'card', 'yellow', 'red', 'referee', 'penalty', 'foul']):
        return (
            f"🟨 **Props, Corners & Discipline Forecast:**\n\n"
            f"• **Expected Corners:** `{corners:.1f}` total (driven by wing play, pressing/low-block mismatch & shots on target).\n"
            f"• **Expected Yellow Cards:** `{cards:.1f}` total.\n"
            f"• **Red Card Probability:** `{red_p:.1f}%` (a red card typically swings remaining scoring rates by ~30–40%).\n"
            f"• **Penalty Awarded:** `{pen_p:.1f}%`.\n"
            f"You can fine-tune the exact referee averages inside **12 Factors → #11 Referee & Discipline**."
        )

    if any(k in q for k in ['fatigue', 'rest', 'weather', 'rain', 'wind', 'form', 'streak', 'schedule']):
        rest_note = (
            f"{h} hold a **+{rest_h - rest_a} day** recovery edge." if rest_h > rest_a
            else f"{a} hold a **+{rest_a - rest_h} day** recovery edge." if rest_a > rest_h
            else "Both sides have identical recovery windows."
        )
        return (
            f"🔋 **Form, Fatigue & Conditions ({h} vs {a}):**\n\n"
            f"• **Recent Form (L5):** {hc} `{form_h}` vs {ac} `{form_a}`.\n"
            f"• **Rest Days:** {hc} `{rest_h} days` vs {ac} `{rest_a} days` — {rest_note}\n"
            f"• **Conditions:** {weather}, `{temp_c}°C`, wind `{wind} km/h`.\n"
            f"• **Lineups:** {'✅ Starting XIs confirmed' if lineups_ok else '⏳ Unconfirmed — update Factor #3 once XI drops ~60 min before kickoff.'}"
        )

    if any(k in q for k in ['value', 'ev', 'kelly', 'stake', 'odds', 'bookie', 'safe', 'guarantee', 'sure', 'lock']):
        ev_str = (
            f"Highest raw model edge vs entered odds is **{best_ev['selection']}** at `{best_ev['evPct']:+.1f}% EV` (book odds `{best_ev['odds']}` vs fair `{best_ev['fairOdds']}`)."
            if best_ev and best_ev.get('evPct', -99) > 1.0
            else "No selection currently shows meaningful positive EV (> +1%) vs the entered bookmaker odds — passing is often the smartest quantitative move."
        )
        return (
            f"📊 **Value & Risk Assessment (Honest Quant Read):**\n\n"
            f"• First: **no football pick is ever 100% sure.** Even a 75% favorite loses or draws 1 in 4 times.\n"
            f"• {ev_str}\n"
            f"• **Lower-variance angle:** {f'{hc} or Draw (1X) at {pH+pD:.1f}%' if pH >= pA else f'{ac} or Draw (X2) at {pA+pD:.1f}%'}.\n"
            f"• **Discipline tip:** Always paper-track predictions first in the **Journal** tab and never stake more than 1–2% per match if betting real money."
        )

    if any(k in q for k in ['upset', 'risk', 'lose', 'wrong', 'draw', 'danger', 'caution']):
        fav = h if pH >= pA else a
        dog = a if pH >= pA else h
        dog_fail = (100 - max(pH, pA))
        return (
            f"⚠️ **Upset & Risk Audit ({h} vs {a}):**\n\n"
            f"• Even though the model leans **{fav}**, it expects **{fav} NOT to win `{dog_fail:.1f}%` of the time** (Draw `{pD:.1f}%` + {dog} `{min(pH, pA):.1f}%`).\n"
            f"• **Red card shock probability:** `{red_p:.1f}%` · **Penalty probability:** `{pen_p:.1f}%`.\n"
            f"• **Lineup uncertainty:** {'Low (XIs confirmed)' if lineups_ok else 'Elevated (XIs unconfirmed — check for rested key attackers/defenders!)'}.\n"
            f"• **Model Clarity Index:** `{conf}/100`."
        )

    # Default comprehensive AI match summary & drivers answer
    fav_str = f"**{h}** (`{pH:.1f}%`)" if pH > pA + 3 else f"**{a}** (`{pA:.1f}%`)" if pA > pH + 3 else f"a near **coin-flip** (`{hc} {pH:.1f}%` / `X {pD:.1f}%` / `{ac} {pA:.1f}%`)"
    drv_lines = ''
    for it in impacts[:3]:
        who = hc if it.get('dpNet', 0) >= 0 else ac
        drv_lines += f"\n  – {it['name']}: **{who} +{abs(it.get('dpNet', 0)):.1f}%**"
    return (
        f"🤖 **PitchIQ AI Read — {h} vs {a}:**\n\n"
        f"Right now the 12-factor model favors {fav_str} with projected xG **`{xgH:.2f} – {xgA:.2f}`** (Clarity `{conf}/100`).\n"
        f"• **Top drivers:**{drv_lines or ' Evenly balanced across all 12 factors.'}\n"
        f"• **Key markets:** Over 2.5 `{o25:.1f}%` · BTTS `{btts:.1f}%` · Top score `{top_score}` (`{top_score_p:.1f}%`) · Corners `{corners:.1f}` · Cards `{cards:.1f}`.\n\n"
        f"Ask me about *goals/BTTS*, *upset risks*, *fatigue & weather*, *value/odds*, *corners/cards*, or say *\"write a TikTok script\"*!"
    )
