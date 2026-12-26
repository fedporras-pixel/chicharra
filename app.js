{
const $ = s => document.querySelector(s), app = $('#app'), over = $('#over'), tabs = $('#tabs');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('pasadas.' + k)) ?? d } catch { return d } };
const keep = (k, v) => { try { localStorage.setItem('pasadas.' + k, JSON.stringify(v)); return true } catch { return false } };

let custom = load('works', []), sessions = load('sessions', []), gone = load('gone', []);
let cfg = { voice: true, loud: true, prep: 10, factor: 1, ...load('cfg', {}) };
let tab = 'train', act = null, cal = null, selW = null, selB = null, selP = null, draft = null, detail = null, cloud = null;
const works = () => [...PRESETS.map(p => custom.find(c => c.id === p.id) || p), ...custom.filter(c => !PRESETS.some(p => p.id === c.id))].filter(w => !w.hidden);

/* ---------- formato ---------- */
const dec = (n, d = 1) => n.toFixed(d).replace('.', ',');
const clock = ms => { const t = Math.round(ms / 100), m = Math.floor(t / 600), s = (t % 600) / 10; return m ? m + ':' + (s < 10 ? '0' : '') + dec(s) : dec(s) };
const mmss = s => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
const parse = v => { v = v.trim().replace(',', '.'); if (!v) return 0; const p = v.split(':').map(Number); if (p.some(n => !(n >= 0)) || p.length > 2) return NaN; return Math.round((p.length === 2 ? p[0] * 60 + p[1] : p[0]) * 1000) };
const day = t => new Date(t).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
const inputDate = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') };
const word = (p, m) => Math.abs(p) < 1 ? 'parejo' : p > 0 ? 'mejor' : m ? 'más bajo' : 'más lento';
const label = b => b.yoyo ? 'Yo-yo' : b.work ? b.work + ' s' : b.dist + ' m';
const show = (s, v) => byM(s) ? Math.round(v) + ' m' : clock(v);
const pct = p => (Math.abs(p) < 1 ? '' : p > 0 ? '+' : '−') + dec(Math.abs(p)) + '%';

/* ---------- sonido ---------- */
let ac;
function unlock() { try { if (navigator.audioSession) navigator.audioSession.type = cfg.loud ? 'playback' : 'auto' } catch {} try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume() } catch {} }
function tone(f, len = .15, at = 0, type = 'square', vol = .35) {
  if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
  o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.setValueAtTime(vol, t + len - .02); g.gain.linearRampToValueAtTime(0, t + len);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len);
}
const buzz = p => { try { navigator.vibrate?.(p) } catch {} };
const horn = () => { tone(300, .8, 0, 'sawtooth', .5); tone(377, .8, 0, 'sawtooth', .4); buzz([400, 100, 400]) };
const goSound = () => { tone(1320, .6, 0, 'square', .45); buzz(500) };
function say(t) { if (!cfg.voice) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'es-AR'; u.rate = 1.15; speechSynthesis.speak(u) } catch {} }

