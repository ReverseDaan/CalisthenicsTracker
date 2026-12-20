import { Store, firebaseEnabled, emptyState } from './store.js';
import { ASSIST_OPTIONS, DEFAULT_SKILLS } from './defaults.js';
import { lineChart, attachChart } from './chart.js';

const store = new Store();
const main = document.getElementById('main');
const titleEl = document.getElementById('title');
const backBtn = document.getElementById('back');

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: '2-digit' });
const unit = (step) => (step.type === 'hold' ? 's' : '');
const unitLong = (step) => (step.type === 'hold' ? 'seconden' : 'herhalingen');
const phaseText = (step, p) => p ? `${p.sets}× ${p.target}${step.type === 'hold' ? ' sec' : ' reps'}${step.perSide ? ' per kant' : ''}` : 'nog geen doel';
const phaseIndex = (step) => {
  const n = (step.phases || []).length;
  return n ? Math.min(Math.max(0, S().phase[step.id] || 0), n - 1) : -1;
};
const currentPhase = (step) => (step.phases || [])[phaseIndex(step)] || null;
const targetText = (step) => phaseText(step, currentPhase(step));
const phaseShort = (step) => {
  const n = (step.phases || []).length;
  const p = currentPhase(step);
  return n ? `fase ${phaseIndex(step) + 1}/${n} · ${p.sets}×${p.target}${step.type === 'hold' ? 's' : ''}` : 'nog geen doel';
};

// YouTube-links omzetten naar een embed; andere links als afbeelding/video/link tonen.
function youtubeId(url) {
  const m = String(url).match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|v\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}
function mediaHtml(m) {
  const id = youtubeId(m.url);
  const cap = m.title ? `<div class="small muted">${esc(m.title)}</div>` : '';
  if (id) return `<div class="media"><div class="embed"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${esc(m.title || 'Video')}" loading="lazy" allowfullscreen allow="encrypted-media; picture-in-picture"></iframe></div>${cap}<a class="small" href="${esc(m.url)}" target="_blank" rel="noopener">Open op YouTube ↗</a></div>`;
  if (/\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(m.url)) return `<div class="media"><img src="${esc(m.url)}" alt="${esc(m.title || '')}" loading="lazy">${cap}</div>`;
  if (/\.(mp4|webm|mov)(\?|$)/i.test(m.url)) return `<div class="media"><video src="${esc(m.url)}" controls playsinline preload="metadata"></video>${cap}</div>`;
  return `<div class="media"><a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.title || m.url)} ↗</a></div>`;
}
const BASIS_LABEL = { bron: 'Uit de bron', principe: 'Algemeen principe toegepast' };

const S = () => store.state;
const findSkill = (id) => S().skills.find((s) => s.id === id);
const findStep = (stepId) => {
  for (const sk of S().skills) {
    const st = sk.steps.find((x) => x.id === stepId);
    if (st) return { skill: sk, step: st };
  }
  return null;
};
const isDone = (id) => Boolean(S().done[id]);
function status(skill, step) {
  if (isDone(step.id)) return 'done';
  const reqs = (step.requires || []).filter((r) => skill.steps.some((s) => s.id === r));
  return reqs.every(isDone) ? 'open' : 'locked';
}
const logsFor = (stepId) => S().logs.filter((l) => l.stepId === stepId).sort((a, b) => a.date.localeCompare(b.date) || (a.created || 0) - (b.created || 0));
const best = (log) => Math.max(0, ...log.sets.map((s) => Number(s.value) || 0));
const volume = (log) => log.sets.reduce((t, s) => t + (Number(s.value) || 0), 0);
const unassisted = (s) => !s.assist || s.assist === 'Geen';
// Haalde deze training het doel van de fase waarin hij gelogd is?
const hitTarget = (step, log) => {
  const p = log.phaseGoal || currentPhase(step);
  if (!p) return false;
  return log.sets.filter((s) => (Number(s.value) || 0) >= p.target && (step.assisted || unassisted(s))).length >= p.sets;
};
function setSummary(step, log) {
  return log.sets.map((s) => {
    let t = `${s.value}${unit(step)}`;
    if (!unassisted(s)) t += ` <span class="muted">(${esc(s.assist)})</span>`;
    if (Number(s.weight)) t += ` <span class="muted">(${s.weight} kg)</span>`;
    return t;
  }).join(' · ');
}

// Diepte (niveau) per stap = langste pad vanaf een stap zonder voorwaarden.
function levels(skill) {
  const ids = new Set(skill.steps.map((s) => s.id));
  const memo = {};
  const depth = (step, seen = new Set()) => {
    if (memo[step.id] != null) return memo[step.id];
    if (seen.has(step.id)) return 0; // cyclus-beveiliging
    seen.add(step.id);
    const reqs = (step.requires || []).filter((r) => ids.has(r));
    const d = reqs.length ? 1 + Math.max(...reqs.map((r) => depth(skill.steps.find((s) => s.id === r), seen))) : 0;
    return (memo[step.id] = d);
  };
  skill.steps.forEach((s) => depth(s));
  // Schuif stappen zo laat mogelijk (direct boven hun eerste vervolgstap),
  // zodat lijnen niet dwars door andere stappen lopen.
  const order = [...skill.steps].sort((a, b) => memo[b.id] - memo[a.id]);
  for (const s of order) {
    const deps = skill.steps.filter((x) => (x.requires || []).includes(s.id));
    if (deps.length) memo[s.id] = Math.max(memo[s.id], Math.min(...deps.map((x) => memo[x.id])) - 1);
  }
  return memo;
}

