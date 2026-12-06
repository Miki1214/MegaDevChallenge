// Renders 4471-two-problems the way the desk layout and CauseTable do.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), 'src/lib/data');
const reports = JSON.parse(readFileSync(join(root, 'reports-4471.json'), 'utf8'));
const notes = JSON.parse(readFileSync(join(root, 'desk-notes.json'), 'utf8'));
const tenants = {};
for (const file of readdirSync(join(root, 'tenants'))) {
  const tenant = JSON.parse(readFileSync(join(root, 'tenants', file), 'utf8'));
  tenants[tenant.handle] = tenant;
}

const DATE_HINT = { 'booking-v2': 'DD/MM/YYYY', 'booking-v3': 'MM/DD/YYYY' };

function dayFirst(locale) {
  const order = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(Date.UTC(2026, 0, 2, 12)))
    .map((part) => part.type);
  return order.indexOf('day') < order.indexOf('month');
}

function causeOf(report, tenant) {
  if (!tenant || !dayFirst(tenant.locale)) return null;
  return report.channel === 'form' && DATE_HINT[tenant.form].startsWith('MM') ? 'hint' : 'parser';
}

function uniqueById(rows) {
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function fnv1a(text, seed) {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}
function deskRef(signature) {
  const text = signature.trim();
  const a = fnv1a(text, 0x811c9dc5);
  const b = fnv1a(text, 0x9e3779b9);
  let bits = (BigInt(a) << 8n) | BigInt(b & 0xff);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out = ALPHABET[Number(bits & 31n)] + out;
    bits >>= 5n;
  }
  return `DR-${out.slice(0, 4)}-${out.slice(4)}`;
}

const page = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'src/routes/kb/incidents/4471-two-problems/+page.svx'), 'utf8');
const signature = page.match(/^signature:\s*"?([^"\n]+)"?/m)[1];
const reviewed = '2026-12-06';
const ticket = 4471;
const merged = uniqueById(reports).filter((row) => row.mergedInto === ticket);
const buckets = new Map();
for (const row of merged) {
  const cause = causeOf(row, tenants[row.tenant]) ?? 'unplaced';
  buckets.set(cause, [...(buckets.get(cause) ?? []), row]);
}
const groups = [...buckets.entries()]
  .map(([cause, rows]) => {
    const days = rows.map((row) => row.receivedAt.slice(0, 10)).sort();
    const taggedAs = {};
    for (const row of rows) taggedAs[row.meta.intakeTag] = (taggedAs[row.meta.intakeTag] ?? 0) + 1;
    return {
      cause,
      reports: rows,
      taggedAs,
      tenants: new Set(rows.map((row) => row.tenant)).size,
      firstSeen: days[0],
      lastSeen: days[days.length - 1],
      mergedInto: [...new Set(rows.flatMap((row) => (row.mergedInto ? [row.mergedInto] : [])))],
    };
  })
  .sort((a, b) => b.reports.length - a.reports.length);
const owner = groups.find((group) => group.mergedInto.includes(ticket))?.cause ?? null;
const tags = (group) =>
  Object.entries(group.taggedAs)
    .sort((a, b) => b[1] - a[1])
    .map(([tag, count]) => `${tag} ×${count}`)
    .join(' · ');
const age = Math.floor((Date.now() - new Date(reviewed).getTime()) / 86_400_000);
const esc = (value) =>
  String(value).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]);

const rows = groups
  .map((group) => {
    const wrong = group.cause !== owner;
    const where = group.cause === owner ? `#${ticket}` : 'not this ticket — no ticket of its own';
    return `<tr class="${wrong ? 'wrong' : ''}"><td><code>${esc(group.cause)}</code></td><td>${group.reports.length}</td><td class="tags">${esc(tags(group))}</td><td>${group.tenants}</td><td>${esc(group.firstSeen)} → ${esc(group.lastSeen)}</td><td>${esc(where)}</td></tr>`;
  })
  .join('\n');
const notesHtml = groups
  .map((group) => {
    const moved = group.reports.filter((row) => notes.oneDayMove.includes(row.id)).length;
    return moved
      ? `<p class="note">${moved} reports read as a one-day move; filed under <code>${esc(group.cause)}</code> by tenant.</p>`
      : '';
  })
  .join('\n');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>#4471 · two problems in one ticket · support kb</title>
