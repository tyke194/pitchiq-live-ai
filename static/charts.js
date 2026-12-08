// PitchIQ — Inline SVG Data Visualizations & Social Preview Card Canvas Renderer

function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function contrastInk(hex) {
  const h = (hex || '#10b981').replace('#', '');
  if (h.length !== 6) return '#ffffff';
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.68 ? '#0b1117' : '#ffffff';
}

function renderCrestSVG(team, size = 54) {
  const c1 = team.c1 || '#10b981';
  const c2 = team.c2 || '#064e3b';
  const ink = contrastInk(c1);
  const uid = 'cr_' + (team.code || 'TM').replace(/[^A-Z0-9]/gi, '') + '_' + size + '_' + Math.abs((c1 + c2).split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 9999);
  const code = esc((team.code || 'FC').slice(0, 3).toUpperCase());
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <defs>
      <clipPath id="${uid}">
        <path d="M32 4 L54 11 V31 C54 45.5 44.2 55.2 32 60 C19.8 55.2 10 45.5 10 31 V11 L32 4 Z"/>
      </clipPath>
    </defs>
    <g clip-path="url(#${uid})">
      <rect x="8" y="2" width="48" height="60" fill="${esc(c1)}"/>
      <path d="M32 2 H58 V62 H32 Z" fill="${esc(c2)}" opacity="0.34"/>
      <path d="M8 42 L56 18 V28 L8 52 Z" fill="${esc(c2)}" opacity="0.24"/>
      <rect x="8" y="2" width="48" height="16" fill="#ffffff" opacity="0.09"/>
    </g>
    <path d="M32 4 L54 11 V31 C54 45.5 44.2 55.2 32 60 C19.8 55.2 10 45.5 10 31 V11 L32 4 Z" stroke="rgba(255,255,255,0.42)" stroke-width="2"/>
    <text x="32" y="37" text-anchor="middle" fill="${ink}" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="14.5" font-weight="900" letter-spacing="0.03em">${code}</text>
  </svg>`;
}

function renderGoalDistSVG(model) {
  const labels = ['0', '1', '2', '3', '4', '5+'];
  const W = 440, H = 166;
  const padL = 28, padR = 12, padT = 18, padB = 28;
  const cw = W - padL - padR;
  const ch = H - padT - padB;
  const maxP = Math.max(0.42, ...model.homeGoalDist, ...model.awayGoalDist) * 1.12;
  const groupW = cw / 6;
  const barW = Math.min(20, groupW * 0.34);

  let grid = '';
  for (let i = 0; i <= 3; i++) {
    const val = (maxP * i) / 3;
    const y = padT + ch - (val / maxP) * ch;
    grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#223244" stroke-dasharray="3,3" stroke-width="1"/>`;
    if (i > 0) {
      grid += `<text x="${padL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="9" font-family="ui-monospace,monospace">${Math.round(val * 100)}%</text>`;
    }
  }

  let bars = '';
  for (let i = 0; i < 6; i++) {
    const cx = padL + groupW * i + groupW / 2;
    const pH = model.homeGoalDist[i];
    const pA = model.awayGoalDist[i];
    const hH = (pH / maxP) * ch;
    const hA = (pA / maxP) * ch;
    const yH = padT + ch - hH;
    const yA = padT + ch - hA;

    bars += `<rect x="${(cx - barW - 2).toFixed(1)}" y="${yH.toFixed(1)}" width="${barW}" height="${Math.max(1, hH).toFixed(1)}" rx="3" fill="#10b981"/>`;
    bars += `<text x="${(cx - barW / 2 - 2).toFixed(1)}" y="${(yH - 3).toFixed(1)}" text-anchor="middle" fill="#6ee7b7" font-size="8.5" font-weight="700" font-family="ui-monospace,monospace">${Math.round(pH * 100)}</text>`;

    bars += `<rect x="${(cx + 2).toFixed(1)}" y="${yA.toFixed(1)}" width="${barW}" height="${Math.max(1, hA).toFixed(1)}" rx="3" fill="#38bdf8"/>`;
    bars += `<text x="${(cx + barW / 2 + 2).toFixed(1)}" y="${(yA - 3).toFixed(1)}" text-anchor="middle" fill="#7dd3fc" font-size="8.5" font-weight="700" font-family="ui-monospace,monospace">${Math.round(pA * 100)}</text>`;

    bars += `<text x="${cx.toFixed(1)}" y="${H - 9}" text-anchor="middle" fill="#94a3b8" font-size="10.5" font-weight="700" font-family="ui-monospace,monospace">${labels[i]}</text>`;
  }

  return `<svg class="svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Poisson goal probability distribution">
    ${grid}
    ${bars}
    <g transform="translate(${padL}, 4)">
      <rect width="8" height="8" rx="2" fill="#10b981"/><text x="12" y="7.5" fill="#b4c2d0" font-size="9.5" font-weight="600">${esc(model.home.code)} (${model.lamH.toFixed(2)} xG)</text>
      <rect x="115" width="8" height="8" rx="2" fill="#38bdf8"/><text x="127" y="7.5" fill="#b4c2d0" font-size="9.5" font-weight="600">${esc(model.away.code)} (${model.lamA.toFixed(2)} xG)</text>
    </g>
  </svg>`;
}

