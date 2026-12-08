'use strict';
/* The AI pop-up (1.10, was the Chat tab): the mark in the bottom-right corner opens a small panel that
   starts on today's review, or on how today is going. Talk to the local AI on this PC below it.
   Pictures come in by paste, drop or the clip button; replies stream in by polling the Python side. */

const CI = {
  clip: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21.4 11.1-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/></svg>',
  up: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>',
  stop: '<svg width="12" height="12" viewBox="0 0 12 12"><rect x="1" y="1" width="10" height="10" rx="2.2" fill="currentColor"/></svg>',
  think: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z"/></svg>',
  trash: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  dot: '<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.2l2.2 2.2 4.8-5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const CHAT_SUGG = [
  ['Plan the rest of my day', 'Look at my open tasks and the time left today. Give me a short plan for the rest of the day.'],
  ['Why did I drift?', 'Look at my focus today. Where did time leak, and what is one thing I can do about it right now? Keep it short.'],
  ['Explain a screenshot', null],
];
const chatPics = new Map();                      // picture id -> data URL, so reloads never fetch twice
Object.assign(S, { chatId: null, chatImgs: [], chatThink: false, chatJob: null, chatAI: null, chatLive: null });
const AI = { open: false, chat: null, brief: null, last: 0 };   // the pop-up's own state, apart from the page's S.d