/* ---------- GPS y pantalla ---------- */
const meter = new GpsMeter(cfg.factor); let watch = null, gpsErr = '';
function gpsOn() {
  if (watch != null) return; gpsErr = '';
  if (!navigator.geolocation) { gpsErr = 'no'; return }
  try {
    watch = navigator.geolocation.watchPosition(p => {
      gpsErr = ''; const now = Date.now(), t = Math.abs(now - p.timestamp) > 10000 ? now : p.timestamp;
      meter.push({ t, lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed });
    }, e => { gpsErr = e.code === 1 ? 'no' : 'señal'; if (e.code === 1) gpsOff() }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  } catch { gpsErr = 'no' }
}
function gpsOff() { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; meter.fix = null }
const gpsText = () => gpsErr === 'no' ? 'Sin permiso de GPS: frenás vos' : meter.ready(Date.now()) ? 'GPS listo, ±' + Math.round(meter.fix.acc) + ' m' : 'Buscando GPS…';
let lock;
async function awake() { try { if (document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen') } catch {} }
const sleep = () => { try { lock?.release() } catch {} lock = null };
document.addEventListener('visibilitychange', () => { if ((act || cal) && document.visibilityState === 'visible') { awake(); unlock() } });

/* ---------- entrenamiento en curso ---------- */
const step = () => act.steps[act.i];
function begin(w) {
  unlock(); awake(); meter.factor = cfg.factor;
  act = { w, steps: plan(w, cfg.prep), i: 0, t0: Date.now(), at: Date.now(), reps: [], laps: [], said: {} };
  say('Preparate'); // iPhone solo habilita la voz si arranca desde un toque
  if (w.gps) gpsOn();
  keep('act', act); drawRun();
}
function enter(i, t) {
  act.i = i; act.t0 = t; act.said = {}; act.laps = []; act.noauto = false; act.paused = null;
  const s = step();
  if (s.t === 'run') { goSound(); if (act.w.gps) meter.start(t) }
  keep('act', act); drawRun();
}
function stopRep(by) {
  const s = step(), now = Date.now(); if (s.t !== 'run' || now - act.t0 < 1000) return;
  const r = s.work ? { b: s.b, r: s.r, m: null, by: 'mano' } : { b: s.b, r: s.r, dist: s.dist, target: s.target, ms: now - act.t0, by };
  if (s.laps > 1) r.laps = [...act.laps, now].map((t, i, a) => t - (i ? a[i - 1] : act.t0));
  act.reps.push(r); act.back = act.t0; horn();
  if (act.i + 1 >= act.steps.length) return finish();
  const nx = act.steps[act.i + 1]; if (nx.cycle) nx.dur = restLeft(nx.cycle, now - act.t0);
  enter(act.i + 1, now);
  setTimeout(() => { if (act && step().t === 'rest') say((step().macro ? 'Macro pausa. ' : '') + (s.work ? 'Anotá los metros' : spoken(r.ms))) }, 900);
}
const spoken = ms => { const s = Math.round(ms / 1000), m = Math.floor(s / 60); return (m ? m + (m > 1 ? ' minutos ' : ' minuto ') : '') + (s % 60 ? s % 60 + ' segundos' : '') };
// Yo-yo: cuentan los metros hasta la última ida y vuelta antes de la que lo termina.
function miss() {
  const s = step(), i = s.t === 'run' ? s.i : act.steps[act.i - 1]?.i; if (i == null || act.miss === i) return;
  if (act.miss != null) return yoyoEnd(i);
  act.miss = i; tone(200, .4, 0, 'sawtooth'); say('Primer aviso'); keep('act', act); drawRun();
}
function yoyoEnd(done) { act.reps = done > 0 ? [{ b: 0, r: 0, m: done * 40, by: 'mano' }] : []; horn(); finish() }
function quit() {
  const s = step(); if (!act.w.blocks[0].yoyo) return finish();
  yoyoEnd(s.t === 'run' ? s.i : act.i ? act.steps[act.i - 1].i + 1 : 0);
}
function finish() {
  const a = act; act = null; gpsOff(); sleep(); keep('act', null);
  if (!a.reps.length) { over.hidden = true; return draw() }
  const s = { id: uid(), wid: a.w.id, name: a.w.name, blocks: a.w.blocks, at: a.at, reps: a.reps };
  put(s); say('Entrenamiento guardado'); openDetail(s, true);
}
function once(k, f) { if (!act.said[k]) { act.said[k] = 1; f() } }
function tick() {
  if (cal) return calTick();
  if (!act || act.paused) return;
  const s = step(), now = Date.now(), el = now - act.t0;
  if (s.t === 'rest') {
    const left = s.dur * 1000 + (act.extra || 0) - el;
    if (left <= 0) { act.extra = 0; return enter(act.i + 1, left > -1000 ? now + left : now) }
    const sec = Math.ceil(left / 1000), n = act.steps[act.i + 1];
    if (s.yy) { if (n.k === 1) once('lv', () => say('Nivel ' + n.lv + ', más rápido')) }
    else if (sec <= 3) once('c' + sec, () => tone(880, .14));
    if (sec === 10 && s.dur > 15) once('ten', () => say('Diez segundos'));
  } else if (s.yy) {
    if (el >= s.dur * 500) once('turn', () => { tone(990, .3); buzz(150) });
    if (el >= s.dur * 1000) {
      if (act.i + 1 >= act.steps.length) return yoyoEnd(yoyoList.length);
      const end = act.t0 + s.dur * 1000, late = now - end > 1000; enter(act.i + 1, late ? now : end); tone(990, .16); tone(990, .16, .24); return;
    }
  } else if (s.work) {
    const left = s.work * 1000 - el; if (left <= 0) return stopRep('tiempo');
    const sec = Math.ceil(left / 1000); if (sec <= 3) once('c' + sec, () => tone(880, .14));
    if (sec === 10) once('ten', () => say('Diez segundos'));
  } else {
    if (el >= s.target * 1000) once('goal', () => { tone(660, .1); tone(660, .1, .16) });
    if (act.w.gps && !act.noauto) {
      if (meter.ready(now)) {
        act.seen = true; const left = s.dist - meter.at(now);
        if (left <= 0) return stopRep('gps');
        for (const m of [10, 20, 30]) if (left <= m) { once('m' + m, () => { tone(1000 + (30 - m) * 15, .12); say(String(m)) }); break }
        if (left <= 5) once('m5', () => { tone(1400, .1); tone(1400, .1, .14) });
      } else if (el > 5000) once('lost', () => say('Sin GPS, frená vos'));
    }
  }
  paint();
}
setInterval(tick, 100);

const TRACK = 'M110 14H250A86 86 0 0 1 250 186H110A86 86 0 0 1 110 14Z';
function drawRun() {
  const s = step(), run = s.t === 'run', next = run ? s : act.steps[act.i + 1], last = act.reps.at(-1), noRep = act.i < 2, yy = !!act.w.blocks[0].yoyo;
  const total = act.w.blocks.flatMap((b, bi) => Array.from({ length: b.reps }, (_, r) => bi && !r));
  over.hidden = false;
  over.innerHTML = `<div id="run" class="${run ? '' : 'rest'}">
  <div class="hd"><small>${esc(act.w.name)}${act.w.gps ? ' · <span id="gps"></span>' : ''}</small><button data-a="quit" data-sure="¿Terminar?">Terminar</button></div>
  <div class="dots" aria-hidden="true">${yy ? Array.from({ length: next.of }, (_, i) => `<i class="${i < next.k - 1 ? 'ok' : i === next.k - 1 && run ? 'now' : ''}"></i>`).join('') : total.map((g, i) => `<i class="${g ? 'gapb ' : ''}${i < act.reps.length ? 'ok' : i === act.reps.length && run ? 'now' : ''}"></i>`).join('')}</div>
  <div class="what">${run && yy ? `Nivel ${s.lv}, ${s.k} de ${s.of}` : s.yy ? 'Trote de 10 m' : run ? label(s) + (s.reps > 1 ? ', pasada ' + (s.r + 1) + ' de ' + s.reps : '') : s.prep ? 'Preparate' : s.macro ? 'Macro pausa' : 'Pausa'}</div>
  <div class="track"><svg viewBox="0 0 360 200" aria-hidden="true"><path d="${TRACK}" fill="none" stroke="#ffffff38" stroke-width="16"/><path id="bar" d="${TRACK}" pathLength="100" fill="none" stroke="#fff" stroke-width="16" stroke-dasharray="0 200"/></svg><div><b id="time"></b><span id="sub"></span></div></div>
  ${yy ? `<div class="what" style="font-size:26px">${run ? (s.i * 40) + ' m hechos, ' + dec(s.v) + ' km/h' : 'Sigue: nivel ' + next.lv + ', a ' + dec(next.v) + ' km/h'}${act.miss != null ? '<br>Tenés un aviso' : ''}</div>${s.prep ? '<div class="ctl"><button class="wide" data-a="skip">Largar ya</button></div>' : `<button class="big" data-a="miss">${act.miss == null ? 'No llegué' : 'No llegué, terminar'}</button>${act.miss != null ? '<div class="ctl"><button class="wide" data-a="unmiss">Quitar el aviso</button></div>' : ''}`}` : run && s.work ? '<div class="what" style="min-height:120px">Corré hasta la chicharra</div>' : run ? (s.laps > 1 && act.laps.length < s.laps - 1 ? `<button class="big" data-a="lap">Vuelta ${act.laps.length + 1} de ${s.laps}</button><div class="ctl"><button class="wide" data-a="stop" data-sure="¿Frenar ya?">Frenar antes</button></div>` : '<button class="big" data-a="stop">Frenar</button>')
    : `<div class="what" style="font-size:26px">${last && !s.prep && byM(act.w) ? `<div class="step"><button data-a="m" data-v="-5">−5</button><span>${last.m ? last.m + ' m' : '¿Metros?'}</span><button data-a="m" data-v="5">+5</button></div>` : last && !s.prep ? 'Hiciste ' + clock(last.ms) + (last.ms <= last.target * 1000 ? ', entraste' : ', +' + dec((last.ms - last.target * 1000) / 1000) + ' s') + '<br>' : ''}Sigue: ${label(next)}${next.reps > 1 ? ', ' + (next.r + 1) + ' de ' + next.reps : ''}${next.work ? '' : ' en ' + mmss(next.target)}</div>
    <div class="ctl"><button data-a="pause">${act.paused ? 'Seguir' : 'Pausar'}</button><button data-a="more">+15 s</button><button data-a="skip">Largar ya</button>${noRep || byM(act.w) ? '' : '<button class="wide" data-a="undo">Frené sin querer, sigo corriendo</button>'}</div>`}
  </div>`; paint();
}
function paint() {
  if (!act || !$('#time')) return;
  const s = step(), now = act.paused || Date.now(), el = Math.max(0, now - act.t0), g = $('#gps'); let p, sub;
  if (g) g.textContent = gpsText();
  if (s.t === 'rest') {
    const all = s.dur * 1000 + (act.extra || 0), left = Math.max(0, all - el);
    $('#time').textContent = mmss(Math.ceil(left / 1000)); p = all ? left / all : 0; sub = act.paused ? 'en pausa' : s.prep ? 'para largar' : 'para la próxima';
  } else if (s.yy) {
    const half = s.dur * 500, back = el >= half; $('#time').textContent = dec(Math.max(0, (back ? 2 * half : half) - el) / 1000); p = el / half / 2; sub = back ? 'volvé a la salida' : 'hasta la línea de 20 m';
  } else if (s.work) {
    const left = Math.max(0, s.work * 1000 - el); $('#time').textContent = Math.ceil(left / 1000); p = left / s.work / 1000; sub = 'segundos';
  } else {
    $('#time').textContent = clock(el);
    if (act.w.gps && !act.noauto && meter.ready(now)) { const d = meter.at(now); p = d / s.dist; sub = 'faltan ' + Math.max(0, Math.ceil(s.dist - d)) + ' m' }
    else { p = el / s.target / 1000; sub = 'objetivo ' + mmss(s.target) }
  }
  $('#sub').textContent = sub; $('#bar').setAttribute('stroke-dasharray', Math.min(100, p * 100) + ' 200');
}

/* ---------- pantallas ---------- */
const bars = w => { const len = b => b.reps * (b.dist || b.work * 5), max = Math.max(...w.blocks.map(len)); return w.blocks.map(b => b.yoyo ? `<div class="lane"><span>20 + 20</span><div aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<i style="flex:${16 - i} 1 0"></i>`).join('')}</div></div>` : `<div class="lane"><span>${b.reps}×${b.work ? label(b) : b.dist}</span><div aria-hidden="true">${Array.from({ length: b.laps || b.reps }, () => `<i style="flex:0 1 ${len(b) / max * 100 / (b.laps || b.reps)}%"></i>`).join('')}</div></div>`).join('') };
function draw() {
  tabs.innerHTML = [['train', 'Entrenar'], ['prog', 'Progreso'], ['cfg', 'Ajustes']].map(([k, n]) => `<button data-a="tab" data-v="${k}" ${tab === k ? 'aria-current="page"' : ''}>${n}</button>`).join('');
  app.innerHTML = { train: vTrain, prog: vProg, cfg: vCfg }[tab](); if (tab === 'prog') chart();
}
function vTrain() {
  return `<div class="in top"><h1>¿Qué corremos hoy?</h1><button data-a="new">Crear</button></div>` + works().map(w => {
    const best = sessions.filter(s => s.wid === w.id && complete(s) && sig(s.blocks) === sig(w.blocks)).sort((a, b) => byM(w) ? metric(b) - metric(a) : metric(a) - metric(b))[0];
    return `<section class="work"><div class="in"><h2>${esc(w.name)}</h2>${bars(w)}${w.note ? `<p>${esc(w.note)}</p>` : ''}${best ? `<p>${byM(w) ? 'Tu mejor total' : 'Tu mejor tiempo corriendo'}: ${show(w, metric(best))}${w.blocks[0].yoyo ? ', nivel ' + yoyoAt(metric(best)) : ''}, ${day(best.at)}</p>` : ''}
    <div class="row"><button class="white" data-a="start" data-v="${esc(w.id)}">Empezar</button><span class="row"><button class="ghost" data-a="manual" data-v="${esc(w.id)}">${byM(w) ? 'Cargar metros' : 'Cargar tiempos'}</button>${w.blocks[0].yoyo ? '' : `<button class="ghost" data-a="edit" data-v="${esc(w.id)}">Editar</button>`}</span></div></div></section>` }).join('');
}
function refsHtml(s) {
  if (!complete(s)) return '<p class="msg">Sesión incompleta: queda guardada, pero no entra en la comparación.</p>';
  const r = refs(s, sessions), it = [];
  const add = (x, n) => { if (x) { const p = better(metric(s), metric(x), byM(s)); it.push(`<div><b class="${p >= 1 ? 'up' : ''}">${pct(p)}</b>${word(p, byM(s))} que ${n}<br><small>${day(x.at)}</small></div>`) } };
  add(r.prev, 'la vez anterior'); if (r.month !== r.prev) add(r.month, 'hace un mes'); if (r.best !== r.prev && r.best !== r.month) add(r.best, 'tu mejor marca');
  return it.length ? `<div class="ref">${it.join('')}</div>` : '<p class="msg">Es tu primera sesión completa de este entrenamiento. La próxima ya se compara con esta.</p>';
}
function group() { const g = {}; for (const s of sessions) (g[s.wid] ||= []).push(s); return g }
function current() {
  const g = group(), ids = Object.keys(g); if (!ids.length) return null;
  if (!g[selW]) { selW = [...sessions].sort((a, b) => b.at - a.at)[0].wid; selB = selP = null }
  const list = g[selW].sort((a, b) => a.at - b.at), ok = list.filter(complete), key = ok.length ? sig(ok.at(-1).blocks) : '';
  return { ids, g, list, ok: ok.filter(s => sig(s.blocks) === key) };
}
function vProg() {
  const c = current();
  if (!c) return `<div class="in top"><h1>Progreso</h1></div><div class="in gap"><p>Todavía no hay sesiones. Corré un entrenamiento, o cargá los tiempos de uno que ya hiciste.</p><div><button class="go" data-a="tab" data-v="train">Elegir entrenamiento</button></div></div>`;
  const last = c.ok.at(-1), nm = id => c.g[id].at(-1).name;
  return `<div class="in top"><h1>Progreso</h1></div><div class="in gap"><label>Entrenamiento<select id="selw">${c.ids.map(i => `<option value="${esc(i)}" ${i === selW ? 'selected' : ''}>${esc(nm(i))}</option>`).join('')}</select></label>
  ${last ? `<h2>Última: ${show(last, metric(last))}</h2><small>${last.blocks[0].yoyo ? 'Nivel ' + yoyoAt(metric(last)) + '.' : byM(last) ? 'Suma de los metros de todas las pasadas.' : 'Suma del tiempo corriendo, sin pausas.'} Una diferencia menor al 1% cuenta como parejo.</small>${refsHtml(last)}
  ${last.blocks.length > 1 ? `<div class="seg sp"><button data-a="ser" data-v="" aria-pressed="${selB == null}">Total</button>${last.blocks.map((b, i) => `<button data-a="ser" data-v="${i}" aria-pressed="${selB === i}">${label(b)}</button>`).join('')}</div>` : ''}
  ${c.ok.length > 1 ? `<svg id="chart" role="img" aria-label="Resultados por fecha, detalle en la lista"></svg><small id="tip">${byM(last) ? 'Más arriba es mejor.' : 'Más abajo es más rápido.'} Tocá un punto para ver el dato.</small>` : ''}` : ''}</div>
  <div class="in list sp"><h3 style="margin-bottom:12px">Sesiones</h3>${[...c.list].reverse().map(s => `<button class="item" data-a="open" data-v="${esc(s.id)}"><span>${day(s.at)}${complete(s) ? '' : '<br><small>incompleta, ' + s.reps.filter(r => val(r) > 0).length + ' de ' + s.blocks.reduce((n, b) => n + b.reps, 0) + ' pasadas</small>'}</span><b>${show(s, metric(s))}</b></button>`).join('')}</div>`;
}
function chart() {
  const v = $('#chart'), c = current(); if (!v || !c) return;
  const pts = c.ok, W = v.clientWidth, H = 210, ys = pts.map(s => metric(s, selB)), lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo || lo * .02) * .15;
  const t0 = pts[0].at, t1 = pts.at(-1).at, X = t => 62 + (t1 > t0 ? (t - t0) / (t1 - t0) : .5) * (W - 78), Y = y => 14 + (1 - (y - lo + pad) / (hi - lo + 2 * pad || 1)) * (H - 48);
  const i = selP ?? pts.length - 1;
  v.setAttribute('viewBox', `0 0 ${W} ${H}`);
  v.innerHTML = (hi > lo ? [lo, hi] : [lo]).map(y => `<path d="M56 ${Y(y)}H${W}" stroke="var(--line)"/><text x="0" y="${Y(y) + 4}">${show(pts[0], y)}</text>`).join('') +
    `<text x="56" y="${H - 6}">${day(t0)}</text><text x="${W}" y="${H - 6}" text-anchor="end">${day(t1)}</text>
    <polyline points="${pts.map((s, k) => X(s.at) + ',' + Y(ys[k])).join(' ')}" fill="none" stroke="var(--mark)" stroke-width="2"/>` +
    pts.map((s, k) => `<circle cx="${X(s.at)}" cy="${Y(ys[k])}" r="${k === i ? 7 : 4.5}" fill="var(--mark)" stroke="var(--bg)" stroke-width="2"/>`).join('');
  const pick = e => { const x = e.clientX - v.getBoundingClientRect().left; let b = 0; pts.forEach((s, k) => { if (Math.abs(X(s.at) - x) < Math.abs(X(pts[b].at) - x)) b = k }); if (b !== selP) { selP = b; chart() } };
  v.onpointerdown = pick; v.onpointermove = e => { if (e.pointerType === 'mouse') pick(e) };
  if (selP != null && pts[i]) $('#tip').textContent = `${day(pts[i].at)}: ${show(pts[i], ys[i])}${selB == null ? '' : ' de promedio por pasada'}. ${byM(pts[i]) ? 'Más arriba es mejor.' : 'Más abajo es más rápido.'}`;
}
new ResizeObserver(() => chart()).observe(app);
function vCfg() {
  return `<div class="in top"><h1>Ajustes</h1></div><div class="in gap">
  <label class="check"><input type="checkbox" id="voice" ${cfg.voice ? 'checked' : ''}>Avisos con voz</label>
  <label class="check"><input type="checkbox" id="loud" ${cfg.loud ? 'checked' : ''}>Sonar aunque el iPhone esté en silencio (puede cortar tu música)</label>
  <label>Segundos para prepararte antes de largar<input id="prep" type="number" min="3" max="60" value="${cfg.prep}"></label>
  <div><button data-a="sound">Probar sonido</button></div>
  <h3 class="sp">Calibrar el GPS</h3><p>Corré una distancia que conozcas, por ejemplo 100 m marcados en la pista. La app compara lo que midió y corrige las próximas. Corrección actual: ${pct0(cfg.factor)}.</p>
  <div class="row"><select id="caldist" style="width:auto">${[100, 200, 300, 400].map(n => `<option value="${n}">${n} m</option>`).join('')}</select><button class="go" data-a="cal">Calibrar</button>${cfg.factor !== 1 ? '<button data-a="calreset">Quitar corrección</button>' : ''}</div>
  <h3 class="sp">Copia de seguridad</h3><p>${cloud ? 'Las sesiones se guardan en tu cuenta y en este teléfono.' : 'Las sesiones viven en este teléfono. Copiá este texto cada tanto y guardalo, por si borrás los datos o cambiás de equipo.'}</p>
  <textarea id="bak" rows="3" aria-label="Texto de la copia" placeholder="Pegá acá una copia para recuperarla"></textarea>
  <div class="row"><button data-a="copy">Copiar mis datos</button><button data-a="restore">Recuperar copia</button></div><p id="note" role="status"></p></div>`;
}
const pct0 = f => f === 1 ? 'ninguna' : pct((f - 1) * 100).replace(/^(?=\d)/, '±');

function openDetail(s, fresh) {
  detail = structuredClone(s); detail.isNew = !sessions.some(x => x.id === s.id); over.hidden = false; over.scrollTop = 0;
  let k = 0;
  over.innerHTML = `<div class="in top"><h1>${fresh ? '¡Terminaste!' : detail.isNew ? (byM(s) ? 'Cargar metros' : 'Cargar tiempos') : esc(s.name)}</h1><button data-a="close">Cerrar</button></div><div class="in gap" style="padding-bottom:40px">
  ${detail.isNew ? `<p>${esc(s.name)}. ${s.blocks[0].yoyo ? 'Escribí los metros totales. Cada ida y vuelta son 40.' : byM(s) ? 'Escribí los metros de cada pasada.' : 'Escribí los tiempos como 58,4 o 1:02,3.'}</p>` : `<h2>${byM(s) ? (metric(s) ? show(s, metric(s)) + ' en total' : 'Anotá los metros') : clock(metric(s)) + ' corriendo'}</h2>${s.blocks[0].yoyo ? `<p>Nivel ${yoyoAt(metric(s))}. VO₂ máximo estimado: ${dec(yoyoVo2(metric(s)))} ml/kg/min, orientativo.</p>` : ''}${refsHtml(s)}`}
  <label>Fecha<input type="date" id="ddate" value="${inputDate(s.at)}"></label>
  ${s.blocks.map((b, bi) => { const rs = Array.from({ length: b.reps }, (_, r) => repAt(s, bi, r)), ok = rs.filter(r => r && val(r) > 0), mean = ok.reduce((n, r) => n + val(r), 0) / ok.length;
    return `<h3>${b.yoyo ? 'Metros totales' : b.work ? 'Metros en ' + label(b) : label(b) + ', objetivo ' + mmss(b.target)}</h3>${ok.length && !b.yoyo ? `<small>${b.work ? '' : ok.filter(r => r.ms <= b.target * 1000).length + ' de ' + b.reps + ' en objetivo, '}promedio ${show(s, mean)}</small>` : ''}<div class="reps">${rs.map((r, i) => `<label>Pasada ${i + 1}${r?.by === 'gps' ? ', GPS' : ''}<input id="r${k++}" data-b="${bi}" data-r="${i}" inputmode="${b.work ? 'numeric' : 'text'}" autocomplete="off" value="${!r || !val(r) ? '' : b.work ? r.m : clock(r.ms)}"></label>`).join('')}</div>${ok[0]?.laps ? `<small>Vueltas: ${ok[0].laps.map(clock).join(' · ')}</small>` : ''}` }).join('')}
  <p id="derr" role="alert"></p><div class="row"><button class="go" data-a="savedet">Guardar</button>${detail.isNew ? '' : '<button data-a="del" data-sure="¿Borrar la sesión?">Borrar</button>'}</div></div>`;
}
function saveDetail() {
  const reps = []; let bad = false;
  over.querySelectorAll('[data-b]').forEach(e => {
    const b = +e.dataset.b, r = +e.dataset.r, old = repAt(detail, b, r);
    if (detail.blocks[b].work) { const m = Math.round(+e.value); if (!(m >= 0 && (detail.blocks[b].yoyo ? m <= 3640 && m % 40 === 0 : m < 2000))) { bad = true; e.focus() } else if (m) reps.push({ b, r, m, by: 'mano' }); return }
    const ms = parse(e.value);
    if (Number.isNaN(ms)) { bad = true; e.focus() } else if (ms) reps.push(old && clock(old.ms) === clock(ms) ? { ...old, r } : { b, r, dist: detail.blocks[b].dist, target: detail.blocks[b].target, ms, by: 'mano' });
  });
  const d = $('#ddate').value;
  if (bad || !reps.length || !d) { $('#derr').textContent = bad ? detail.blocks[0].yoyo ? 'Tiene que ser múltiplo de 40, hasta 3640.' : byM(detail) ? 'Los metros van en números enteros.' : 'Hay un tiempo que no se entiende. Usá 58,4 o 1:02,3.' : 'Falta la fecha o al menos una pasada.'; return }
  let at = detail.at; if (d !== inputDate(at)) { const [y, m, q] = d.split('-').map(Number); at = new Date(y, m - 1, q, 12).getTime() }
  const { isNew, ...s } = detail; put({ ...s, at, reps }); selW = s.wid; selP = null; tab = 'prog'; over.hidden = true; draw();
}
function openEdit(w) {
  draft = structuredClone(w); drawEdit();
}
function drawEdit() {
  over.hidden = false; const own = custom.some(c => c.id === draft.id), preset = PRESETS.some(p => p.id === draft.id);
  over.innerHTML = `<div class="in top"><h1>${own || preset ? 'Editar' : 'Nuevo entrenamiento'}</h1><button data-a="close">Cerrar</button></div><div class="in gap" style="padding-bottom:40px">
  <label>Nombre<input id="wname" maxlength="40" value="${esc(draft.name)}"></label><label>Indicaciones<input id="wnote" maxlength="160" value="${esc(draft.note)}"></label>
  <label class="check"><input type="checkbox" id="wgps" ${draft.gps ? 'checked' : ''}>Frenar solo por GPS (en ida y vuelta entre conos no sirve)</label>
  <label>Qué se anota<select id="wmode"><option value="ms">El tiempo, con distancia fija</option><option value="m" ${byM(draft) ? 'selected' : ''}>Los metros, con tiempo fijo</option></select></label>
  <label>Pausa<select id="wrest"><option value="rest">Siempre igual</option><option value="cycle" ${draft.blocks[0].cycle ? 'selected' : ''}>Lo que sobre: se larga cada cierto tiempo</option></select></label>
  ${draft.blocks.map((b, i) => `<div class="block"><h3 style="grid-column:1/-1;display:flex;justify-content:space-between;align-items:center">Serie ${i + 1}${draft.blocks.length > 1 ? `<button data-a="rmb" data-v="${i}">Quitar</button>` : ''}</h3>${fields().map(([k, n]) => `<label>${n}<input id="b${i}${k}" ${k === 'reps' || k === 'dist' ? 'inputmode="numeric"' : ''} value="${k === 'reps' || k === 'dist' ? b[k] : mmss(b[k])}"></label>`).join('')}</div>`).join('')}
  <small>Los tiempos van en minutos y segundos (1:00) o solo segundos (40). La macro corre al terminar la serie, si hay otra después.</small>
  <p id="werr" role="alert"></p><div class="row"><button data-a="addb">Agregar serie</button><button class="go" data-a="savew">Guardar</button>${own || preset ? `<button data-a="delw" data-sure="${preset ? '¿Restaurar?' : '¿Borrar?'}">${preset ? 'Volver al original' : 'Borrar'}</button>` : ''}</div></div>`;
}
const NAMES = { reps: 'Pasadas', dist: 'Metros', work: 'Duración', target: 'Objetivo', rest: 'Pausa', cycle: 'Largar cada', macro: 'Macro' };
const fields = () => ['reps', ...(byM(draft) ? ['work'] : ['dist', 'target']), draft.blocks[0].cycle ? 'cycle' : 'rest', 'macro'].map(k => [k, NAMES[k]]);
function readEdit() {
  draft.name = $('#wname').value.trim(); draft.note = $('#wnote').value.trim(); draft.gps = $('#wgps').checked && !byM(draft); let ok = !!draft.name;
  draft.blocks.forEach((b, i) => { for (const [k] of fields()) {
    const raw = $('#b' + i + k).value, n = k === 'reps' || k === 'dist' ? Math.round(+raw) : Math.round(parse(raw) / 1000);
    const min = k === 'rest' || k === 'macro' ? 0 : 1, max = { reps: 40, dist: 10000 }[k] || 7200;
    if (n >= min && n <= max) b[k] = n; else ok = false }
    if (b.cycle && b.work && b.cycle < b.work) ok = false });
  return ok;
}

/* ---------- calibración ---------- */
function calDraw() {
  over.hidden = false; over.innerHTML = `<div id="run" class="${cal.on ? '' : 'rest'}"><div class="hd"><small>Calibrar con ${cal.real} m</small><button data-a="calend">Salir</button></div>
  <div class="track"><div><b id="cm">0</b><span id="cs"></span></div></div><button class="big" data-a="${cal.on ? 'calstop' : 'calgo'}">${cal.on ? 'Llegué' : 'Largar'}</button></div>`; calTick();
}
function calTick() { if (!$('#cm')) return; const n = Date.now(); if (cal.on) $('#cm').textContent = Math.round(meter.at(n)); $('#cs').textContent = cal.msg || (cal.on ? 'metros medidos. Tocá al llegar.' : gpsText()) }

/* ---------- guardado ---------- */
function put(s) { const i = sessions.findIndex(x => x.id === s.id); i < 0 ? sessions.push(s) : sessions[i] = s; keep('sessions', sessions); push('s-' + s.id, s) }
function drop(id) { sessions = sessions.filter(s => s.id !== id); gone.push(id); keep('sessions', sessions); keep('gone', gone); push('s-' + id, { id, gone: true }) }
function saveWorks() { keep('works', custom); push('works', { list: custom }) }
let queue = Promise.resolve();
function push(id, v) { if (cloud) queue = queue.then(() => cloud.doc(id).set(JSON.parse(JSON.stringify(v)))).catch(() => {}) }
async function sync() { // solo cuando la app corre dentro de Claude: copia privada por persona
  if (!window.claude?.use) return;
  try {
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); if (!db || !user) return;
    const id = await user.id(); if (!id) return;
    const col = db.collection('data/users/' + id), snap = await col.get(), seen = new Set(); if (snap.metadata?.fromCache) return;
    cloud = col;
    for (const d of snap.docs) { const v = structuredClone(d.data());
      if (d.id === 'works') { for (const w of v.list || []) if (!custom.some(c => c.id === w.id)) custom.push(w) }
      else if (v.gone) { gone.push(v.id); sessions = sessions.filter(s => s.id !== v.id) }
      else { seen.add(v.id); if (gone.includes(v.id)) push('s-' + v.id, { id: v.id, gone: true }); else if (!sessions.some(s => s.id === v.id)) sessions.push(v) } }
    keep('sessions', sessions); keep('works', custom); keep('gone', [...new Set(gone)]);
    for (const s of sessions) if (!seen.has(s.id)) push('s-' + s.id, s);
    if (!act && over.hidden && tab !== 'cfg') draw();
  } catch {}
}
const validS = s => s && typeof s.id === 'string' && s.at > 0 && Array.isArray(s.reps) && Array.isArray(s.blocks) && s.blocks.length > 0 && s.blocks.every(b => b.reps > 0 && (b.work > 0 || b.dist > 0 && b.target > 0)) && s.reps.every(r => val(r) >= 0 && typeof val(r) === 'number' && s.blocks[r.b]);

/* ---------- acciones ---------- */
const A = {
  tab: v => { tab = v; draw(); app.scrollTop = 0 },
  start: v => begin(works().find(w => w.id === v)),
  manual: v => { const w = works().find(x => x.id === v); openDetail({ id: uid(), wid: w.id, name: w.name, blocks: w.blocks, at: Date.now(), reps: [] }) },
  edit: v => openEdit(works().find(w => w.id === v)),
  new: () => openEdit({ id: uid(), name: '', note: '', gps: true, blocks: [{ reps: 6, dist: 200, target: 40, rest: 40, macro: 150 }] }),
  addb: () => { readEdit(); draft.blocks.push({ ...draft.blocks.at(-1), laps: 1 }); drawEdit() },
  rmb: v => { readEdit(); draft.blocks.splice(+v, 1); drawEdit() },
  savew: () => { if (!readEdit()) { $('#werr').textContent = 'Revisá el nombre y los números: hay un dato vacío o fuera de rango.'; return } const i = custom.findIndex(c => c.id === draft.id); i < 0 ? custom.push(draft) : custom[i] = draft; saveWorks(); over.hidden = true; draw() },
  delw: () => { custom = custom.filter(c => c.id !== draft.id); saveWorks(); over.hidden = true; draw() },
  close: () => { over.hidden = true; draw() },
  open: v => openDetail(sessions.find(s => s.id === v)),
  savedet: saveDetail, del: () => { drop(detail.id); over.hidden = true; draw() },
  ser: v => { selB = v === '' ? null : +v; selP = null; draw() },
  stop: () => stopRep('mano'),
  m: v => { const r = act.reps.at(-1); r.m = r.m ? Math.max(5, r.m + +v) : act.reps.at(-2)?.m || 120; keep('act', act); drawRun() },
  lap: () => { const n = Date.now(); if (n - (act.laps.at(-1) || act.t0) < 3000) return; act.laps.push(n); tone(990, .15); buzz(80); keep('act', act); drawRun() },
  quit, miss, unmiss: () => { delete act.miss; keep('act', act); drawRun() },
  pause: () => { if (act.paused) { act.t0 += Date.now() - act.paused; act.paused = null } else act.paused = Date.now(); keep('act', act); drawRun() },
  more: () => { act.extra = (act.extra || 0) + 15000; for (const k of ['c1', 'c2', 'c3']) delete act.said[k]; paint() },
  skip: () => { act.extra = 0; enter(act.i + 1, Date.now()) },
  undo: () => { act.reps.pop(); act.extra = 0; act.i--; act.t0 = act.back; act.paused = null; act.noauto = true; act.said = { goal: 1 }; act.laps = []; keep('act', act); drawRun() },
  sound: () => { unlock(); [0, .5, 1].forEach(t => tone(880, .14, t)); setTimeout(goSound, 1500); setTimeout(horn, 2700); setTimeout(() => say('Faltan treinta metros'), 3800) },
  cal: () => { unlock(); cal = { real: +$('#caldist').value }; meter.factor = 1; gpsOn(); awake(); calDraw() },
  calgo: () => { if (!meter.ready(Date.now())) { cal.msg = gpsErr === 'no' ? 'El GPS no está disponible acá.' : 'Esperá a que el GPS esté listo.'; setTimeout(() => { if (cal) cal.msg = '' }, 2500); return } cal.on = true; cal.msg = ''; meter.start(Date.now()); goSound(); calDraw() },
  calstop: () => { const f = cal.real / meter.at(Date.now()); cal.on = false; meter.stop(); const good = f > .85 && f < 1.18; if (good) { cfg.factor = +f.toFixed(4); keep('cfg', cfg) } cal.msg = good ? 'Listo. Corrección: ' + pct0(cfg.factor) : 'La medición dio muy lejos de ' + cal.real + ' m. Probá de nuevo a cielo abierto.'; const m = Math.round(cal.real / f); calDraw(); $('#cm').textContent = m },
  calend: () => { cal = null; gpsOff(); sleep(); over.hidden = true; draw() },
  calreset: () => { cfg.factor = 1; keep('cfg', cfg); draw() },
  copy: async () => { const t = JSON.stringify({ sessions, custom }); $('#bak').value = t; try { await navigator.clipboard.writeText(t); $('#note').textContent = 'Copiado. Pegalo en una nota o mandátelo.' } catch { $('#bak').select(); $('#note').textContent = 'Copiá el texto del recuadro.' } },
  restore: () => { try { const d = JSON.parse($('#bak').value); if (!d.sessions.every(validS)) throw 0; let n = 0; for (const s of d.sessions) if (!sessions.some(x => x.id === s.id)) { gone = gone.filter(g => g !== s.id); put(s); n++ }
    for (const w of d.custom || []) if (!custom.some(c => c.id === w.id) && w.blocks?.length) custom.push(w); keep('gone', gone); saveWorks(); $('#note').textContent = n + ' sesiones recuperadas.' } catch { $('#note').textContent = 'Ese texto no es una copia válida.' } },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  if (b.dataset.sure && !b.dataset.armed) { const t = b.textContent; b.dataset.armed = 1; b.textContent = b.dataset.sure; setTimeout(() => { delete b.dataset.armed; b.textContent = t }, 3000); return }
  A[b.dataset.a](b.dataset.v);
});
document.addEventListener('change', e => {
  const i = e.target.id;
  if (i === 'selw') { selW = e.target.value; selB = selP = null; draw() }
  if (i === 'wmode') { const m = e.target.value === 'm'; readEdit(); if (m) draft.gps = false; draft.blocks.forEach(b => { delete b.laps; if (m) { b.work = 30; delete b.dist; delete b.target } else { delete b.work; b.dist = 200; b.target = 40 } }); drawEdit() }
  if (i === 'wrest') { const c = e.target.value === 'cycle'; readEdit(); draft.blocks.forEach(b => { if (c) { b.cycle = 90; b.rest = 0 } else { delete b.cycle; b.rest = 60 } }); drawEdit() }
  if (i === 'loud') { cfg.loud = e.target.checked; keep('cfg', cfg); unlock() }
  if (i === 'voice') { cfg.voice = e.target.checked; keep('cfg', cfg) }
  if (i === 'prep') { cfg.prep = Math.min(60, Math.max(3, Math.round(+e.target.value) || 10)); e.target.value = cfg.prep; keep('cfg', cfg) }
});

draw();
act = load('act', null); // si se recargó en medio de un entrenamiento, sigue donde estaba
if (act && Date.now() - act.t0 > 36e5) finish();
else if (act) { if (act.w.gps) { act.noauto = step().t === 'run'; gpsOn() } awake(); drawRun(); document.addEventListener('pointerdown', unlock, { once: true }) }
sync();
if ('serviceWorker' in navigator && !window.claude && window === window.top) navigator.serviceWorker.register('sw.js').catch(() => {});
}
