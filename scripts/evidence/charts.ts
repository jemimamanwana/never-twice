// Static SVG charts for docs/EVIDENCE.md. They're images on GitHub (no hover), so every bar carries
// its value as a label and each chart has a table beside it in the report. Light surface only.
// Colours: the dataviz skill's validated categorical slots 1-3 (pass all-pairs CVD checks).
import type { Study1 } from './study1';
import type { Study2 } from './study2';
import type { CI } from './lib';

const C = {
  surface: '#ffffff', text: '#191919', muted: '#666666', grid: '#e6e6e6', axis: '#bdbdbd',
  s1: '#257de0', s2: '#f47230', s3: '#00b894',
};
const FONT = `font-family="-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const p0 = (x: number) => `${Math.round(x * 100)}%`;
const p1 = (x: number) => `${(x * 100).toFixed(1)}%`;

function frame(w: number, h: number, title: string, subtitle: string, body: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}" ${FONT}>
<rect width="${w}" height="${h}" fill="${C.surface}"/>
<text x="24" y="32" font-size="16" font-weight="600" fill="${C.text}">${esc(title)}</text>
<text x="24" y="52" font-size="12" fill="${C.muted}">${esc(subtitle)}</text>
${body}
</svg>
`;
}

/** A bar with 4px rounded top, square at the baseline. */
function bar(x: number, y: number, w: number, h: number, fill: string) {
  if (h <= 0) return '';
  const r = Math.min(4, h, w / 2);
  return `<path d="M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z" fill="${fill}"/>`;
}

export function daysChart(s: Study1['strict'], label: string) {
  const W = 720, H = 340, L = 56, R = 24, T = 76, B = 52;
  const data = s.daysToReturnHistogram;
  const max = Math.max(...data.map((d) => d.bugs), 1);
  const nice = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / nice) * nice;
  const pw = W - L - R, ph = H - T - B;
  const bw = pw / data.length;
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const v = (top / 4) * i, y = T + ph - (v / top) * ph;
    g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${i ? C.grid : C.axis}"/>`;
    g += `<text x="${L - 8}" y="${y + 4}" font-size="11" fill="${C.muted}" text-anchor="end">${Math.round(v).toLocaleString('en-US')}</text>`;
  }
  data.forEach((d, i) => {
    const h = (d.bugs / top) * ph, x = L + i * bw + bw * 0.2, w = bw * 0.6, y = T + ph - h;
    g += bar(x, y, w, h, C.s1);
    g += `<text x="${x + w / 2}" y="${y - 6}" font-size="11" fill="${C.text}" text-anchor="middle">${d.bugs.toLocaleString('en-US')}</text>`;
    g += `<text x="${x + w / 2}" y="${T + ph + 18}" font-size="11" fill="${C.muted}" text-anchor="middle">${esc(d.bucket)}</text>`;
  });
  g += `<text x="${L}" y="${H - 10}" font-size="11" fill="${C.muted}">Time from the fix to the first time it came back. Fixed bugs that came back, ${label} definition.</text>`;
  return frame(W, H, 'How long until a fixed bug came back', `Median ${Math.round(s.medianDaysToReturn)} days (middle half: ${Math.round(s.p25DaysToReturn)}–${Math.round(s.p75DaysToReturn)} days)`, g);
}

type Row = { name: string; color: string; r1: CI; r5: CI; fa: CI };