function skillProgress(skill) {
  const done = skill.steps.filter((s) => isDone(s.id)).length;
  return { done, total: skill.steps.length, pct: skill.steps.length ? Math.round((done / skill.steps.length) * 100) : 0 };
}

// ---------- routing ----------
function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  return parts;
}
function go(hash) { location.hash = hash; }
window.addEventListener('hashchange', render);
backBtn.addEventListener('click', () => history.length > 1 ? history.back() : go('#/'));

function setChrome(title, showBack, tab) {
  titleEl.textContent = title;
  backBtn.hidden = !showBack;
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
}

function render() {
  const [view, a, b] = route();
  try {
    switch (view) {
      case 'skill': return viewSkill(a);
      case 'step': return viewStep(a);
      case 'log': return viewLog(a);
      case 'progress': return viewProgress();
      case 'settings': return viewSettings();
      case 'edit': return b ? viewEditStep(a, b) : viewEditSkill(a);
      default: return viewHome();
    }
  } finally {
    window.scrollTo(0, 0);
  }
}

// ---------- views ----------
function viewHome() {
  setChrome('Doelen', false, 'home');
  const cards = S().skills.map((sk) => {
    const p = skillProgress(sk);
    const open = sk.steps.filter((s) => status(sk, s) === 'open');
    return `
      <a class="card skill-card" href="#/skill/${esc(sk.id)}">
        <div class="skill-head"><span class="emoji">${esc(sk.emoji || '⭐')}</span>
          <div><h2>${esc(sk.name)}</h2><div class="muted">${p.done} van ${p.total} stappen gehaald</div></div>
          <div class="pct">${p.pct}%</div></div>
        <div class="bar"><span style="width:${p.pct}%"></span></div>
        ${open.length ? `<div class="chips">${open.map((s) => `<span class="chip">${esc(s.name)}</span>`).join('')}</div>` : ''}
      </a>`;
  }).join('');
  main.innerHTML = `
    <p class="intro">Elke hoofdoefening is opgeknipt in kleinere stappen. Werk aan de <span class="chip">open</span> stappen en markeer ze als gehaald wanneer jij vindt dat je klaar bent.</p>
    ${cards || '<p class="muted">Nog geen doelen. Voeg ze toe via Instellingen.</p>'}
    ${syncNote()}`;
}

function syncNote() {
  if (!firebaseEnabled) return '<p class="note">Data staat lokaal op dit apparaat. Koppel Firebase om te synchroniseren.</p>';
  if (!store.user) return '<p class="note">Niet ingelogd: data staat lokaal. <a href="#/settings">Inloggen</a></p>';
  return '';
}