function renderRadarSVG(model) {
  const axes = (model.radar && model.radar.labels) || ['Attack', 'Defense', 'Form', 'Health', 'Set Pieces', 'Context'];
  const valsH = (model.radar && model.radar.home) || model.radarH || [50,50,50,50,50,50];
  const valsA = (model.radar && model.radar.away) || model.radarA || [50,50,50,50,50,50];
  const W = 320, H = 252, cx = 160, cy = 128, R = 82;
  const n = axes.length;

  const pt = (i, r) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r];
  };

  let rings = '';
  for (const frac of [0.25, 0.5, 0.75, 1.0]) {
    const pts = axes.map((_, i) => pt(i, R * frac).map(v => v.toFixed(1)).join(',')).join(' ');
    rings += `<polygon points="${pts}" fill="none" stroke="${frac === 1 ? '#2f435a' : '#1e2c3b'}" stroke-width="1"/>`;
  }

  let spokes = '', lbls = '';
  for (let i = 0; i < n; i++) {
    const [x, y] = pt(i, R);
    spokes += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#1e2c3b" stroke-width="1"/>`;
    const [lx, ly] = pt(i, R + 22);
    const anchor = Math.abs(lx - cx) < 10 ? 'middle' : lx > cx ? 'start' : 'end';
    lbls += `<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="${anchor}" fill="#b4c2d0" font-size="10.5" font-weight="700">${axes[i]}</text>`;
  }

  const polyH = valsH.map((v, i) => pt(i, (v / 100) * R).map(c => c.toFixed(1)).join(',')).join(' ');
  const polyA = valsA.map((v, i) => pt(i, (v / 100) * R).map(c => c.toFixed(1)).join(',')).join(' ');

  let dots = '';
  for (let i = 0; i < n; i++) {
    const [hx, hy] = pt(i, (valsH[i] / 100) * R);
    const [ax, ay] = pt(i, (valsA[i] / 100) * R);
    dots += `<circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="3.2" fill="#34d399"/>`;
    dots += `<circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="3.2" fill="#7dd3fc"/>`;
  }

  return `<svg class="svg-chart" viewBox="0 0 ${W} ${H}" style="max-width:340px;margin:0 auto" role="img" aria-label="6-axis team comparison radar chart">
    ${rings}${spokes}
    <polygon points="${polyA}" fill="rgba(56,189,248,0.18)" stroke="#38bdf8" stroke-width="2"/>
    <polygon points="${polyH}" fill="rgba(16,185,129,0.22)" stroke="#10b981" stroke-width="2.2"/>
    ${dots}${lbls}
    <g transform="translate(82, 236)">
      <rect width="10" height="8" rx="2" fill="#10b981"/><text x="14" y="7.5" fill="#e2e8f0" font-size="10" font-weight="700">${esc(model.home.code)}</text>
      <rect x="82" width="10" height="8" rx="2" fill="#38bdf8"/><text x="96" y="7.5" fill="#e2e8f0" font-size="10" font-weight="700">${esc(model.away.code)}</text>
    </g>
  </svg>`;
}