/* ---------- Markdown, the small safe subset a model writes ---------- */
function mdInline(s) {
  const codes = [];
  s = String(s).replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s)
    .replace(/\*\*(?=\S)(.+?)\*\*/g, '<b>$1</b>').replace(/__(?=\S)(.+?)__/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]+?)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/~~(.+?)~~/g, '<s>$1</s>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<span class="clink" title="$2">$1</span>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${esc(codes[n])}</code>`);
}
function mdCode(lang, body) {
  return `<div class="ccode"><div class="ccbar"><span>${esc(lang || 'code')}</span><button data-act="ccopycode">Copy</button></div><pre><code>${esc(body)}</code></pre></div>`;
}
const LIST_RE = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
const FENCE_RE = /^\s*(```|~~~)\s*([\w+#.-]*)/;
function mdFence(lines, i) {                    // returns [html, next line]
  const m = lines[i].match(FENCE_RE), ind = lines[i].match(/^\s*/)[0].length, buf = [];
  i++;
  while (i < lines.length && !new RegExp('^\\s*' + m[1]).test(lines[i])) buf.push(lines[i++].slice(Math.min(ind, lines[i - 1].match(/^\s*/)[0].length)));
  return [mdCode(m[2], buf.join('\n')), i + 1];
}
function mdList(lines, i) {
  const base = lines[i].match(LIST_RE)[1].length, ordered = /\d/.test(lines[i].match(LIST_RE)[2]);
  const start = ordered ? parseInt(lines[i].match(LIST_RE)[2], 10) : 1, items = [];
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) {
      let k = i + 1; while (k < lines.length && !lines[k].trim()) k++;
      const nx = lines[k] && lines[k].match(LIST_RE);
      const ind = lines[k] ? lines[k].match(/^\s*/)[0].length : 0;
      if (k < lines.length && ((nx && nx[1].length >= base) || (ind > base && items.length))) { i = k; continue; }
      break;
    }
    const m = l.match(LIST_RE), ind = l.match(/^\s*/)[0].length;
    if (m && ind <= base + 1) { items.push({ parts: [{ t: [m[3]] }] }); i++; continue; }
    if (!items.length) break;
    const it = items[items.length - 1], add = h => it.parts.push({ h });
    if (m && ind > base) { const [h, n] = mdList(lines, i); add(h); i = n; continue; }
    if (FENCE_RE.test(l) && ind > base) { const [h, n] = mdFence(lines, i); add(h); i = n; continue; }
    if (ind > base || !/^\s*(#|>|\|)/.test(l)) { if (ind <= base && LIST_RE.test(l)) break; if (ind <= base) break; const lp = it.parts[it.parts.length - 1]; if (lp.t) lp.t.push(l.trim()); else it.parts.push({ t: [l.trim()] }); i++; continue; }
    break;
  }
  const tag = ordered ? 'ol' : 'ul';
  return [`<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>${items.map(x => `<li>${x.parts.map((p, k) => p.h || (k ? `<div class="clip">${p.t.map(mdInline).join('<br>')}</div>` : p.t.map(mdInline).join('<br>'))).join('')}</li>`).join('')}</${tag}>`, i];
}
function mdTable(lines, i) {
  const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  const head = cells(lines[i]), rows = [];
  i += 2;
  while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
  return [`<div class="ctable"><table><thead><tr>${head.map(c => `<th>${mdInline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${mdInline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`, i];
}
function md(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n'), out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (FENCE_RE.test(l)) { const [h, n] = mdFence(lines, i); out.push(h); i = n; continue; }
    const hd = l.match(/^\s*(#{1,6})\s+(.*)$/);
    if (hd) { const lv = Math.min(4, hd[1].length + 1); out.push(`<h${lv}>${mdInline(hd[2])}</h${lv}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf = []; while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${md(buf.join('\n'))}</blockquote>`); continue;
    }
    if (l.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) { const [h, n] = mdTable(lines, i); out.push(h); i = n; continue; }
    if (LIST_RE.test(l)) { const [h, n] = mdList(lines, i); out.push(h); i = n; continue; }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !FENCE_RE.test(lines[i]) && !LIST_RE.test(lines[i])
      && !/^\s*(#{1,6}\s|>)/.test(lines[i]) && !(lines[i].includes('|') && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || ''))) buf.push(lines[i++].trim());
    out.push(`<p>${buf.map(mdInline).join('<br>')}</p>`);
  }
  return out.join('');
}

/* ---------- the pop-up ---------- */
const AIX = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/></svg>';
function aiMount() {                             // the corner button lives outside #main, so page redraws never touch it
  const box = $('#ai');
  const eye = ([x, y]) => `<g class="aieye"><circle cx="${x}" cy="${y}" r="44" fill="#fff"/><circle class="aipup" cx="${x}" cy="${y}" r="16" fill="#1d1d1d"/></g>`;
  box.innerHTML = `<button id="aibtn" data-act="aitoggle" title="Ask (Ctrl J)"><img src="logo-body.png" alt="" width="44" height="44">
    <svg viewBox="0 0 512 512" width="44" height="44" aria-hidden="true">${EYES.map(eye).join('')}</svg></button>`;
  eyesLive();
}

/* ---------- the logo is alive: eyes follow the mouse, blink, and look around while a reply is written ---------- */
const EYES = [[150.5, 306.5], [256.5, 282.5]];  // same centres as build/make_icon.py (512 px logo)
const REST = [24, -17];                          // where the pupils sit in the logo: up and to the right
function eyesLive() {
  const btn = $('#aibtn'), eyes = [...btn.querySelectorAll('.aieye')], pups = [...btn.querySelectorAll('.aipup')];
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { pups.forEach((p, i) => { p.setAttribute('cx', EYES[i][0] + REST[0]); p.setAttribute('cy', EYES[i][1] + REST[1]); }); return; }
  let mouse = null, moved = 0, look = REST.slice(), lid = 1, blinkAt = performance.now() + 2500, blinkT = -1, twice = false;
  addEventListener('mousemove', e => { mouse = [e.clientX, e.clientY]; moved = performance.now(); }, { passive: true });
  document.addEventListener('mouseleave', () => { mouse = null; });
  const frame = now => {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    // where to look: circling while a reply is written, the mouse while it moves, else back to the logo's own glance
    let want = REST;
    if (S.chatJob) { const a = now / 420; want = [Math.cos(a) * 26, Math.sin(a) * 26]; }
    else if (mouse && now - moved < 4000) {
      const r = btn.getBoundingClientRect(), k = r.width / 512;
      const cx = r.left + (EYES[0][0] + EYES[1][0]) / 2 * k, cy = r.top + (EYES[0][1] + EYES[1][1]) / 2 * k;
      const dx = mouse[0] - cx, dy = mouse[1] - cy, d = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, d / 60) * 28;     // near the button the pupils centre, farther out they hit the rim
      want = [dx / d * reach, dy / d * reach];
    }
    look = [look[0] + (want[0] - look[0]) * .18, look[1] + (want[1] - look[1]) * .18];
    // blink every 2.5 to 6 s (sometimes twice); 160 ms, shut at the middle
    if (blinkT < 0 && now > blinkAt) { blinkT = now; }
    if (blinkT >= 0) {
      const t = (now - blinkT) / 160;
      lid = t >= 1 ? 1 : Math.max(.08, Math.abs(1 - 2 * t));
      if (t >= 1) { blinkT = -1; twice = !twice && Math.random() < .2; blinkAt = now + (twice ? 120 : 2500 + Math.random() * 3500); }
    }
    eyes.forEach((g, i) => {
      const [x, y] = EYES[i];
      g.setAttribute('transform', lid < 1 ? `translate(${x} ${y}) scale(1 ${lid.toFixed(3)}) translate(${-x} ${-y})` : '');
      pups[i].setAttribute('cx', (x + look[0]).toFixed(1)); pups[i].setAttribute('cy', (y + look[1]).toFixed(1));
    });
  };
  requestAnimationFrame(frame);
}
async function aiOpen() {
  if (AI.open) return;
  AI.open = true;
  // pick up where you left off only if you were just talking; otherwise start on today
  if (S.chatId && !S.chatJob && Date.now() - AI.last > 10 * 60 * 1000) S.chatId = null;
  $('#ai').insertAdjacentHTML('beforeend', aiPanel());
  requestAnimationFrame(() => $('#aipanel') && $('#aipanel').classList.add('on'));
  drawImgs(); sizeInput(); setSend();
  await aiRefresh();
  $('#cin') && $('#cin').focus();
  chatStatus();
}
function aiClose() {
  const p = $('#aipanel'); if (!p) return;
  AI.open = false;
  p.classList.remove('on'); p.classList.add('off');
  setTimeout(() => p.remove(), 160);
}
async function aiRefresh() {
  const [d, b] = await Promise.all([
    S.chatId ? call('chat_data', S.chatId).catch(() => null) : null,
    call('ai_brief').catch(() => AI.brief)]);
  AI.chat = d && d.chat ? d.chat : null;
  if (!AI.chat) S.chatId = null;
  AI.brief = b;
  drawThread();
}
function aiPanel() {
  return `<section id="aipanel">
    <div class="aihead"><span class="aititle">${S.chatId ? 'Chat' : 'Today'}</span>
      <button class="aiic" data-act="cnew" title="New chat (Ctrl N)">${CHAT_PLUS}</button>
      <button class="aiic" data-act="aiclose" title="Close (Esc)">${AIX}</button></div>
    <div class="cscroll" id="cscroll"><div class="cthread" id="cthread"></div></div>
    <div class="cdock">
      <div class="ccomp" id="ccomp">
        <div class="cimgs" id="cimgs"></div>
        <textarea id="cin" rows="1" placeholder="Ask anything, or paste a picture" spellcheck="true"></textarea>
        <div class="crow">
          <button class="cico" data-act="cattach" title="Add a picture">${CI.clip}</button>
          <button class="cpill ${S.chatThink ? 'on' : ''}" id="cthinkbtn" data-act="cthink" title="Think step by step first: slower, better on hard problems">${CI.think}<span>Think</span></button>
          <span class="cspace"></span>
          <span class="cstat" id="cstat"></span>
          <button class="csend" id="csend" data-act="csend" title="Send (Enter)">${CI.up}</button>
        </div>
        <input type="file" id="cfile" accept="image/*" multiple hidden>
      </div>
    </div>
    <div class="cdrop">Drop a picture</div>
  </section>`;
}
function setTitle() { const t = $('#aipanel .aititle'); if (t) t.textContent = S.chatId ? 'Chat' : 'Today'; }

/* today, in a few calm lines: the review once it is written, otherwise the day so far */
function briefHTML() {
  const b = AI.brief; if (!b) return '';
  const line = (l, v) => v ? `<div class="rvline"><span>${l}</span><p>${esc(v)}</p></div>` : '';
  const r = b.review;
  const tasks = b.total ? `${b.done} of ${plural(b.total, 'task')} done` : 'No tasks yet';
  if (r) return `<div class="aibrief"><span class="cap">${r.when === 'Yesterday' ? "Yesterday's review" : "Today's review"}</span>
      ${line('Went well', r.good)}${line('Leaked', r.leak)}${line('Tomorrow', r.change)}
      ${r.when === 'Today' ? `<div class="aifoot">${dur(b.focused)} of focus. ${tasks}.</div>` : ''}</div>`;
  const leak = b.leak ? `${b.leak.what}, ${dur(b.leak.mins)} at ${hm(b.leak.start_min)} ${half(b.leak.start_min)}`
    : b.tracking && b.focused ? 'Nothing big so far' : '';
  return `<div class="aibrief">
      <div class="aibig" style="margin-top:0"><b>${dur(b.focused)}</b> of focus, out of ${dur(b.goal_min)}</div>
      ${line('Tasks', tasks)}${line('Leaked', leak)}${line('Next', b.next)}
      ${b.can_write ? '<button class="link aiwrite" data-act="airev">Write today\'s review now</button>' : ''}</div>`;
}
function userHTML(x, urls) {
  const pics = urls ? urls.map(u => `<img src="${u}" alt="">`).join('')
    : (x.images || []).map(id => `<img data-pic="${esc(id)}" ${chatPics.has(id) ? `src="${chatPics.get(id)}"` : ''} alt="">`).join('');
  return `<div class="cm user">${pics ? `<div class="cpics">${pics}</div>` : ''}${x.content ? `<div class="cbub">${esc(x.content).replace(/\n/g, '<br>')}</div>` : ''}</div>`;
}
function thinkHTML(text, secs, live) {
  if (!text) return '';
  const label = live ? '<span class="cshimmer">Thinking</span>'
    : `Thought for ${!secs ? 'a moment' : secs < 60 ? `${secs}s` : dur(secs / 60)}`;
  return `<details class="cthink"${live && S.chatThinkOpen ? ' open' : ''}><summary>${label}</summary><div class="cthtext">${esc(text)}</div></details>`;
}
function toolsHTML(list) {
  return (list || []).length ? `<div class="ctools">${list.map(t => `<div class="ctool">${CI.dot}<span>${esc(t)}</span></div>`).join('')}</div>` : '';
}
function aiHTML(x, last) {
  return `<div class="cm ai" data-mid="${x.id}">${thinkHTML(x.thinking, x.secs)}${toolsHTML(x.tools)}<div class="cmd">${md(x.content)}</div>
    <div class="cacts"><button data-act="ccopy" data-mid="${x.id}">Copy</button>${last ? '<button data-act="cretry">Retry</button>' : ''}</div></div>`;
}
function emptyHTML() {
  return `<div class="cempty">${briefHTML()}
    <div class="csugg">${CHAT_SUGG.map((s, i) => `<button data-act="csugg" data-i="${i}">${esc(s[0])}</button>`).join('')}</div>
    <div class="caioff" id="caioff"></div>
  </div>`;
}
function drawThread() {
  const box = $('#cthread'); if (!box) return;
  const msgs = AI.chat ? AI.chat.messages : [];
  setTitle();
  if (!msgs.length) { box.innerHTML = emptyHTML(); drawAIOff(); return; }
  const lastAi = msgs.map(x => x.role).lastIndexOf('assistant');
  box.innerHTML = msgs.map((x, i) => x.role === 'user' ? userHTML(x) : aiHTML(x, i === lastAi && i === msgs.length - 1)).join('');
  loadPics(box);
  scrollEnd(true);
}
function loadPics(root) {
  root.querySelectorAll('img[data-pic]:not([src])').forEach(async img => {
    const id = img.dataset.pic;
    const url = chatPics.get(id) || await api.chat_image(id).catch(() => null);
    if (url) { chatPics.set(id, url); img.src = url; }
  });
}
function scrollEnd(force) {
  const sc = $('#cscroll'); if (!sc) return;
  if (force || sc.scrollHeight - sc.scrollTop - sc.clientHeight < 140) sc.scrollTop = sc.scrollHeight;
}
function sizeInput() {
  const t = $('#cin'); if (!t) return;
  t.style.height = 'auto'; t.style.height = Math.min(140, t.scrollHeight) + 'px';
}
function setSend() {
  const b = $('#csend'); if (!b) return;
  const busy = !!S.chatJob && S.chatLive && S.chatLive.chat_id === S.chatId;
  const can = busy || ($('#cin') && $('#cin').value.trim()) || S.chatImgs.length;
  b.innerHTML = busy ? CI.stop : CI.up;
  b.title = busy ? 'Stop (Esc)' : 'Send (Enter)';
  b.classList.toggle('busy', busy); b.classList.toggle('ready', !!can);
}
function drawImgs() {
  const box = $('#cimgs'); if (!box) return;
  box.innerHTML = S.chatImgs.map((x, i) => `<div class="cimg"><img src="${x.url}" alt=""><button data-act="cunpic" data-i="${i}" title="Remove">${ICON.x}</button></div>`).join('');
  box.classList.toggle('on', S.chatImgs.length > 0);
  setSend();
}

/* ---------- the local AI: is it on, can we start it ---------- */
async function chatStatus() {
  S.chatAI = await api.chat_ai().catch(() => S.chatAI);
  drawAIOff();
}
function drawAIOff() {
  const a = S.chatAI, box = $('#caioff'), st = $('#cstat');
  const off = a && !a.up;
  if (st) st.textContent = !a ? '' : a.up ? (a.vision ? '' : 'Text only') : S.chatStarting ? 'Starting…' : 'AI off';
  if (!box) return;
  if (!off) { box.innerHTML = ''; return; }
  box.innerHTML = S.chatStarting ? '<span class="cshimmer">Starting the local AI…</span>'
    : a.missing === false || a.can_start
      ? `<span>The local AI is off.</span>${a.can_start ? '<button data-act="cstartai">Start it</button>' : ''}`
      : '<span>The local AI is off. Install Ollama and the Qwen model to chat.</span>';
}
async function startAI() {
  S.chatStarting = true; drawAIOff();
  try { await call('chat_start_ai'); } catch (e) { S.chatStarting = false; drawAIOff(); return; }
  for (let n = 0; n < 30; n++) {
    await new Promise(r => setTimeout(r, 1500));
    S.chatAI = await api.chat_ai().catch(() => S.chatAI);
    if (S.chatAI && S.chatAI.up) break;
  }
  S.chatStarting = false; drawAIOff();
  if (S.chatAI && S.chatAI.up) toast('Local AI is on');
  else toast('It did not start. Open Ollama yourself, then try again.');
}

/* ---------- sending + streaming ---------- */
function liveHTML(v) {
  const waiting = !v.text && !v.thinking && !(v.tools || []).length;
  return `${thinkHTML(v.thinking, v.think_secs, !v.text && !v.done)}${toolsHTML(v.tools)}
    <div class="cmd">${waiting ? '<span class="cshimmer">Working on it</span>' : md(v.text)}${!waiting && !v.done ? '<span class="ccaret"></span>' : ''}</div>
    ${v.error ? `<div class="cerr">${esc(v.error)}</div><div class="cacts on"><button data-act="cretry">Try again</button></div>` : ''}`;
}
function drawLive(v) {
  const box = $('#cthread');
  if (!box || S.chatId !== v.chat_id) return;
  let el = $('#clive');
  if (!el) { el = document.createElement('div'); el.id = 'clive'; el.className = 'cm ai live'; box.appendChild(el); }
  el.innerHTML = liveHTML(v);
  scrollEnd(false);
}
async function chatSend(text) {
  if (S.chatJob) return;
  const inp = $('#cin');
  text = text ?? (inp ? inp.value : '');
  const pics = S.chatImgs.slice();
  if (!text.trim() && !pics.length) return;
  if (S.chatAI && !S.chatAI.up) { await chatStatus(); if (!S.chatAI.up) { toast('The local AI is off. Start it first.'); return; } }
  const box = $('#cthread');
  if (box.querySelector('.cempty')) box.innerHTML = '';
  box.insertAdjacentHTML('beforeend', userHTML({ content: text.trim() }, pics.map(p => p.url)));
  if (inp) { inp.value = ''; sizeInput(); }
  S.chatImgs = []; drawImgs(); scrollEnd(true);
  let j;
  try { j = await call('chat_send', S.chatId, text, pics.map(p => p.data), S.chatThink); }
  catch (e) { box.lastElementChild.remove(); if (inp) { inp.value = text; sizeInput(); } S.chatImgs = pics; drawImgs(); return; }
  AI.last = Date.now();
  follow(j);
}
async function follow(j) {
  S.chatJob = j.id; S.chatLive = j;
  S.chatId = j.chat_id; setTitle();
  setSend(); drawLive(j);
  let v = j;
  while (!v.done) {
    await new Promise(r => setTimeout(r, 90));
    try { v = await api.chat_poll(j.id); } catch (e) { v = { ...v, done: true, error: 'Lost the reply. Try again.' }; }
    S.chatLive = v; drawLive(v);
  }
  S.chatJob = null; S.chatLive = null; AI.last = Date.now();
  if (v.changed) { toast('Done. Your day is updated.'); load().catch(() => {}); }
  if (v.error) { setSend(); return; }
  const d = await call('chat_data', S.chatId).catch(() => null);
  if (d && d.chat && AI.open && S.chatId === d.chat.id) { AI.chat = d.chat; drawThread(); }
  setSend();
}

/* ---------- pictures: shrink to 1280 px JPEG before they go anywhere ---------- */
function shrinkPic(file) {
  return new Promise((ok, bad) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const u = c.toDataURL('image/jpeg', 0.86);
      ok({ url: u, data: u.split(',')[1] });
    };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('Not a picture')); };
    img.src = url;
  });
}
async function addPics(files) {
  files = [...files].filter(f => f.type.startsWith('image/'));
  if (!files.length) return;
  if (S.chatAI && S.chatAI.up && !S.chatAI.vision) toast('This model reads text only. The picture will be skipped.');
  for (const f of files) {
    if (S.chatImgs.length >= 4) { toast('Up to 4 pictures a message'); break; }
    try { S.chatImgs.push(await shrinkPic(f)); } catch (e) { toast('Could not read that picture'); }
  }
  drawImgs(); $('#cin') && $('#cin').focus();
}
function viewPic(src) {
  const v = document.createElement('div'); v.id = 'cview';
  v.innerHTML = `<img src="${src}" alt="">`;
  v.addEventListener('click', () => v.remove());
  document.body.appendChild(v);
}