function viewSkill(id) {
  const sk = findSkill(id);
  if (!sk) return go('#/');
  setChrome(sk.name, true, 'home');
  const lv = levels(sk);
  const maxLv = Math.max(0, ...Object.values(lv));
  const rows = [];
  for (let i = 0; i <= maxLv; i++) rows.push(sk.steps.filter((s) => lv[s.id] === i));
  // Volgorde binnen een rij: gemiddelde positie van ouders (of anders kinderen), zodat lijnen minder kruisen.
  const parents = (s) => s.requires || [];
  const children = (s) => sk.steps.filter((x) => (x.requires || []).includes(s.id)).map((x) => x.id);
  const xpos = {};
  const place = (row) => row.forEach((s, i) => { xpos[s.id] = (i + 0.5) / row.length; });
  rows.forEach(place);
  const avg = (ids) => { const v = ids.filter((id) => xpos[id] != null).map((id) => xpos[id]); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  for (let it = 0; it < 3; it++) {
    for (const row of rows) { // van boven naar beneden: volg de ouders
      const k = new Map(row.map((s) => [s.id, avg(parents(s)) ?? avg(children(s)) ?? xpos[s.id]]));
      row.sort((a, b) => k.get(a.id) - k.get(b.id)); place(row);
    }
    for (const row of [...rows].reverse()) { // van beneden naar boven: volg de kinderen
      const k = new Map(row.map((s) => [s.id, avg(children(s)) ?? avg(parents(s)) ?? xpos[s.id]]));
      row.sort((a, b) => k.get(a.id) - k.get(b.id)); place(row);
    }
  }
  for (const row of rows) { // laatste ronde: ouders bepalen
    const k = new Map(row.map((s) => [s.id, avg(parents(s)) ?? avg(children(s)) ?? xpos[s.id]]));
    row.sort((a, b) => k.get(a.id) - k.get(b.id)); place(row);
  }
  const ROW_H = 104, NODE_H = 70;
  const height = rows.length * ROW_H;
  const pos = {};
  rows.forEach((row, r) => row.forEach((s, i) => {
    pos[s.id] = { x: ((i + 0.5) / row.length) * 100, y: r * ROW_H + 12, n: row.length };
  }));
  const edges = sk.steps.flatMap((s) => (s.requires || []).filter((q) => pos[q]).map((q) => {
    const from = pos[q], to = pos[s.id];
    const done = isDone(q);
    const y1 = from.y + NODE_H, y2 = to.y, my = (y1 + y2) / 2;
    return `<path class="edge ${done ? 'done' : ''}" d="M${from.x} ${y1} C ${from.x} ${my}, ${to.x} ${my}, ${to.x} ${y2}" vector-effect="non-scaling-stroke"/>`;
  })).join('');
  const nodes = sk.steps.map((s) => {
    const p = pos[s.id];
    const st = status(sk, s);
    const n = logsFor(s.id).length;
    const w = p.n >= 3 ? 31 : 44;
    return `<a class="node ${st} ${s.goal ? 'goal' : ''}" href="#/step/${esc(s.id)}"
      style="left:${p.x}%;top:${p.y}px;width:${w}%;height:${NODE_H}px">
      <span class="node-name">${s.goal ? '🏁 ' : ''}${esc(s.name)}</span>
      <span class="node-meta">${st === 'done' ? '✓ gehaald' : esc(phaseShort(s))}${n ? ` · ${n}×` : ''}</span></a>`;
  }).join('');
  const p = skillProgress(sk);
  main.innerHTML = `
    <div class="card"><div class="skill-head"><span class="emoji">${esc(sk.emoji || '⭐')}</span>
      <div><h2>${esc(sk.name)}</h2><div class="muted">${p.done} van ${p.total} stappen gehaald</div></div><div class="pct">${p.pct}%</div></div>
      <div class="bar"><span style="width:${p.pct}%"></span></div>
      <div class="legend"><span class="lg done"></span>gehaald <span class="lg open"></span>open <span class="lg locked"></span>nog niet open</div>
    </div>
    <div class="tree" style="height:${height}px">
      <svg class="edges" viewBox="0 0 100 ${height}" preserveAspectRatio="none">${edges}</svg>
      ${nodes}
    </div>
    <a class="btn ghost block" href="#/edit/${esc(sk.id)}">Ladder aanpassen</a>`;
}

function viewStep(stepId) {
  const f = findStep(stepId);
  if (!f) return go('#/');
  const { skill, step } = f;
  setChrome(step.name, true, 'home');
  const st = status(skill, step);
  const logs = logsFor(step.id);
  const reqNames = (step.requires || []).map((r) => skill.steps.find((s) => s.id === r)).filter(Boolean);
  const nextSteps = skill.steps.filter((s) => (s.requires || []).includes(step.id));
  const maxKg = (l) => Math.max(0, ...l.sets.map((x) => Number(x.weight) || 0));
  const chartData = logs.map((l) => ({ date: l.date, best: best(l), volume: volume(l), weight: maxKg(l), log: l }));
  const hasWeight = chartData.some((d) => d.weight > 0);
  const phases = step.phases || [];
  const pi = phaseIndex(step);
  const cur = currentPhase(step);
  const last = logs[logs.length - 1];
  const lastHit = last && cur && hitTarget(step, { ...last, phaseGoal: cur });
  const editHref = `#/edit/${encodeURIComponent(skill.id)}/${encodeURIComponent(step.id)}`;

  let suggestion = '';
  if (lastHit && pi < phases.length - 1) {
    suggestion = `<div class="suggest">🎯 Je haalde ${esc(phaseText(step, cur))} op ${fmtDate(last.date)}. Klaar voor fase ${pi + 2} (${esc(phaseText(step, phases[pi + 1]))})?
      <button class="btn primary small-btn" data-action="phase" data-id="${esc(step.id)}" data-to="${pi + 1}">Naar fase ${pi + 2}</button></div>`;
  } else if (lastHit && st !== 'done') {
    suggestion = `<div class="suggest">🎯 Laatste fase gehaald. Klaar om deze stap als gehaald te markeren?</div>`;
  }

  const phaseList = phases.length ? `<ol class="phases">${phases.map((p, i) => `
      <li class="${i < pi ? 'past' : i === pi ? 'current' : ''}">
        <span>${esc(phaseText(step, p))}${p.label ? ` <span class="muted">· ${esc(p.label)}</span>` : ''}</span>
        ${i === pi ? '<span class="chip">huidig</span>' : `<button class="icon small" data-action="phase" data-id="${esc(step.id)}" data-to="${i}" aria-label="Kies fase ${i + 1}">kies</button>`}
      </li>`).join('')}</ol>`
    : `<p class="muted">Nog geen progressie ingesteld. ${step.basis == null ? 'Er is geen onderbouwde sets/reps-opbouw gevonden voor deze oefening; ' : ''}<a href="${editHref}">vul zelf fases in</a>.</p>`;

  main.innerHTML = `
    <div class="card">
      <div class="row between"><span class="badge ${st}">${{ done: '✓ Gehaald', open: 'Open', locked: 'Nog niet open' }[st]}</span>
        <span class="muted">${esc(skill.name)}</span></div>
      <h2 class="mt">${esc(step.name)}</h2>
      <div class="target">Huidig doel: <b>${esc(targetText(step))}</b>${phases.length ? ` <span class="muted">(fase ${pi + 1} van ${phases.length})</span>` : ''}</div>
      ${reqNames.length ? `<div class="small">Bouwt voort op: ${reqNames.map((r) => `<a href="#/step/${esc(r.id)}">${esc(r.name)}</a>`).join(', ')}</div>` : ''}
      ${nextSteps.length ? `<div class="small">Opent: ${nextSteps.map((r) => `<a href="#/step/${esc(r.id)}">${esc(r.name)}</a>`).join(', ')}</div>` : ''}
      ${suggestion}
      <div class="row gap mt">
        <a class="btn primary" href="#/log/${esc(step.id)}">+ Training loggen</a>
        <button class="btn ${st === 'done' ? 'ghost' : ''}" data-action="toggle-done" data-id="${esc(step.id)}">
          ${st === 'done' ? 'Markering ongedaan maken' : 'Markeer stap als gehaald'}</button>
      </div>
      ${st === 'done' ? `<div class="small mt">Gehaald op ${fmtDate(S().done[step.id])}</div>` : ''}
    </div>

    <div class="card"><div class="row between"><h3>Uitvoering</h3><a class="small" href="${editHref}">Aanpassen</a></div>
      ${(step.media || []).length ? step.media.map(mediaHtml).join('') : `<p class="muted small">Geen voorbeeld gevonden. <a href="${editHref}">Voeg zelf een foto- of videolink toe</a>.</p>`}
      <h3 class="mt">Omschrijving &amp; cues</h3>
      ${step.description ? `<div class="desc">${esc(step.description)}</div>` : `<p class="muted small">Nog geen omschrijving. <a href="${editHref}">Voeg cues toe</a>.</p>`}
    </div>

    <div class="card"><div class="row between"><h3>Progressie binnen deze oefening</h3><a class="small" href="${editHref}">Aanpassen</a></div>
      ${phaseList}
      <details class="mt"><summary class="small">Onderbouwing${step.basis ? ` · ${esc(BASIS_LABEL[step.basis] || '')}` : ''}</summary>
        ${step.rationale ? `<p class="small">${esc(step.rationale)}</p>` : '<p class="small muted">Geen onderbouwing ingevuld.</p>'}
        ${(step.sources || []).length ? `<ul class="sources">${step.sources.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || x.url)}</a></li>`).join('')}</ul>` : ''}
      </details>
    </div>

    ${logs.length ? `
      <div class="card"><h3>Beste set per training <span class="muted">(${unitLong(step)})</span></h3>
        <div class="chart" data-chart="best"></div></div>
      <div class="card"><h3>Totaal volume per training <span class="muted">(${unitLong(step)})</span></h3>
        <div class="chart" data-chart="volume"></div></div>
      ${hasWeight ? `<div class="card"><h3>Zwaarste gewicht per training <span class="muted">(kg)</span></h3>
        <div class="chart" data-chart="weight"></div></div>` : ''}` : ''}
    <div class="card"><h3>Geschiedenis</h3>
      ${logs.length ? `<ul class="history">${logs.slice().reverse().map((l) => `
        <li><div class="row between"><b>${fmtDate(l.date)}</b>
          <span>${hitTarget(step, l) ? '<span class="chip ok">🎯 doel gehaald</span>' : ''}
          <button class="icon" data-action="del-log" data-id="${esc(l.id)}" aria-label="Verwijder">🗑</button></span></div>
          <div>${setSummary(step, l)}</div>
          ${l.phaseGoal ? `<div class="small muted">Doel toen: ${esc(phaseText(step, l.phaseGoal))}</div>` : ''}
          ${l.note ? `<div class="muted small">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul>`
        : '<p class="muted">Nog niets gelogd voor deze oefening.</p>'}
    </div>`;
  if (logs.length) {
    const u = unit(step);
    const tip = (d) => `<b>${fmtDate(d.date)}</b><br>${setSummary(step, d.log)}`;
    attachChart(main.querySelector('[data-chart="best"]'), chartData, 'best', u, tip, cur ? cur.target : null);
    attachChart(main.querySelector('[data-chart="volume"]'), chartData, 'volume', u, tip);
    if (hasWeight) attachChart(main.querySelector('[data-chart="weight"]'), chartData.filter((d) => d.weight > 0), 'weight', ' kg', tip);
  }
}

function viewLog(stepId) {
  setChrome('Training loggen', Boolean(stepId), 'log');
  const f = stepId ? findStep(stepId) : null;
  if (!f) {
    // Kies een oefening: open stappen eerst.
    const groups = S().skills.map((sk) => {
      const open = sk.steps.filter((s) => status(sk, s) === 'open');
      const rest = sk.steps.filter((s) => status(sk, s) !== 'open');
      const li = (s) => `<a class="pick ${status(sk, s)}" href="#/log/${esc(s.id)}"><span>${esc(s.name)}</span><span class="muted small">${esc(phaseShort(s))}</span></a>`;
      return `<div class="card"><h3>${esc(sk.emoji || '')} ${esc(sk.name)}</h3>
        ${open.map(li).join('')}
        ${rest.length ? `<details><summary class="muted small">Overige stappen (${rest.length})</summary>${rest.map(li).join('')}</details>` : ''}</div>`;
    }).join('');
    main.innerHTML = `<p class="intro">Kies de oefening die je hebt gedaan.</p>${groups}`;
    return;
  }
  const { step } = f;
  const last = logsFor(step.id).slice(-1)[0];
  const cur = currentPhase(step);
  const n = cur ? cur.sets : last ? last.sets.length : 3;
  const rowHtml = (i, s = {}) => `
    <div class="set-row" data-row>
      <span class="set-n">${i + 1}</span>
      <label><span>${step.type === 'hold' ? 'Sec' : 'Reps'}</span><input type="number" inputmode="numeric" min="0" name="value" value="${esc(s.value ?? '')}" placeholder="${cur ? cur.target : ''}"></label>
      <label><span>Hulp</span><select name="assist">${ASSIST_OPTIONS.map((o) => `<option ${o === (s.assist || 'Geen') ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
      <label class="kg"><span>Kg</span><input type="number" inputmode="decimal" step="0.5" name="weight" value="${s.weight ? esc(s.weight) : ''}" placeholder="0"></label>
    </div>`;
  const prefill = last ? last.sets.map((s) => ({ assist: s.assist, weight: s.weight })) : [];
  main.innerHTML = `
    <form class="card" id="logform">
      <h2>${esc(step.name)}</h2>
      <div class="target">Doel: <b>${esc(targetText(step))}</b>${cur && step.phases.length > 1 ? ` <span class="muted">(fase ${phaseIndex(step) + 1}/${step.phases.length})</span>` : ''}</div>
      ${last ? `<div class="small muted">Vorige keer (${fmtDate(last.date)}): ${setSummary(step, last)}</div>` : ''}
      <label class="field"><span>Datum</span><input type="date" name="date" value="${today()}" required></label>
      <div id="rows">${Array.from({ length: n }, (_, i) => rowHtml(i, prefill[i])).join('')}</div>
      <div class="row gap"><button type="button" class="btn ghost" data-action="add-set">+ Set</button>
        <button type="button" class="btn ghost" data-action="rm-set">− Set</button></div>
      <p class="small muted">Kg: het gewicht dat je gebruikt (bij een machine zoals de lat pulldown) of extra gewicht bij lichaamsgewicht-oefeningen.</p>
      <label class="field"><span>Notitie (optioneel)</span><input type="text" name="note" placeholder="Bijv. vorm voelde goed"></label>
      <button class="btn primary block" type="submit">Opslaan</button>
    </form>`;
  const rows = main.querySelector('#rows');
  main.querySelector('[data-action="add-set"]').onclick = () => {
    const lastRow = rows.lastElementChild;
    const prev = lastRow ? { assist: lastRow.querySelector('[name=assist]').value, weight: lastRow.querySelector('[name=weight]').value } : {};
    rows.insertAdjacentHTML('beforeend', rowHtml(rows.children.length, prev));
  };
  main.querySelector('[data-action="rm-set"]').onclick = () => { if (rows.children.length > 1) rows.lastElementChild.remove(); };
  main.querySelector('#logform').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const sets = [...rows.querySelectorAll('[data-row]')].map((r) => ({
      value: Number(r.querySelector('[name=value]').value),
      assist: r.querySelector('[name=assist]').value,
      weight: Number(r.querySelector('[name=weight]').value) || 0,
    })).filter((s) => s.value > 0);
    if (!sets.length) { toast('Vul minstens één set in'); return; }
    const log = { id: uid(), stepId: step.id, date: fd.get('date'), sets, note: fd.get('note') || '', created: Date.now() };
    if (cur) log.phaseGoal = { sets: cur.sets, target: cur.target };
    await store.addLog(log);
    toast('Opgeslagen 💪');
    go(`#/step/${encodeURIComponent(step.id)}`);
  };
}

function viewProgress() {
  setChrome('Voortgang', false, 'progress');
  const html = S().skills.map((sk) => {
    const p = skillProgress(sk);
    const items = sk.steps.filter((s) => logsFor(s.id).length).map((s) => {
      const logs = logsFor(s.id);
      const first = best(logs[0]), lastB = best(logs[logs.length - 1]);
      const diff = lastB - first;
      return `<a class="prog-item" href="#/step/${esc(s.id)}">
        <div class="row between"><span>${esc(s.name)}</span>
          <span class="small ${diff > 0 ? 'up' : 'muted'}">${lastB}${unit(s)} ${diff ? `(${diff > 0 ? '+' : ''}${diff})` : ''}</span></div>
        <div class="spark" data-spark="${esc(s.id)}"></div></a>`;
    }).join('');
    return `<div class="card"><div class="skill-head"><span class="emoji">${esc(sk.emoji || '⭐')}</span>
      <div><h2>${esc(sk.name)}</h2><div class="muted">${p.done} van ${p.total} stappen</div></div><div class="pct">${p.pct}%</div></div>
      <div class="bar"><span style="width:${p.pct}%"></span></div>
      ${items || '<p class="muted small">Nog geen trainingen gelogd.</p>'}</div>`;
  }).join('');
  main.innerHTML = `<p class="intro">Beste set per training, per oefening. Tik voor details.</p>${html}`;
  main.querySelectorAll('[data-spark]').forEach((el) => {
    const s = findStep(el.dataset.spark).step;
    const data = logsFor(s.id).map((l) => ({ date: l.date, best: best(l) }));
    el.innerHTML = lineChart(data, 'best', { spark: true, unit: unit(s) });
  });
}

function viewSettings() {
  setChrome('Instellingen', false, 'settings');
  const acct = !firebaseEnabled
    ? `<p class="muted">Firebase is nog niet gekoppeld. Vul <code>js/firebase-config.js</code> in om met Google in te loggen en je data te synchroniseren.</p>`
    : store.user
      ? `<p>Ingelogd als <b>${esc(store.user.name || store.user.email)}</b></p><button class="btn ghost" data-action="signout">Uitloggen</button>`
      : `<p class="muted">Log in om je data veilig in de cloud te bewaren en op meerdere apparaten te gebruiken. Wat je lokaal al hebt gelogd, gaat mee.</p><button class="btn primary" data-action="signin">Inloggen met Google</button>`;
  main.innerHTML = `
    <div class="card"><h3>Account</h3>${acct}</div>
    <div class="card"><h3>Doelen en ladders</h3>
      ${S().skills.map((sk) => `<a class="pick" href="#/edit/${esc(sk.id)}"><span>${esc(sk.emoji || '')} ${esc(sk.name)}</span><span class="muted small">${sk.steps.length} stappen ›</span></a>`).join('')}
      ${(() => {
        const have = new Set(S().skills.map((x) => x.id));
        const missing = DEFAULT_SKILLS.filter((d) => !have.has(d.id));
        return missing.length ? `<div class="small muted mt">Standaarddoelen die je nog niet hebt:</div>${missing.map((d) => `
          <div class="pick"><span>${esc(d.emoji || '')} ${esc(d.name)}</span>
            <button class="btn ghost small-btn" data-action="add-default" data-id="${esc(d.id)}">+ Toevoegen</button></div>`).join('')}` : '';
      })()}
      <button class="btn ghost block mt" data-action="add-skill">+ Nieuw doel</button>
    </div>
    <div class="card"><h3>Data</h3>
      <div class="row gap wrap">
        <button class="btn ghost" data-action="export">Exporteren (JSON)</button>
        <label class="btn ghost">Importeren<input type="file" accept="application/json" id="import" hidden></label>
      </div>
      <button class="btn ghost block mt" data-action="reset-ladders">Standaardladders terugzetten</button>
      <p class="small muted">Terugzetten vervangt je ladders door de standaardversie. Je logs blijven bewaard.</p>
    </div>`;
  main.querySelector('#import').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.skills)) throw new Error('Geen geldig bestand');
      if (!confirm('Alle huidige data vervangen door dit bestand?')) return;
      await store.replaceAll(data);
      toast('Geïmporteerd');
    } catch (err) { toast('Importeren mislukt: ' + err.message); }
  };
}

