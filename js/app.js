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
const targetText = (step) => `${step.sets}× ${step.target}${step.type === 'hold' ? ' sec' : ' reps'}${step.perSide ? ' per kant' : ''}`;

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
const hitTarget = (step, log) =>
  log.sets.filter((s) => (Number(s.value) || 0) >= step.target && unassisted(s)).length >= step.sets;
function setSummary(step, log) {
  return log.sets.map((s) => {
    let t = `${s.value}${unit(step)}`;
    if (!unassisted(s)) t += ` <span class="muted">(${esc(s.assist)})</span>`;
    if (Number(s.weight)) t += ` <span class="muted">(${s.weight > 0 ? '+' : ''}${s.weight} kg)</span>`;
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
      <span class="node-meta">${st === 'done' ? '✓ gehaald' : esc(targetText(s))}${n ? ` · ${n}×` : ''}</span></a>`;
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
  const chartData = logs.map((l) => ({ date: l.date, best: best(l), volume: volume(l), log: l }));
  main.innerHTML = `
    <div class="card">
      <div class="row between"><span class="badge ${st}">${{ done: '✓ Gehaald', open: 'Open', locked: 'Nog niet open' }[st]}</span>
        <span class="muted">${esc(skill.name)}</span></div>
      <h2 class="mt">${esc(step.name)}</h2>
      <div class="target">Richtwaarde: <b>${esc(targetText(step))}</b></div>
      ${step.notes ? `<p class="muted">${esc(step.notes)}</p>` : ''}
      ${reqNames.length ? `<div class="small">Bouwt voort op: ${reqNames.map((r) => `<a href="#/step/${esc(r.id)}">${esc(r.name)}</a>`).join(', ')}</div>` : ''}
      ${nextSteps.length ? `<div class="small">Opent: ${nextSteps.map((r) => `<a href="#/step/${esc(r.id)}">${esc(r.name)}</a>`).join(', ')}</div>` : ''}
      <div class="row gap mt">
        <a class="btn primary" href="#/log/${esc(step.id)}">+ Training loggen</a>
        <button class="btn ${st === 'done' ? 'ghost' : ''}" data-action="toggle-done" data-id="${esc(step.id)}">
          ${st === 'done' ? 'Markering ongedaan maken' : 'Markeer als gehaald'}</button>
      </div>
      ${st === 'done' ? `<div class="small mt">Gehaald op ${fmtDate(S().done[step.id])}</div>` : ''}
    </div>
    ${logs.length ? `
      <div class="card"><h3>Beste set per training <span class="muted">(${unitLong(step)})</span></h3>
        <div class="chart" data-chart="best"></div></div>
      <div class="card"><h3>Totaal volume per training <span class="muted">(${unitLong(step)})</span></h3>
        <div class="chart" data-chart="volume"></div></div>` : ''}
    <div class="card"><h3>Geschiedenis</h3>
      ${logs.length ? `<ul class="history">${logs.slice().reverse().map((l) => `
        <li><div class="row between"><b>${fmtDate(l.date)}</b>
          <span>${hitTarget(step, l) ? '<span class="chip ok">🎯 richtwaarde</span>' : ''}
          <button class="icon" data-action="del-log" data-id="${esc(l.id)}" aria-label="Verwijder">🗑</button></span></div>
          <div>${setSummary(step, l)}</div>${l.note ? `<div class="muted small">${esc(l.note)}</div>` : ''}</li>`).join('')}</ul>`
        : '<p class="muted">Nog niets gelogd voor deze oefening.</p>'}
    </div>`;
  if (logs.length) {
    const u = unit(step);
    const tip = (d) => `<b>${fmtDate(d.date)}</b><br>${setSummary(step, d.log)}`;
    attachChart(main.querySelector('[data-chart="best"]'), chartData, 'best', u, tip, step.target);
    attachChart(main.querySelector('[data-chart="volume"]'), chartData, 'volume', u, tip);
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
      const li = (s) => `<a class="pick ${status(sk, s)}" href="#/log/${esc(s.id)}"><span>${esc(s.name)}</span><span class="muted small">${esc(targetText(s))}</span></a>`;
      return `<div class="card"><h3>${esc(sk.emoji || '')} ${esc(sk.name)}</h3>
        ${open.map(li).join('')}
        ${rest.length ? `<details><summary class="muted small">Overige stappen (${rest.length})</summary>${rest.map(li).join('')}</details>` : ''}</div>`;
    }).join('');
    main.innerHTML = `<p class="intro">Kies de oefening die je hebt gedaan.</p>${groups}`;
    return;
  }
  const { step } = f;
  const last = logsFor(step.id).slice(-1)[0];
  const n = last ? last.sets.length : step.sets;
  const rowHtml = (i, s = {}) => `
    <div class="set-row" data-row>
      <span class="set-n">${i + 1}</span>
      <label><span>${step.type === 'hold' ? 'Sec' : 'Reps'}</span><input type="number" inputmode="numeric" min="0" name="value" value="${esc(s.value ?? '')}" placeholder="${step.target}"></label>
      <label><span>Hulp</span><select name="assist">${ASSIST_OPTIONS.map((o) => `<option ${o === (s.assist || 'Geen') ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
      <label class="kg"><span>Kg</span><input type="number" inputmode="decimal" step="0.5" name="weight" value="${s.weight ? esc(s.weight) : ''}" placeholder="0"></label>
    </div>`;
  const prefill = last ? last.sets.map((s) => ({ assist: s.assist, weight: s.weight })) : [];
  main.innerHTML = `
    <form class="card" id="logform">
      <h2>${esc(step.name)}</h2>
      <div class="target">Richtwaarde: <b>${esc(targetText(step))}</b></div>
      ${last ? `<div class="small muted">Vorige keer (${fmtDate(last.date)}): ${setSummary(step, last)}</div>` : ''}
      <label class="field"><span>Datum</span><input type="date" name="date" value="${today()}" required></label>
      <div id="rows">${Array.from({ length: n }, (_, i) => rowHtml(i, prefill[i])).join('')}</div>
      <div class="row gap"><button type="button" class="btn ghost" data-action="add-set">+ Set</button>
        <button type="button" class="btn ghost" data-action="rm-set">− Set</button></div>
      <p class="small muted">Kg: extra gewicht positief, eventueel ondersteuning als negatief getal.</p>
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
    await store.addLog({ id: uid(), stepId: step.id, date: fd.get('date'), sets, note: fd.get('note') || '', created: Date.now() });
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
            <div class="small muted">Niveau ${lv[s.id] + 1} · ${esc(targetText(s))}</div></a>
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
  const step = isNew ? { id: uid(), name: '', type: 'reps', sets: 3, target: 8, requires: [] } : sk.steps.find((s) => s.id === stepId);
  if (!step) return go(`#/edit/${skillId}`);
  setChrome(isNew ? 'Nieuwe stap' : 'Stap aanpassen', true, 'settings');
  // Stappen die van deze stap afhangen mogen geen voorwaarde worden (voorkomt cycli).
  const dependents = new Set();
  const walk = (id) => sk.steps.forEach((s) => { if ((s.requires || []).includes(id) && !dependents.has(s.id)) { dependents.add(s.id); walk(s.id); } });
  walk(step.id);
  const candidates = sk.steps.filter((s) => s.id !== step.id && !dependents.has(s.id));
  main.innerHTML = `
    <form class="card" id="stepform">
      <label class="field"><span>Naam</span><input name="name" value="${esc(step.name)}" required></label>
      <div class="row gap">
        <label class="field grow"><span>Type</span><select name="type">
          <option value="reps" ${step.type === 'reps' ? 'selected' : ''}>Herhalingen</option>
          <option value="hold" ${step.type === 'hold' ? 'selected' : ''}>Houdtijd (sec)</option></select></label>
        <label class="field narrow"><span>Sets</span><input type="number" min="1" name="sets" value="${esc(step.sets)}" required></label>
        <label class="field narrow"><span>Richtwaarde</span><input type="number" min="1" name="target" value="${esc(step.target)}" required></label>
      </div>
      <label class="check"><input type="checkbox" name="perSide" ${step.perSide ? 'checked' : ''}> Per kant (links/rechts)</label>
      <label class="check"><input type="checkbox" name="goal" ${step.goal ? 'checked' : ''}> Dit is het einddoel 🏁</label>
      <label class="field"><span>Notities</span><textarea name="notes" rows="2">${esc(step.notes || '')}</textarea></label>
      <fieldset><legend>Bouwt voort op</legend>
        ${candidates.length ? candidates.map((c) => `<label class="check"><input type="checkbox" name="req" value="${esc(c.id)}" ${(step.requires || []).includes(c.id) ? 'checked' : ''}> ${esc(c.name)}</label>`).join('') : '<p class="muted small">Geen andere stappen.</p>'}
      </fieldset>
      <button class="btn primary block" type="submit">Opslaan</button>
      ${isNew ? '' : '<button class="btn danger block mt" type="button" data-action="del-step">Stap verwijderen</button>'}
    </form>`;
  const form = main.querySelector('#stepform');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    Object.assign(step, {
      name: fd.get('name'), type: fd.get('type'), sets: Number(fd.get('sets')), target: Number(fd.get('target')),
      perSide: fd.get('perSide') === 'on', goal: fd.get('goal') === 'on', notes: fd.get('notes'), requires: fd.getAll('req'),
    });
    if (isNew) sk.steps.push(step);
    await store.setSkills(S().skills);
    toast('Opgeslagen');
    go(`#/edit/${encodeURIComponent(sk.id)}`);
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
  else if (act === 'del-log') { if (confirm('Deze training verwijderen?')) { await store.deleteLog(el.dataset.id); render(); } }
  else if (act === 'signin') store.signIn();
  else if (act === 'signout') store.signOut();
  else if (act === 'add-skill') {
    const name = prompt('Naam van het nieuwe doel (bijv. Front lever)');
    if (!name) return;
    const sk = { id: uid(), name, emoji: '⭐', steps: [] };
    await store.setSkills([...S().skills, sk]);
    go(`#/edit/${encodeURIComponent(sk.id)}`);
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