/* ---------- actions ---------- */
Object.assign(ACT, {
  aitoggle: () => (AI.open ? aiClose() : aiOpen()),
  aiclose: () => aiClose(),
  cnew: () => {
    if (!AI.open) return aiOpen();
    S.chatId = null; AI.chat = null; S.chatImgs = []; drawImgs(); drawThread();
    call('ai_brief').then(b => { AI.brief = b; if (!AI.chat) drawThread(); }).catch(() => {});
    $('#cin') && $('#cin').focus();
  },
  airev: async el => {
    el.disabled = true; el.textContent = 'Writing…';
    try { await call('write_review'); } catch (e) { /* call() already said why */ }
    AI.brief = await call('ai_brief').catch(() => AI.brief);
    if (!AI.chat) drawThread();
  },
  csend: () => (S.chatJob ? call('chat_stop', S.chatJob) : chatSend()),
  cthink: el => { S.chatThink = !S.chatThink; el.classList.toggle('on', S.chatThink); toast(S.chatThink ? 'Thinks first: slower, better on hard problems' : 'Quick answers'); },
  cattach: () => $('#cfile').click(),
  cunpic: el => { S.chatImgs.splice(+el.dataset.i, 1); drawImgs(); },
  csugg: el => {
    const s = CHAT_SUGG[+el.dataset.i];
    if (!s[1]) { toast('Paste a screenshot (Ctrl V) or drop one here, then ask'); $('#cin').value = 'What is going on here, and how do I fix it?'; sizeInput(); setSend(); $('#cin').focus(); return; }
    chatSend(s[1]);
  },
  ccopy: el => {
    const c = AI.chat && AI.chat.messages.find(x => String(x.id) === el.dataset.mid);
    if (c) copyText(c.content);
  },
  ccopycode: el => copyText(el.closest('.ccode').querySelector('code').textContent),
  cretry: async () => {
    if (S.chatJob || !S.chatId) return;
    const live = $('#clive'); if (live) live.remove();
    const msgs = AI.chat ? AI.chat.messages : [];
    if (msgs.length && msgs[msgs.length - 1].role === 'assistant') { msgs.pop(); drawThread(); }
    follow(await call('chat_retry', S.chatId));
  },
  cstartai: () => startAI(),
});