function viewEditSkill(skillId) {
  const sk = findSkill(skillId);
  if (!sk) return go('#/settings');
  setChrome('Ladder aanpassen', true, 'settings');
  const lv = levels(sk);
  main.innerHTML = `
    <form class="card" id="skillform">
      <div class="row gap"><label class="field emoji-field"><span>Icoon</span><input name="emoji" value="${esc(sk.emoji || '')}" maxlength="4"></label>
      <label class="field grow"><span>Naam doel</span><input name="name" value="${esc(sk.name)}" required></label></div>
      <button class="btn block" type="submit">Naam opslaan</button>
    </form>
    <div class="card"><h3>Stappen</h3>
      ${sk.steps.map((s, i) => `
        <div class="edit-step">
          <a href="#/edit/${esc(sk.id)}/${esc(s.id)}"><b>${s.goal ? '🏁 ' : ''}${esc(s.name)}</b>
            <div class="small muted">Niveau ${lv[s.id] + 1} · ${esc(phaseShort(s))}</div></a>
          <div class="row"><button class="icon" data-action="move" data-dir="-1" data-i="${i}" aria-label="Omhoog">↑</button>
            <button class="icon" data-action="move" data-dir="1" data-i="${i}" aria-label="Omlaag">↓</button></div>
        </div>`).join('')}
      <a class="btn ghost block mt" href="#/edit/${esc(sk.id)}/new">+ Stap toevoegen</a>
      <p class="small muted">De volgorde bepaalt de positie binnen een niveau in de skill tree. Het niveau volgt uit de voorwaarden.</p>
    </div>
    <button class="btn danger block" data-action="del-skill">Doel verwijderen</button>`;
  main.querySelector('#skillform').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    sk.name = fd.get('name'); sk.emoji = fd.get('emoji');
    await store.setSkills(S().skills);
    toast('Opgeslagen');
  };
  main.querySelectorAll('[data-action="move"]').forEach((b) => b.onclick = async () => {
    const i = Number(b.dataset.i), j = i + Number(b.dataset.dir);
    if (j < 0 || j >= sk.steps.length) return;
    [sk.steps[i], sk.steps[j]] = [sk.steps[j], sk.steps[i]];
    await store.setSkills(S().skills);
    viewEditSkill(skillId);
  });
  main.querySelector('[data-action="del-skill"]').onclick = async () => {
    if (!confirm(`"${sk.name}" verwijderen? Gelogde trainingen blijven bewaard maar zijn niet meer zichtbaar.`)) return;
    await store.setSkills(S().skills.filter((x) => x.id !== sk.id));
    go('#/settings');
  };
}