function renderWaterfallSVG(model) {
  const rows = [...model.impacts].sort((a, b) => Math.abs(b.dpNet) - Math.abs(a.dpNet));
  const rowH = 26;
  const W = 560;
  const H = 36 + rows.length * rowH + 10;
  const labelW = 198;
  const barAreaW = W - labelW - 76;
  const midX = labelW + barAreaW / 2;
  const maxAbs = Math.max(8, ...rows.map(r => Math.abs(r.dpNet))) * 1.15;

  let body = `<line x1="${midX.toFixed(1)}" y1="24" x2="${midX.toFixed(1)}" y2="${H - 8}" stroke="#334155" stroke-width="1.2"/>`;
  body += `<text x="${(midX - 8).toFixed(1)}" y="15" text-anchor="end" fill="#7dd3fc" font-size="9.5" font-weight="700">← Favors ${esc(model.away.code)}</text>`;
  body += `<text x="${(midX + 8).toFixed(1)}" y="15" text-anchor="start" fill="#6ee7b7" font-size="9.5" font-weight="700">Favors ${esc(model.home.code)} →</text>`;

  rows.forEach((r, i) => {
    const y = 28 + i * rowH;
    const v = r.dpNet;
    const absV = Math.abs(v);
    const bw = Math.min(barAreaW / 2, (absV / maxAbs) * (barAreaW / 2));
    const isH = v >= 0;
    const bx = isH ? midX : midX - bw;
    const color = absV < 0.25 ? '#475569' : isH ? '#10b981' : '#38bdf8';
    const txtColor = absV < 0.25 ? '#64748b' : isH ? '#34d399' : '#7dd3fc';
    const lbl = absV < 0.1 ? '0.0%' : `${isH ? model.home.code : model.away.code} +${absV.toFixed(1)}%`;

    body += `<rect x="0" y="${y}" width="${W}" height="${rowH - 2}" rx="4" fill="${i % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'transparent'}"/>`;
    body += `<text x="6" y="${y + 16}" fill="#64748b" font-size="9.5" font-family="ui-monospace,monospace">${r.num}</text>`;
    body += `<text x="26" y="${y + 16}" fill="#cbd5e1" font-size="10.5" font-weight="600">${esc(r.name)}</text>`;
    body += `<rect x="${bx.toFixed(1)}" y="${y + 6}" width="${Math.max(2, bw).toFixed(1)}" height="12" rx="3" fill="${color}"/>`;
    body += `<text x="${W - 6}" y="${y + 16}" text-anchor="end" fill="${txtColor}" font-size="9.8" font-weight="700" font-family="ui-monospace,monospace">${esc(lbl)}</text>`;
  });

  return `<svg class="svg-chart waterfall" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="12-factor probability impact chart">${body}</svg>`;
}

