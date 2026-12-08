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

### Shared Features
- **Interactive AI Match Analyst Chat** (`POST /api/ai-chat`) for both Football and Basketball (100% free built-in Quant AI + optional OpenAI API key in Settings).
- **Optional API-Sports Key** in Settings for 1,100+ extra Football & 400+ extra Basketball leagues.
- **Shared SQLite Paper-Trading Journal** (`data/journal.db`) with sport filter (`All / ⚽ / 🏀`), **1-tap Auto-Settle** for both sports (ML, Spread & O/U), and Brier score calibration.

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
