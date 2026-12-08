# PitchIQ Live AI — Football & Basketball Live Fixtures & 12-Factor AI

An online, mobile-first web app (PWA-ready) covering **245+ global football leagues** AND **13 live basketball competitions** (NBA, official EuroLeague & EuroCup, full NCAA Men's & Women's D1, NBA G League, NBL Australia, WNBA, ACB, FIBA, Olympics & Summer League) with zero external pip dependencies:

### ⚽ Football Mode (245+ Leagues)
- **Live Global Fixtures** (`GET /api/fixtures`) with crests, live scores, local kickoff times & instant Dixon-Coles AI predictions.
- **Global AI Daily Picks Scanner** (`GET /api/daily-picks`) + **Multi-Sport Accumulator Probability Reality Check**.
- **Deep 12-Factor Match AI** (`GET /api/match/{id}`) auto-hydrating standings, L5, rest days, real stadium weather & altitude (Open-Meteo), live sportsbook odds, lineups & H2H.

### 🏀 Basketball Mode (13 Free Live Feeds + Optional 400+ Minor Leagues)
- **Live Basketball Fixtures** (`GET /api/bball/fixtures`) — ESPN (NBA, full NCAA Men's/Women's D1 via `groups=50`, G League, NBL, WNBA, FIBA, Olympics) + official **EuroLeague & EuroCup v2** JSON feeds with quarter linescores, spreads & O/U totals.
- **Global Basketball AI Picks Scanner** (`GET /api/bball/daily-picks`) — Top Leans, Positive EV%, Over/Under Tempo Watch & Underdog Cover Radar. Mix ⚽ Football + 🏀 Basketball legs in the same Acca Reality Check!
- **Deep 12-Factor Tempo-Free Gaussian Match AI** (`GET /api/bball/match/{id}`) — Auto-hydrates live standings, **official injury reports**, Last-5 schedule, exact **rest days & back-to-back (B2B)** flags, boxscore stats, elevation & DraftKings spreads/totals.
- **Basketball-Native Markets & Charts** — 2-way Moneyline (incl. OT) + OT%, Point Spread Ladder, Game Total O/U Ladder, Team Totals, 1st Half, Q1–Q4 / Half splits, Winning Margin Bands, Margin Bell Curve SVG, 10,000× Monte Carlo + live quarter-by-quarter game simulator, 6-axis Basketball Radar & 1080×1350 HD PNG Share Card.

### Shared & Pro Quantitative Features
- **Complete SportyBet-Style Markets Suite** (`markets_pro.js`):
  - **Football (100+ lines):** 1X2, **1UP / 2UP Early Payout**, Double Chance, DNB, **Never Down**, **Rest of Match** (live 0-0 reset), To Qualify / Method of Victory (90m / ET / Pens), O/U `0.5–6.5`, Team O/U, GG/NG + `1X2 & GG/NG` + `O/U 2.5 & GG/NG`, Correct Score Heatmap, Multi-Goals, Clean Sheet, Win to Nil, 1st/Last Team to Score, Odd/Even, **European 3-Way Handicap**, **Asian Handicap w/ quarter-goal `.25/.75` split lines**, 1H/2H suites, HT/FT (9 combos), Highest Scoring Half, 15m/10m Goal Intervals, Corners (+ Race to 3/5/7/9), **Booking Points (`Y=10, R=25`)**, Red Card, Penalty, Shots/SOT/Fouls/Offsides, and **Real Live ESPN Player Props** (Anytime, 1st/Last, 2+, 3+ Hat-Trick, Assist, SOT, Card).
  - **Basketball (80+ lines):** 2-Way Winner (incl. OT), **1X2 3-Way (Regular Time)**, DNB (Reg Time), Overtime Y/N, Winning Margin Bands, O/U (incl. OT), Team Totals, **2-Way & O/U Combos**, Odd/Even, **2-Way & 3-Way Handicaps**, 1H/2H suites, Individual Quarter (`Q1–Q4`) markets, Highest Scoring Quarter/Half, Jump Ball / First Basket, **Race to 10/15/20/40/50 Points**, and **Real Live ESPN Player Props** (`PTS, REB, AST, 3PM, PRA, Double-Double%, Triple-Double%`).
- **Correlated Same-Game Bet Builder** (3,500+ Monte Carlo joint empirical sim comparing true correlated % vs naive multiplication + custom quote EV%).
- **Sharp Quant Fuel & Ratings:** Football **`npxG`**, SOT, Box Touches; Basketball **Dean Oliver Four Factors (`eFG%, TOV%, OREB%, FTR, ORtg, DRtg, Pace`)**; **Glicko-2 Rating ± RD uncertainty**; **Volatility Tiers** (`LOW / MED / HIGH / EXTREME`).
- **Closing Line Value (CLV) Tracker** inside SQLite Journal (`closing_odds` auto-migrated, Avg CLV%, Beat-Close rate, 1-tap Auto-Settle).
- **Strict Walk-Forward Out-of-Sample Backtester** (`GET /api/backtest`) scoring real completed 2026-27 games chronologically (`train on 1..t-1`, predict `t`) with Calibration Curve SVG, Brier Score, BSS%, Log-Loss & Tier Hit Rates.
- **Interactive AI Match Analyst Chat** (`POST /api/ai-chat`) + optional **OpenAI**, **API-Sports**, and **The Odds API** (`GET /api/oddsapi/compare`) keys in Settings.

## Run Locally (Zero pip packages required)
```bash
python3 server.py
# Open http://localhost:8080
```

## Deploy Online 24/7 for Free (Even From a Phone)
1. Upload the `pitchiq-online/` folder to a free **GitHub** repository.
2. Create a free account at **Render.com** → **New +** → **Web Service** → connect your GitHub repo.
3. Render automatically reads `render.yaml` and deploys your permanent `https://your-app.onrender.com` URL.
4. Open the URL on your phone → tap **Add to Home Screen**.

> **Disclaimer:** PitchIQ is a statistical analysis and probability simulation app. Both football and basketball outcomes are inherently unpredictable; no AI model guarantees winning bets.