<style>
  :root {
    --bg: #fbfaf7; --fg: #1d1d1b; --muted: #6b6a66; --line: #e3e0d8;
    --accent: #2f6f5e; --warn: #b4501f; --warn-bg: #fbeee6; --note-bg: #eef5f2;
    --mono: ui-monospace, 'Cascadia Code', Menlo, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #171716; --fg: #ecebe6; --muted: #9c9a93; --line: #34332f;
      --accent: #6fbfa6; --warn: #f0905d; --warn-bg: #3a2418; --note-bg: #1d2c27;
    }
  }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.6 system-ui, sans-serif; }
  .kb table { border-collapse: collapse; width: 100%; margin: 1rem 0; font-size: 0.92rem; }
  .kb th, .kb td { border-bottom: 1px solid var(--line); padding: 0.35rem 0.5rem; text-align: left; }
  .kb code { font-family: var(--mono); font-size: 0.88em; }
  .kb a { color: var(--accent); }
  .kb { max-width: 760px; margin: 0 auto; padding: 2rem 16px 4rem; }
  .crumb { font: 0.8rem var(--mono); text-decoration: none; color: var(--muted); }
  h1 { margin: 0.25rem 0 0.5rem; line-height: 1.2; }
  .meta { display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; color: var(--muted); font-size: 0.85rem; margin: 0; }
  .status { border: 1px solid var(--line); border-radius: 99px; padding: 0 0.6rem; }
  .stale { color: var(--warn); font-weight: 600; }
  .banner { background: var(--warn-bg); color: var(--warn); padding: 0.6rem 1rem; border-radius: 6px; }
  footer { margin-top: 3rem; color: var(--muted); font-size: 0.8rem; border-top: 1px solid var(--line); padding-top: 1rem; }
  .sum { font-size: 1.1rem; }
  .tags { color: var(--muted); font-size: 0.85em; }
  .note { color: var(--muted); font-size: 0.85em; }
  .wrong td { background: var(--warn-bg); }
  .wrong td:last-child { color: var(--warn); font-weight: 600; }
  .stamp { margin: 2rem 0 0; font: 0.85rem var(--mono); color: var(--muted); }
  .stamp b { color: var(--accent); letter-spacing: 0.04em; }
</style>
</head>
<body>
<div class="kb">
  <header>
    <a class="crumb" href="/kb">support desk · kb</a>
    <h1>#4471 · two problems in one ticket</h1>
    <p class="meta">
      <span>owner <b>Michal Ilczuk</b></span>
      <span class="status open">open</span>
      <span${age > 180 ? ' class="stale"' : ''}>reviewed ${reviewed} · ${age} days ago${age > 180 ? ' · stale' : ''}</span>
    </p>
  </header>
  ${age > 180 ? `<p class="banner">Nobody has re-read this page in ${age} days. Check it against the live views before you rely on it.</p>` : ''}
  <main>
    <p>#4471 was merged as one known date bug, with one fix queued. The cause table below is built from the reports. It shows more than one cause. The cause with the most reports owns the ticket. Each other cause was merged here and has no ticket of its own.</p>
    <h2>What the reports are</h2>
    <p class="sum"><strong>${merged.length}</strong> reports merged into #${ticket} · <strong>${groups.length}</strong> ${groups.length === 1 ? 'cause' : 'causes'}</p>
    <table>
      <thead><tr><th>cause</th><th>reports</th><th>tagged as</th><th>tenants</th><th>seen</th><th></th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>
    ${notesHtml}
    <p><strong>parser.</strong> The shared parser reads every date month first. A day-first tenant's dates come out with the day and the month swapped. App, email, and a day-first hint all land here.</p>
    <p><strong>hint.</strong> booking-v3 prints <code>MM/DD/YYYY</code> under the date field. A day-first tenant's people type what that hint says, and the form reads the date the tenant's way. That is a different bug, and it only arrives on the form channel.</p>
    <p>Reports the desk read as a one-day move stay in the count for the cause their tenant and channel select. The table footnotes them.</p>
    <h2>Engineering update</h2>
    <p>The desk closed #4471 on 05 Oct.</p>
    <ul>
      <li><strong>parser.</strong> Fixed. <code>fix(dates): parse dd/mm for eu locales</code></li>
      <li><strong>hint.</strong> Won't fix. booking-v3 form retired.</li>
    </ul>
    <p class="stamp">desk ref <b>${deskRef(signature)}</b></p>
  </main>
  <footer>Pages are written by people. Tables and charts are built from data at render time.</footer>
</div>
</body>
</html>
`;

const out = join(dirname(fileURLToPath(import.meta.url)), 'rendered', '4471-two-problems.html');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(groups.map((group) => `${group.cause} ${group.reports.length} owner=${group.cause === owner}`).join('\n'));
console.log('stamp', deskRef(signature));
console.log('wrote', out);
