import { formatValue, KIND_LABELS, monthLabel, periodLabel, type ImpactSnapshot, type IndicatorSummary } from "@sector/shared/impact";
import { esc, brandMark } from "../report/render.js";
import { DEFAULT_BRAND, type Brand } from "../report/brand.js";

// Impact and donor (CSR) reports as one self-contained HTML document: no scripts, inline SVG charts,
// rendered from the frozen snapshot only (build plan 2026-12-19, section 2). Every figure is labelled as
// reported by the organisation; missing months say "Not recorded", never zero.

const shortMonth = (m: string) => monthLabel(m).slice(0, 3) + " " + m.slice(2, 4);

/** A bar per month. Missing months show an outlined stub, so a gap never looks like zero. */
export function barChart(ind: IndicatorSummary): string {
  const W = 640, H = 200, top = 24, bottom = 36, left = 8;
  const values = ind.series.map((s) => s.value);
  const max = Math.max(ind.unit === "percent" ? 100 : 0, ...values.map((v) => v ?? 0)) || 1;
  const n = ind.series.length, slot = (W - left * 2) / n, bar = Math.max(6, Math.min(48, slot * 0.6));
  const plotH = H - top - bottom;
  const bars = ind.series.map((s, i) => {
    const x = left + slot * i + (slot - bar) / 2;
    const label = n <= 12 || i % Math.ceil(n / 12) === 0 ? `<text x="${(x + bar / 2).toFixed(1)}" y="${H - 14}" text-anchor="middle" class="ax">${esc(shortMonth(s.month))}</text>` : "";
    if (s.value === null) return `<rect x="${x.toFixed(1)}" y="${(top + plotH - 6).toFixed(1)}" width="${bar.toFixed(1)}" height="6" class="nr"><title>${esc(monthLabel(s.month))}: Not recorded</title></rect>${label}`;
    const h = Math.max(2, (s.value / max) * plotH);
    const y = top + plotH - h;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bar.toFixed(1)}" height="${h.toFixed(1)}" rx="3" class="bar"><title>${esc(monthLabel(s.month))}: ${esc(formatValue(ind.unit, s.value))}</title></rect>${n <= 12 ? `<text x="${(x + bar / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" class="val">${esc(formatValue(ind.unit, s.value))}</text>` : ""}${label}`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ind.name)} by month"><line x1="${left}" x2="${W - left}" y1="${top + plotH}" y2="${top + plotH}" class="base"/>${bars}</svg>`;
}

function indicatorRows(inds: IndicatorSummary[]): string {
  return inds.map((i) => `<tr><td><strong>${esc(i.name)}</strong>${i.kind === "outcome" && i.measurementMethod ? `<br><span class="muted">Measured by ${esc(i.measurementMethod)}</span>` : ""}</td>
<td>${esc(KIND_LABELS[i.kind])}</td><td class="num">${esc(formatValue(i.unit, i.total))}${i.unit === "percent" && i.latestMonth ? `<br><span class="muted">${esc(monthLabel(i.latestMonth))}</span>` : ""}</td>
<td class="num">${i.target !== null ? esc(formatValue(i.unit, i.target)) : `<span class="muted">None set</span>`}${i.progressPercent !== null ? `<br><span class="muted">${i.progressPercent}% reached</span>` : ""}</td>
<td class="num">${i.monthsRecorded} of ${i.monthsInPeriod}</td><td>${i.sources.length ? esc(i.sources.join("; ")) : `<span class="muted">Not recorded</span>`}</td></tr>`).join("");
}

export function renderImpactHtml(s: ImpactSnapshot, brand: Brand = DEFAULT_BRAND): string {
  const period = periodLabel(s.from, s.to);
  const csr = s.template === "csr";
  const label = s.kind === "impact" ? "impact report" : csr ? "CSR report" : "donor report";
  const date = new Date(s.generatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  const money = (v: number | null) => (v === null ? "Not provided" : formatValue("inr", v));

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(brand.name)} ${esc(label)}: ${esc(s.organizationName)}</title>
<style>
:root{--ink:#17201b;--muted:#59625c;--line:#e3e7e3;--tint:#f5f8f6;--pine:#0b6b48;--pine-deep:#0f3326;--pine-soft:#e7f3ec}
*{box-sizing:border-box}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;color:var(--ink);font:16px/1.6 "Public Sans",system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:780px;margin:0 auto;padding:56px 28px 72px}
h1,h2{font-family:Newsreader,Georgia,serif;font-weight:500;letter-spacing:-0.01em}
h1{font-size:36px;line-height:1.15;margin:6px 0 4px}h2{font-size:28px;margin:0 0 6px;break-after:avoid}h3{font-size:17px;margin:28px 0 8px;break-after:avoid}
p{margin:0}.muted{color:var(--muted)}
.brand{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px;color:var(--pine-deep)}
.brand i{width:10px;height:10px;border-radius:50%;background:var(--pine);display:inline-block}
.brand-logo{height:36px;width:auto;max-width:180px;object-fit:contain;margin-right:6px}
.byline{color:var(--muted);font-size:15px}
section{margin-top:56px}
.box{margin-top:28px;padding:22px 24px;border-radius:14px;background:var(--tint)}
.facts{display:grid;grid-template-columns:1fr 1fr;gap:12px 24px;margin-top:8px}.facts p:first-child{font-size:13px;color:var(--muted)}.facts strong{font-size:18px}
.story p{margin-top:6px;max-width:66ch}
table{width:100%;border-collapse:collapse;font-size:14px;margin:12px 0}
th,td{text-align:left;padding:9px 10px 9px 0;border-bottom:1px solid var(--line);vertical-align:top}
thead th{font-size:13px;color:var(--muted);font-weight:600}.num{text-align:right;white-space:nowrap}
.chart{width:100%;height:auto;margin:6px 0 2px}.chart .bar{fill:var(--pine)}.chart .nr{fill:none;stroke:#9aa39d;stroke-dasharray:3 2}
.chart .base{stroke:var(--line)}.chart .ax{font:11px system-ui;fill:#59625c}.chart .val{font:11px system-ui;fill:#17201b}
.chart-wrap{break-inside:avoid;margin-top:16px}
.note{font-size:14px;color:var(--muted);margin-top:12px;max-width:68ch}
footer{margin-top:56px;font-size:13px;color:var(--muted)}
@page{size:A4;margin:16mm 15mm}@media print{main{max-width:none;padding:0 15mm}section{margin-top:40px}.programme{break-before:page}}
@media (max-width:640px){.facts{grid-template-columns:1fr}main{padding:32px 18px}}
</style></head><body><main>
<header>
${brandMark(brand, label)}
<h1>${esc(s.organizationName)}</h1>
<p class="byline">${esc(period)}${s.funder ? ` · Prepared for ${esc(s.funder.name)}` : ""} · ${esc(date)}</p>
${s.funder ? `<div class="box"><h3 style="margin-top:0">${csr ? "CSR project summary" : "Grant summary"}</h3><div class="facts">
<div><p>Funder</p><strong>${esc(s.funder.name)}</strong></div>
${csr ? `<div><p>CSR-1 registration number</p><strong>${s.csr1RegistrationNo ? esc(s.csr1RegistrationNo) : "Not provided"}</strong></div>` : ""}
<div><p>Amount sanctioned</p><strong>${esc(money(s.funder.amountSanctioned))}</strong></div>
<div><p>Amount used in ${esc(period)}</p><strong>${esc(money(s.funder.amountUtilised))}</strong></div>
</div></div>` : ""}
<div class="box"><h3 style="margin-top:0">In short</h3><div class="story">${s.programmes.map((p) => p.story.map((line) => `<p>${esc(line)}</p>`).join("")).join("")}</div></div>
</header>
${s.programmes.map((p) => {
  const charted = p.indicators.filter((i) => i.total !== null && i.series.length > 1);
  return `<section class="programme"><h2>${esc(p.name)}</h2>
${csr && p.csrArea ? `<p class="muted">Schedule VII area (${esc(p.csrArea)}): ${esc(p.csrAreaLabel ?? "")}</p>` : ""}
${p.description ? `<p class="note">${esc(p.description)}</p>` : ""}
${p.indicators.length ? `<table><thead><tr><th>Indicator</th><th>Kind</th><th class="num">Result for the period</th><th class="num">Target</th><th class="num">Months recorded</th><th>Source</th></tr></thead><tbody>${indicatorRows(p.indicators)}</tbody></table>` : `<p class="note">No indicators set up yet.</p>`}
${charted.map((i) => `<div class="chart-wrap"><h3>${esc(i.name)} by month</h3>${barChart(i)}</div>`).join("")}
</section>`;
}).join("\n")}
<section><h2>About these figures</h2>
<p class="note">All figures are reported by ${esc(s.organizationName)} and were reviewed by its own team before this report was made. They are not audited or verified by ${esc(brand.name)}. Counts and rupee amounts are totals for the period; percentages are the latest month's value. A dashed outline in a chart, or "Not recorded" in a table, means no reviewed figure was entered for that month; it does not mean zero. Activity and output figures count work done; only outcome figures describe change, and only as measured by the method stated.</p>
${csr ? `<p class="note">The company reports its CSR spending in its own annual filing with the Ministry of Corporate Affairs (Form CSR-2). This report gives programme figures for that purpose; it is not a certificate, an audit or a utilisation certificate.</p>` : ""}
</section>
<footer>Prepared with ${esc(brand.name)} on ${esc(date)} for ${esc(s.organizationName)}.${brand.contact ? ` ${esc(brand.contact)}.` : ""}</footer>
</main></body></html>`;
}