export function recallChart(t: Study2['test']) {
  const rows: Row[] = [
    { name: `Never Twice (threshold ${t.engine.threshold.toFixed(2)})`, color: C.s1, r1: t.engine.recall1, r5: t.engine.recall5, fa: t.engine.falseAlert },
    { name: `Keyword overlap (threshold ${t.keyword.threshold.toFixed(2)})`, color: C.s2, r1: t.keyword.recall1, r5: t.keyword.recall5, fa: t.keyword.falseAlert },
    { name: 'Random (5 per issue)', color: C.s3, r1: t.random.recall1, r5: t.random.recall5, fa: t.random.falseAlert },
  ];
  const metrics: [string, keyof Row][] = [['Recall@1 (higher is better)', 'r1'], ['Recall@5 (higher is better)', 'r5'], ['False-alert rate (lower is better)', 'fa']];
  const W = 760, H = 380, L = 56, R = 24, T = 108, B = 56;
  const pw = W - L - R, ph = H - T - B;
  let g = '';
  // legend, one row
  let lx = 24;
  for (const r of rows) {
    g += `<rect x="${lx}" y="66" width="12" height="12" rx="2" fill="${r.color}"/><text x="${lx + 18}" y="76" font-size="12" fill="${C.text}">${esc(r.name)}</text>`;
    lx += 26 + r.name.length * 6.6;
  }
  for (let i = 0; i <= 4; i++) {
    const y = T + ph - (i / 4) * ph;
    g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="${i ? C.grid : C.axis}"/>`;
    g += `<text x="${L - 8}" y="${y + 4}" font-size="11" fill="${C.muted}" text-anchor="end">${i * 25}%</text>`;
  }
  const gw = pw / metrics.length, bw = Math.min(44, (gw * 0.7) / rows.length);
  metrics.forEach(([label, k], mi) => {
    const x0 = L + mi * gw + (gw - bw * rows.length - 2 * (rows.length - 1)) / 2;
    rows.forEach((r, ri) => {
      const ci = r[k] as CI;
      const x = x0 + ri * (bw + 2), h = ci.value * ph, y = T + ph - h;
      g += bar(x, y, bw, h, r.color);
      const ylo = T + ph - ci.lo * ph, yhi = T + ph - ci.hi * ph, cx = x + bw / 2;
      if (Number.isFinite(ci.lo) && ci.hi - ci.lo > 0.002) {
        g += `<line x1="${cx}" x2="${cx}" y1="${ylo}" y2="${yhi}" stroke="${C.text}" stroke-width="1.5"/>`;
        g += `<line x1="${cx - 5}" x2="${cx + 5}" y1="${yhi}" y2="${yhi}" stroke="${C.text}" stroke-width="1.5"/><line x1="${cx - 5}" x2="${cx + 5}" y1="${ylo}" y2="${ylo}" stroke="${C.text}" stroke-width="1.5"/>`;
      }
      g += `<text x="${cx}" y="${Math.min(y, yhi) - 6}" font-size="11" fill="${C.text}" text-anchor="middle">${ci.value < 0.1 ? p1(ci.value) : p0(ci.value)}</text>`;
    });
    g += `<text x="${L + mi * gw + gw / 2}" y="${T + ph + 20}" font-size="12" fill="${C.text}" text-anchor="middle">${esc(label)}</text>`;
  });
  g += `<text x="24" y="${H - 12}" font-size="11" fill="${C.muted}">Held-out half: ${t.projects} projects, ${t.positives.toLocaleString('en-US')} repeats, ${t.negatives.toLocaleString('en-US')} unlinked issues. Whiskers: 95% bootstrap CI, resampling projects.</text>`;
  return frame(W, H, 'Would Never Twice have caught the repeat?', 'Recall: the original bug is in the top 1 / top 5 alerts. False alert: any alert on an unlinked issue.', g);
}

export function tradeoffChart(t: Study2['test']) {
  const W = 720, H = 420, L = 64, R = 32, T = 92, B = 60;
  const pw = W - L - R, ph = H - T - B;
  const sx = (v: number) => L + v * pw, sy = (v: number) => T + ph - v * ph;
  let g = '';
  g += `<rect x="24" y="64" width="12" height="12" rx="2" fill="${C.s1}"/><text x="42" y="74" font-size="12" fill="${C.text}">Never Twice</text>`;
  g += `<rect x="140" y="64" width="12" height="12" rx="2" fill="${C.s2}"/><text x="158" y="74" font-size="12" fill="${C.text}">Keyword overlap</text>`;
  for (let i = 0; i <= 4; i++) {
    const v = i / 4;
    g += `<line x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}" stroke="${i ? C.grid : C.axis}"/>`;
    g += `<text x="${L - 8}" y="${sy(v) + 4}" font-size="11" fill="${C.muted}" text-anchor="end">${i * 25}%</text>`;
    g += `<text x="${sx(v)}" y="${T + ph + 18}" font-size="11" fill="${C.muted}" text-anchor="middle">${i * 25}%</text>`;
  }
  const line = (pts: { recall5: number; falseAlert: number }[], color: string) =>
    `<polyline fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" points="${pts.map((p) => `${sx(p.falseAlert).toFixed(1)},${sy(p.recall5).toFixed(1)}`).join(' ')}"/>`;
  g += line(t.keywordCurve, C.s2) + line(t.engineCurve, C.s1);
  const dot = (fa: number, r5: number, color: string, label: string, dy: number) =>
    `<circle cx="${sx(fa)}" cy="${sy(r5)}" r="5" fill="${color}" stroke="${C.surface}" stroke-width="2"/><text x="${sx(fa) + 10}" y="${sy(r5) + dy}" font-size="11" fill="${C.text}">${esc(label)}</text>`;
  g += dot(t.keyword.falseAlert.value, t.keyword.recall5.value, C.s2, `tuned ${t.keyword.threshold.toFixed(2)}`, 14);
  g += dot(t.engine.falseAlert.value, t.engine.recall5.value, C.s1, `tuned ${t.engine.threshold.toFixed(2)}`, -8);
  g += `<text x="${L + pw / 2}" y="${H - 22}" font-size="12" fill="${C.text}" text-anchor="middle">False-alert rate on unlinked issues</text>`;
  g += `<text transform="translate(18 ${T + ph / 2}) rotate(-90)" font-size="12" fill="${C.text}" text-anchor="middle">Recall@5</text>`;
  return frame(W, H, 'Every threshold, on the held-out half', 'Each line sweeps its threshold from 0 to 1. Up and to the left is better. Dots: thresholds picked on the tuning half.', g);
}