function renderVarianceSVG(sim, bankroll, cur) {
  const W = 480, H = 210;
  const padL = 46, padR = 14, padT = 16, padB = 26;
  const cw = W - padL - padR;
  const ch = H - padT - padB;
  const n = sim.p50.length - 1;

  const allVals = [bankroll * 1.4, ...sim.p90, ...sim.highlightPath];
  const maxY = Math.max(...allVals) * 1.06;
  const sx = i => padL + (i / n) * cw;
  const sy = v => padT + ch - (clamp(v, 0, maxY) / maxY) * ch;

  const toLine = arr => arr.map((v, i) => `${i === 0 ? 'M' : 'L'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(' ');

  // Shaded 10th-90th band
  let band = sim.p90.map((v, i) => `${i === 0 ? 'M' : 'L'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(' ');
  for (let i = n; i >= 0; i--) band += ` L${sx(i).toFixed(1)},${sy(sim.p10[i]).toFixed(1)}`;
  band += ' Z';

  // Faint sample paths
  let faint = '';
  for (let k = 1; k < Math.min(12, sim.paths.length); k++) {
    faint += `<path d="${toLine(sim.paths[k])}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="1"/>`;
  }

  let grid = '';
  for (let i = 0; i <= 4; i++) {
    const v = (maxY * i) / 4;
    const y = sy(v);
    grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#1e2c3b" stroke-width="1"/>`;
    grid += `<text x="${padL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="9" font-family="ui-monospace,monospace">${esc(cur.symbol)}${Math.round(v)}</text>`;
  }

  const baseY = sy(bankroll);
  const endPos = sim.p50[n] >= bankroll;

  return `<svg class="svg-chart variance" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="200-bet bankroll variance Monte Carlo simulation">
    ${grid}
    <path d="${band}" fill="${endPos ? 'rgba(16,185,129,0.13)' : 'rgba(244,63,94,0.13)'}"/>
    ${faint}
    <line x1="${padL}" y1="${baseY.toFixed(1)}" x2="${W - padR}" y2="${baseY.toFixed(1)}" stroke="#f59e0b" stroke-dasharray="4,4" stroke-width="1.2"/>
    <path d="${toLine(sim.highlightPath)}" fill="none" stroke="#38bdf8" stroke-width="1.8" opacity="0.9"/>
    <path d="${toLine(sim.p50)}" fill="none" stroke="${endPos ? '#10b981' : '#f43f5e'}" stroke-width="2.5"/>
    <text x="${padL}" y="${H - 7}" fill="#64748b" font-size="9" font-family="ui-monospace,monospace">Bet 0</text>
    <text x="${padL + cw / 2}" y="${H - 7}" text-anchor="middle" fill="#64748b" font-size="9" font-family="ui-monospace,monospace">Bet ${Math.round(n / 2)}</text>
    <text x="${W - padR}" y="${H - 7}" text-anchor="end" fill="#64748b" font-size="9" font-family="ui-monospace,monospace">Bet ${n}</text>
    <g transform="translate(${padL + 6}, 6)">
      <line x1="0" y1="4" x2="12" y2="4" stroke="${endPos ? '#10b981' : '#f43f5e'}" stroke-width="2.5"/><text x="16" y="7" fill="#cbd5e1" font-size="9">Median</text>
      <line x1="62" y1="4" x2="74" y2="4" stroke="#38bdf8" stroke-width="2"/><text x="78" y="7" fill="#cbd5e1" font-size="9">1 Sample Run</text>
      <line x1="154" y1="4" x2="166" y2="4" stroke="#f59e0b" stroke-dasharray="3,2" stroke-width="1.4"/><text x="170" y="7" fill="#cbd5e1" font-size="9">Start</text>
    </g>
  </svg>`;
}

function renderJournalSparkSVG(curve) {
  if (!curve || curve.length < 2) {
    return `<div style="text-align:center;padding:24px;color:#64748b;font-size:12px;">Settle at least 1 match in your paper journal to chart cumulative P/L.</div>`;
  }
  const W = 440, H = 120, padL = 38, padR = 12, padT = 14, padB = 20;
  const cw = W - padL - padR, ch = H - padT - padB;
  const minV = Math.min(-0.5, ...curve);
  const maxV = Math.max(0.5, ...curve);
  const span = maxV - minV || 1;
  const sx = i => padL + (i / (curve.length - 1)) * cw;
  const sy = v => padT + ch - ((v - minV) / span) * ch;
  const zeroY = sy(0);
  const last = curve[curve.length - 1];
  const color = last >= 0 ? '#10b981' : '#f43f5e';
  const line = curve.map((v, i) => `${i === 0 ? 'M' : 'L'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(' ');
  const area = `${line} L${sx(curve.length - 1).toFixed(1)},${zeroY.toFixed(1)} L${sx(0).toFixed(1)},${zeroY.toFixed(1)} Z`;

  return `<svg class="svg-chart spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Paper journal cumulative profit chart">
    <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="#334155" stroke-dasharray="3,3" stroke-width="1"/>
    <path d="${area}" fill="${last >= 0 ? 'rgba(16,185,129,0.18)' : 'rgba(244,63,94,0.18)'}"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2.4"/>
    ${curve.map((v, i) => `<circle cx="${sx(i).toFixed(1)}" cy="${sy(v).toFixed(1)}" r="2.8" fill="${v >= 0 ? '#34d399' : '#fb7185'}"/>`).join('')}
    <text x="${padL - 5}" y="${(zeroY + 3).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="9" font-family="ui-monospace,monospace">0u</text>
    <text x="${padL - 5}" y="${(padT + 4).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="9" font-family="ui-monospace,monospace">${maxV >= 0 ? '+' : ''}${maxV.toFixed(1)}u</text>
    <text x="${padL - 5}" y="${(padT + ch + 3).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="9" font-family="ui-monospace,monospace">${minV.toFixed(1)}u</text>
    <text x="${W - padR}" y="${H - 4}" text-anchor="end" fill="${color}" font-size="10" font-weight="800" font-family="ui-monospace,monospace">Net: ${last >= 0 ? '+' : ''}${last.toFixed(2)} u</text>
  </svg>`;
}

// Canvas 1080x1350 Broadcast Social Media Card (4:5 portrait — ideal for IG/TikTok/WhatsApp Status)
function generatePosterDataURL(model, mc) {
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1350;
  const ctx = c.getContext('2d');

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
  bg.addColorStop(0, '#091118');
  bg.addColorStop(0.55, '#0f1c27');
  bg.addColorStop(1, '#070c11');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1080, 1350);

  // Glows
  const g1 = ctx.createRadialGradient(210, 260, 20, 210, 260, 460);
  g1.addColorStop(0, 'rgba(16,185,129,0.20)');
  g1.addColorStop(1, 'transparent');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, 1080, 900);

  const g2 = ctx.createRadialGradient(880, 260, 20, 880, 260, 440);
  g2.addColorStop(0, 'rgba(56,189,248,0.16)');
  g2.addColorStop(1, 'transparent');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, 1080, 900);

  // Subtle tactical pitch rings
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 3;
  ctx.strokeRect(48, 48, 984, 1254);
  ctx.beginPath();
  ctx.arc(540, 380, 165, 0, Math.PI * 2);
  ctx.stroke();

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Top Header Badge
  ctx.fillStyle = '#10b981';
  roundRect(80, 84, 52, 52, 14);
  ctx.fill();
  ctx.fillStyle = '#031912';
  ctx.font = '900 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('P', 106, 120);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f1f5f9';
  ctx.font = '800 32px sans-serif';
  ctx.fillText('PitchIQ', 148, 114);
  ctx.fillStyle = '#7c90a5';
  ctx.font = '600 18px sans-serif';
  ctx.fillText('12-FACTOR MATCH INTELLIGENCE', 148, 138);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#34d399';
  ctx.font = '700 22px monospace';
  ctx.fillText(model.league.name.toUpperCase(), 1000, 116);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px sans-serif';
  ctx.fillText(`CONFIDENCE: ${model.confidenceScore}/100`, 1000, 142);

  // Team Shields
  function drawShield(cx, cy, team) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy - 86);
    ctx.lineTo(cx + 76, cy - 60);
    ctx.lineTo(cx + 76, cy + 6);
    ctx.bezierCurveTo(cx + 76, cy + 56, cx + 42, cy + 84, cx, cy + 98);
    ctx.bezierCurveTo(cx - 42, cy + 84, cx - 76, cy + 56, cx - 76, cy + 6);
    ctx.lineTo(cx - 76, cy - 60);
    ctx.closePath();
    ctx.fillStyle = team.c1 || '#10b981';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.stroke();
    ctx.fillStyle = contrastInk(team.c1);
    ctx.font = '900 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText((team.code || 'FC').slice(0, 3), cx, cy + 16);
    ctx.restore();
  }

  drawShield(250, 320, model.home);
  drawShield(830, 320, model.away);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 38px sans-serif';
  ctx.fillText(model.home.name.slice(0, 16), 250, 466);
  ctx.fillText(model.away.name.slice(0, 16), 830, 466);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 21px sans-serif';
  ctx.fillText(`HOME · ${model.home.form.join('')}`, 250, 502);
  ctx.fillText(`AWAY · ${model.away.form.join('')}`, 830, 502);

  // Center xG score
  ctx.fillStyle = '#7c90a5';
  ctx.font = '700 20px sans-serif';
  ctx.fillText('EXPECTED GOALS (xG)', 540, 290);
  ctx.fillStyle = '#34d399';
  ctx.font = '900 58px monospace';
  ctx.fillText(model.lamH.toFixed(2), 446, 355);
  ctx.fillStyle = '#64748b';
  ctx.fillText(':', 540, 350);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText(model.lamA.toFixed(2), 634, 355);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 22px monospace';
  const topS = model.scorelines[0];
  ctx.fillText(`Most Likely: ${topS.h}–${topS.a} (${(topS.p * 100).toFixed(1)}%)`, 540, 404);

  // 1X2 Bar
  const bx = 84, by = 560, bw = 912, bh = 30;
  const wH = bw * model.probs.pH;
  const wD = bw * model.probs.pD;
  const wA = bw - wH - wD;
  ctx.fillStyle = '#10b981'; ctx.fillRect(bx, by, wH - 3, bh);
  ctx.fillStyle = '#f59e0b'; ctx.fillRect(bx + wH, by, wD - 3, bh);
  ctx.fillStyle = '#38bdf8'; ctx.fillRect(bx + wH + wD, by, wA, bh);

  // 3 Probability Boxes
  const boxes = [
    { lbl: `${model.home.code} WIN`, p: model.probs.pH, col: '#34d399' },
    { lbl: 'DRAW', p: model.probs.pD, col: '#fbbf24' },
    { lbl: `${model.away.code} WIN`, p: model.probs.pA, col: '#7dd3fc' }
  ];
  boxes.forEach((b, i) => {
    const x = 84 + i * 312;
    ctx.fillStyle = 'rgba(18,28,38,0.92)';
    roundRect(x, 616, 288, 152, 20);
    ctx.fill();
    ctx.strokeStyle = '#253749';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 20px sans-serif';
    ctx.fillText(b.lbl, x + 144, 656);
    ctx.fillStyle = b.col;
    ctx.font = '900 54px monospace';
    ctx.fillText(`${(b.p * 100).toFixed(1)}%`, x + 144, 716);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 22px monospace';
    ctx.fillText(`Fair Odds ${(1 / Math.max(b.p, 0.01)).toFixed(2)}`, x + 144, 750);
  });

  // Key Markets Strip
  const mkts = [
    ['OVER 2.5', `${(model.overProbs[2.5] * 100).toFixed(1)}%`],
    ['BTTS YES', `${(model.bttsYes * 100).toFixed(1)}%`],
    ['CORNERS', `${model.props.expCorners.toFixed(1)}`],
    ['CARDS', `${model.props.expYellows.toFixed(1)}`]
  ];
  mkts.forEach((m, i) => {
    const x = 84 + i * 234;
    ctx.fillStyle = '#111b25';
    roundRect(x, 804, 210, 110, 16);
    ctx.fill();
    ctx.strokeStyle = '#223244';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7c90a5';
    ctx.font = '700 18px sans-serif';
    ctx.fillText(m[0], x + 105, 844);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '900 38px monospace';
    ctx.fillText(m[1], x + 105, 892);
  });

  // Top 4 Factor Drivers
  ctx.fillStyle = '#111b25';
  roundRect(84, 948, 912, 236, 20);
  ctx.fill();
  ctx.strokeStyle = '#223244';
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '800 20px sans-serif';
  ctx.fillText('TOP MODEL DRIVERS (DIXON-COLES + ELO + 12 ASPECTS)', 116, 992);

  const topImp = [...model.impacts].sort((a, b) => Math.abs(b.dpNet) - Math.abs(a.dpNet)).slice(0, 4);
  topImp.forEach((imp, i) => {
    const y = 1042 + i * 36;
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 22px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${imp.num}. ${imp.name}`, 116, y);
    const who = imp.dpNet >= 0 ? model.home.code : model.away.code;
    ctx.fillStyle = Math.abs(imp.dpNet) < 0.3 ? '#64748b' : imp.dpNet >= 0 ? '#34d399' : '#7dd3fc';
    ctx.font = '800 22px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${who} +${Math.abs(imp.dpNet).toFixed(1)}%`, 964, y);
  });

  // Top 3 exact scorelines row
  const sStr = model.scorelines.slice(0, 4).map(s => `${s.h}–${s.a} (${(s.p * 100).toFixed(0)}%)`).join('   ·   ');
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 21px monospace';
  ctx.fillText(`TOP SCORES:  ${sStr}`, 540, 1226);

  // Responsible Footer Disclaimer
  ctx.fillStyle = '#64748b';
  ctx.font = '600 17px sans-serif';
  ctx.fillText('Statistical probability preview based on user-editable model inputs — NOT guaranteed betting advice.', 540, 1278);

  return c.toDataURL('image/png');
}
