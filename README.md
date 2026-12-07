# PitchIQ Live AI — Global Football Fixtures & 12-Factor AI Predictions

An online, mobile-first web app (PWA-ready) covering **245+ global football leagues & competitions** (Europe, Africa incl. Zambian Super League & CAF, Americas, Asia & Oceania, and International/FIFA tournaments) with:

- **Live Global Fixtures** (`GET /api/fixtures`) with real club crests, live scores, local kickoff times, and instant Dixon-Coles AI predictions on every match.
- **Global AI Daily Picks Scanner** (`GET /api/daily-picks`) ranking Top AI Leans, Positive EV Value vs live sportsbook odds, Over/Under 2.5 & BTTS Watch, Upset Alerts, plus an **Accumulator Probability Reality Check**.
- **Deep 12-Factor Match AI Lab** (`GET /api/match/{id}`) auto-hydrating real live standings, last-5 games, exact rest days & congestion, real stadium weather & altitude (Open-Meteo), live sportsbook odds, confirmed lineups, and H2H.
- **Interactive AI Match Analyst Chat** (`POST /api/ai-chat`) — works 100% free with the built-in quantitative reasoning engine (and supports an optional OpenAI API key in Settings).
- **Optional 1,100+ Extra Minor Leagues** via user-supplied free `API-Football` key in Settings.
- **SQLite Persistent Paper-Trading Journal** (`data/journal.db`) with **1-tap Auto-Settle** from live ESPN full-time scores & multi-class Brier score calibration.
- **1080×1350 HD Match Poster Card (PNG)** + copyable **WhatsApp/FB** & **TikTok 30s** scripts.

## Run Locally (Zero pip packages required)
```bash
python3 server.py
# Open http://localhost:8080
```

## Deploy Online 24/7 for Free (Even From a Phone)
1. Upload the `pitchiq-online/` folder to a free **GitHub** repository.
2. Create a free account at **Render.com** → **New +** → **Web Service** → connect your GitHub repo.
3. Render automatically reads `render.yaml` and deploys your permanent `https://your-app.onrender.com` URL.
4. Open the URL on your phone in Chrome or Safari → tap **Add to Home Screen**.

> **Disclaimer:** PitchIQ is a statistical analysis and probability simulation app. Football outcomes are inherently unpredictable; no AI model guarantees winning bets.