const inPanel = e => AI.open && e.target && e.target.closest && e.target.closest('#aipanel');
document.addEventListener('input', e => { if (e.target.id === 'cin') { sizeInput(); setSend(); } });
document.addEventListener('change', e => { if (e.target.id === 'cfile') { addPics(e.target.files); e.target.value = ''; } });
document.addEventListener('keydown', e => {
  if (e.isComposing) return;
  if ($('#cview')) { if (e.key === 'Escape') $('#cview').remove(); return; }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') { e.preventDefault(); ACT.aitoggle(); return; }
  if (!AI.open) return;
  const mine = inPanel(e);                       // keys typed in the pop-up never reach the page (Backspace, Delete)
  if (mine) e.stopPropagation();
  if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); e.stopPropagation(); ACT.cnew(); return; }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (S.chatJob) call('chat_stop', S.chatJob); else aiClose(); return; }
  if (e.target.id === 'cin' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); chatSend(); }
}, true);
document.addEventListener('paste', e => {
  if (!inPanel(e)) return;
  const files = [...(e.clipboardData ? e.clipboardData.files : [])].filter(f => f.type.startsWith('image/'));
  if (files.length) { e.preventDefault(); addPics(files); }
});
document.addEventListener('dragover', e => {
  if (!inPanel(e) || ![...(e.dataTransfer.types || [])].includes('Files')) return;
  e.preventDefault(); $('#aipanel').classList.add('dropping');
});
document.addEventListener('dragleave', e => { if (AI.open && (e.target.id === 'aipanel' || e.target.classList?.contains('cdrop'))) $('#aipanel')?.classList.remove('dropping'); });
document.addEventListener('drop', e => {
  if (!inPanel(e)) return;
  e.preventDefault(); $('#aipanel').classList.remove('dropping');
  addPics(e.dataTransfer.files);
});
document.addEventListener('click', e => {
  const img = e.target.closest('.cpics img, .cimg img');
  if (img && img.src) viewPic(img.src);
  const sum = e.target.closest('#clive .cthink summary');
  if (sum) S.chatThinkOpen = !sum.parentElement.open;
});
aiMount();

async function copyText(text) {                     // moved here from notes.js when Notes left Deepcus
  try { await navigator.clipboard.writeText(text); }
  catch (error) {
    const box = document.createElement('textarea');
    box.style.cssText = 'position:fixed;top:0;left:-100vw'; box.value = text;
    document.body.append(box); box.select();
    try { if (!document.execCommand('copy')) throw new Error('Clipboard unavailable'); }
    catch (failure) { toast('Could not copy'); return; } finally { box.remove(); }
  }
  toast('Copied');
}
const CHAT_PLUS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';   // was NI.plus in notes.js