function viewEditStep(skillId, stepId) {
  const sk = findSkill(skillId);
  if (!sk) return go('#/settings');
  const isNew = stepId === 'new';
  const step = isNew
    ? { id: uid(), name: '', type: 'reps', requires: [], phases: [], media: [], sources: [], description: '', rationale: '', basis: null }
    : sk.steps.find((s) => s.id === stepId);
  if (!step) return go(`#/edit/${skillId}`);
  setChrome(isNew ? 'Nieuwe stap' : 'Stap aanpassen', true, 'settings');
  // Stappen die van deze stap afhangen mogen geen voorwaarde worden (voorkomt cycli).
  const dependents = new Set();
  const walk = (id) => sk.steps.forEach((s) => { if ((s.requires || []).includes(id) && !dependents.has(s.id)) { dependents.add(s.id); walk(s.id); } });
  walk(step.id);
  const candidates = sk.steps.filter((s) => s.id !== step.id && !dependents.has(s.id));

  const phaseRow = (p = {}) => `<div class="phase-row" data-phase>
      <label><span>Sets</span><input type="number" min="1" inputmode="numeric" name="p-sets" value="${esc(p.sets ?? '')}"></label>
      <label><span class="unit-label">${step.type === 'hold' ? 'Sec' : 'Reps'}</span><input type="number" min="1" inputmode="numeric" name="p-target" value="${esc(p.target ?? '')}"></label>
      <label class="grow"><span>Label (optioneel)</span><input name="p-label" value="${esc(p.label || '')}" placeholder="bijv. lagere box"></label>
      <button type="button" class="icon" data-rm aria-label="Verwijder fase">✕</button></div>`;
  const mediaRow = (m = {}) => `<div class="link-row" data-media>
      <input name="m-url" type="url" value="${esc(m.url || '')}" placeholder="https://… (YouTube, foto of video)">
      <input name="m-title" value="${esc(m.title || '')}" placeholder="Titel (optioneel)">
      <button type="button" class="icon" data-rm aria-label="Verwijder link">✕</button></div>`;
  const sourceRow = (x = {}) => `<div class="link-row" data-source>
      <input name="s-url" type="url" value="${esc(x.url || '')}" placeholder="https://…">
      <input name="s-title" value="${esc(x.title || '')}" placeholder="Wat zegt de bron?">
      <button type="button" class="icon" data-rm aria-label="Verwijder bron">✕</button></div>`;

  main.innerHTML = `
    <form id="stepform">
      <div class="card">
        <label class="field"><span>Naam</span><input name="name" value="${esc(step.name)}" required></label>
        <label class="field"><span>Type</span><select name="type">
          <option value="reps" ${step.type === 'reps' ? 'selected' : ''}>Herhalingen</option>
          <option value="hold" ${step.type === 'hold' ? 'selected' : ''}>Houdtijd (sec)</option></select></label>
        <label class="check"><input type="checkbox" name="perSide" ${step.perSide ? 'checked' : ''}> Per kant (links/rechts)</label>
        <label class="check"><input type="checkbox" name="goal" ${step.goal ? 'checked' : ''}> Dit is het einddoel 🏁</label>
        <label class="check"><input type="checkbox" name="assisted" ${step.assisted ? 'checked' : ''}> Hulp (band/steun) hoort bij deze oefening en telt mee voor het doel</label>
      </div>

      <div class="card"><h3>Omschrijving &amp; cues</h3>
        <label class="field"><span>Hoe voer je de oefening uit? Plak hier gerust cues die je online vindt.</span>
          <textarea name="description" rows="6">${esc(step.description || '')}</textarea></label>
      </div>

      <div class="card"><h3>Voorbeeld (foto of video)</h3>
        <p class="small muted">YouTube-links worden in de app afgespeeld. Links naar een .jpg/.png/.mp4 worden direct getoond.</p>
        <div id="media-rows">${(step.media || []).map(mediaRow).join('')}</div>
        <button type="button" class="btn ghost" data-add="media">+ Link toevoegen</button>
      </div>

      <div class="card"><h3>Progressie (fases)</h3>
        <p class="small muted">Van makkelijk naar moeilijk. Je doel in de app is steeds de fase waarin je zit.</p>
        <div id="phase-rows">${(step.phases || []).map(phaseRow).join('')}</div>
        <button type="button" class="btn ghost" data-add="phase">+ Fase toevoegen</button>
      </div>

      <div class="card"><h3>Onderbouwing</h3>
        <label class="field"><span>Basis</span><select name="basis">
          <option value="" ${!step.basis ? 'selected' : ''}>Eigen keuze / onbekend</option>
          <option value="bron" ${step.basis === 'bron' ? 'selected' : ''}>Uit de bron</option>
          <option value="principe" ${step.basis === 'principe' ? 'selected' : ''}>Algemeen principe toegepast</option></select></label>
        <label class="field"><span>Toelichting</span><textarea name="rationale" rows="3">${esc(step.rationale || '')}</textarea></label>
        <div class="small muted">Bronnen</div>
        <div id="source-rows">${(step.sources || []).map(sourceRow).join('')}</div>
        <button type="button" class="btn ghost" data-add="source">+ Bron toevoegen</button>
      </div>

      <div class="card"><fieldset><legend>Bouwt voort op</legend>
        ${candidates.length ? candidates.map((c) => `<label class="check"><input type="checkbox" name="req" value="${esc(c.id)}" ${(step.requires || []).includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('') : '<p class="muted small">Geen andere stappen.</p>'}
      </fieldset></div>

      <button class="btn primary block" type="submit">Opslaan</button>
      ${isNew ? '' : '<button class="btn danger block mt" type="button" data-action="del-step">Stap verwijderen</button>'}
    </form>`;
  const form = main.querySelector('#stepform');
  const adders = { media: ['#media-rows', mediaRow], phase: ['#phase-rows', phaseRow], source: ['#source-rows', sourceRow] };
  form.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) {
      const [sel, fn] = adders[add.dataset.add];
      const wrap = form.querySelector(sel);
      let init = {};
      if (add.dataset.add === 'phase' && wrap.lastElementChild) {
        // Nieuwe fase: zelfde sets, doel iets hoger dan de vorige.
        const r = wrap.lastElementChild;
        init = { sets: r.querySelector('[name=p-sets]').value, target: (Number(r.querySelector('[name=p-target]').value) || 0) + (form.type.value === 'hold' ? 5 : 1) };
      }
      wrap.insertAdjacentHTML('beforeend', fn(init));
    }
    const rm = e.target.closest('[data-rm]');
    if (rm) rm.parentElement.remove();
  });
  form.type.addEventListener('change', () => form.querySelectorAll('.unit-label').forEach((x) => { x.textContent = form.type.value === 'hold' ? 'Sec' : 'Reps'; }));
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const val = (el, n) => el.querySelector(`[name=${n}]`).value.trim();
    const phases = [...form.querySelectorAll('[data-phase]')].map((r) => {
      const p = { sets: Number(val(r, 'p-sets')), target: Number(val(r, 'p-target')) };
      const label = val(r, 'p-label');
      if (label) p.label = label;
      return p;
    }).filter((p) => p.sets > 0 && p.target > 0);
    const media = [...form.querySelectorAll('[data-media]')].map((r) => ({ url: val(r, 'm-url'), title: val(r, 'm-title') })).filter((m) => m.url);
    const sources = [...form.querySelectorAll('[data-source]')].map((r) => ({ url: val(r, 's-url'), title: val(r, 's-title') })).filter((x) => x.url);
    Object.assign(step, {
      name: fd.get('name'), type: fd.get('type'), perSide: fd.get('perSide') === 'on', goal: fd.get('goal') === 'on', assisted: fd.get('assisted') === 'on',
      description: fd.get('description'), rationale: fd.get('rationale'), basis: fd.get('basis') || null,
      phases, media, sources, requires: fd.getAll('req'),
    });
    if (isNew) sk.steps.push(step);
    // Houd de huidige fase binnen het bereik.
    if (S().phase[step.id] >= phases.length) S().phase[step.id] = Math.max(0, phases.length - 1);
    await store.setSkills(S().skills);
    toast('Opgeslagen');
    history.back();
  };
  const del = form.querySelector('[data-action="del-step"]');
  if (del) del.onclick = async () => {
    if (!confirm(`"${step.name}" verwijderen?`)) return;
    sk.steps = sk.steps.filter((s) => s.id !== step.id);
    sk.steps.forEach((s) => { s.requires = (s.requires || []).filter((r) => r !== step.id); });
    await store.setSkills(S().skills);
    go(`#/edit/${encodeURIComponent(sk.id)}`);
  };
}

// ---------- globale acties ----------
main.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const act = el.dataset.action;
  if (act === 'toggle-done') { await store.toggleDone(el.dataset.id); render(); }
  else if (act === 'phase') { await store.setPhase(el.dataset.id, Number(el.dataset.to)); render(); }
  else if (act === 'del-log') { if (confirm('Deze training verwijderen?')) { await store.deleteLog(el.dataset.id); render(); } }
  else if (act === 'signin') store.signIn();
  else if (act === 'signout') store.signOut();
  else if (act === 'add-skill') {
    const name = prompt('Naam van het nieuwe doel (bijv. Front lever)');
    if (!name) return;
    const sk = { id: uid(), name, emoji: '⭐', steps: [] };
    await store.setSkills([...S().skills, sk]);
    go(`#/edit/${encodeURIComponent(sk.id)}`);
  } else if (act === 'add-default') {
    const d = DEFAULT_SKILLS.find((x) => x.id === el.dataset.id);
    if (!d || S().skills.some((x) => x.id === d.id)) return;
    await store.setSkills([...S().skills, JSON.parse(JSON.stringify(d))]);
    toast(`${d.name} toegevoegd`);
    render();
  } else if (act === 'export') {
    const blob = new Blob([JSON.stringify(S(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `calisthenics-tracker-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } else if (act === 'reset-ladders') {
    if (!confirm('Ladders vervangen door de standaardversie? Logs blijven bewaard.')) return;
    await store.setSkills(JSON.parse(JSON.stringify(DEFAULT_SKILLS)));
    toast('Standaardladders teruggezet');
  }
});

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// Alleen opnieuw tekenen bij externe wijzigingen (login/sync), niet midden in een formulier.
store.onChange(() => {
  const v = route()[0];
  if (!['log', 'edit'].includes(v)) render();
});

render();
store.initFirebase();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

// Voor testen in de console.
window.__ct = { store, emptyState };
