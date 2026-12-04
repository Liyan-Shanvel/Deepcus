'use strict';
/* Notes (1.5): a Notion-style page. List on the left, one page on the right.
   Loaded after app.js / more.js and shares S, $, esc, call, twice, closeMenu, toast and the ACT table.
   The page is ONE contenteditable (#nbody). Every child of #nbody (or of a toggle's .tkids) is a block:
   p, h2/h3/h4 (Heading 1-3), ul, ol, div.todo, div.tog (toggle), blockquote, div.callout, div.ncode (code), hr, div.lnk.
   Around it: "/" menu, a bar over selected text, a + and ⋮⋮ handle left of each block (drag to move,
   click for the block menu), markdown as you type, and Notion's keyboard shortcuts.
   The page is written in place: a reload keeps the open page as it is and only redraws the list. */

MORE_TABS.push('notes');
Object.assign(S, { noteId: null, nq: '' });

const NOTE_SAVE_MS = 400;
const notePending = new Map();
let noteTimer, noteSave = Promise.resolve();

/* ---------- colours: Notion's palette, stored as classes ---------- */
const NOTE_COLORS = {
  gray: ['#9b9b9b', 'rgba(155,155,155,.20)'], brown: ['#ba856f', 'rgba(186,133,111,.22)'],
  orange: ['#c77d48', 'rgba(199,125,72,.22)'], yellow: ['#ca9849', 'rgba(202,152,73,.22)'],
  green: ['#529e72', 'rgba(82,158,114,.22)'], blue: ['#5e87c9', 'rgba(94,135,201,.24)'],
  purple: ['#9d68d3', 'rgba(157,104,211,.22)'], pink: ['#d15796', 'rgba(209,87,150,.22)'],
  red: ['#df5452', 'rgba(223,84,82,.22)'],
};
const NOTE_COLOR_CLS = Object.keys(NOTE_COLORS).flatMap(c => ['c-' + c, 'bg-' + c]);

/* ---------- cleaning: only what a note can hold survives (pasted or stored HTML) ---------- */
const NOTE_TAGS = new Set(['P', 'DIV', 'BR', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'FONT', 'STRIKE', 'UL', 'OL', 'LI', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'A', 'SPAN', 'CODE', 'HR']);
const NOTE_DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'IMG', 'SVG', 'VIDEO', 'AUDIO', 'LINK', 'META', 'TEMPLATE', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT']);
const NOTE_SIZES = ['1', '2', '3', '4', '5', '6', '7'];
const NOTE_PX = [11, 13, 15, 18, 22, 28, 36];
const NOTE_FONTS = ['Inter', 'Arial', 'Calibri', 'Segoe UI', 'Georgia', 'Times New Roman', 'Verdana', 'Consolas'];
const NOTE_ALIGN = ['left', 'center', 'right', 'justify'];
const NOTE_CLASSES = new Set(['todo', 'done', 'box', 'tdt', 'lnk', 'fav', 'lt', 'lu', 'ncode', 'tog', 'open', 'tarr', 'tsum', 'tkids', 'callout', 'cico', 'ctx', ...NOTE_COLOR_CLS]);
const webUrl = u => /^https?:\/\/[^\s<>"]+$/i.test(String(u || '').trim());

function rgbKey(v) {                                       // any css colour -> "r,g,b" for palette matching
  const m = String(v || '').match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (m) return m.slice(1, 4).join(',');
  const h = String(v || '').match(/^#([0-9a-f]{6})$/i);
  return h ? [0, 2, 4].map(i => parseInt(h[1].slice(i, i + 2), 16)).join(',') : '';
}
const NOTE_FG = Object.fromEntries(Object.entries(NOTE_COLORS).map(([k, [fg]]) => [rgbKey(fg), k]));
const NOTE_BG = Object.fromEntries(Object.entries(NOTE_COLORS).map(([k, [, bg]]) => [rgbKey(bg), k]));

function codeHTML(text) {
  return '<div class="ncode">' + (esc(text) || '<br>') + '</div>';
}
function cleanNode(n) {
  for (const c of [...n.childNodes]) {
    if (c.nodeType === 3) continue;
    if (c.nodeType !== 1 || NOTE_DROP.has(c.tagName)) { c.remove(); continue; }
    if (c.tagName === 'DIV' && (c.classList.contains('nclip') || c.classList.contains('ncode'))) {
      // code block (old 1.4 "copyable block" = div.nclip > pre): keep only its text, lines as <br>
      const src = c.classList.contains('nclip') ? (c.querySelector('pre')?.textContent || '').replace(/^\n/, '') : codeText(c);
      const d = document.createElement('div'); d.className = 'ncode';
      d.innerHTML = esc(src).replace(/\n/g, '<br>') + (src.endsWith('\n') || !src ? '<br>' : '');
      c.replaceWith(d); continue;
    }
    cleanNode(c);
    if (!NOTE_TAGS.has(c.tagName)) { c.replaceWith(...c.childNodes); continue; }
    const cls = [...c.classList].filter(k => NOTE_CLASSES.has(k));
    const href = c.getAttribute('href'), url = c.getAttribute('data-url');
    const align = (c.style.textAlign || c.getAttribute('align') || '').toLowerCase();
    const size = c.getAttribute('size'), face = c.getAttribute('face');
    const fg = NOTE_FG[rgbKey(c.style.color || c.getAttribute('color'))];
    const bg = NOTE_BG[rgbKey(c.style.backgroundColor)];
    const icon = c.classList.contains('cico') ? c.textContent.slice(0, 4) : '';
    for (const a of [...c.attributes]) c.removeAttribute(a.name);
    if (/^(P|DIV|H[234]|BLOCKQUOTE|LI)$/.test(c.tagName) && NOTE_ALIGN.includes(align) && align !== 'left') c.style.textAlign = align;
    if (c.tagName === 'FONT' && NOTE_SIZES.includes(size)) c.setAttribute('size', size);
    if (c.tagName === 'FONT' && NOTE_FONTS.includes(face)) c.setAttribute('face', face);
    if (fg) cls.push('c-' + fg);
    if (bg) cls.push('bg-' + bg);
    if (cls.length) c.className = [...new Set(cls)].join(' ');
    if (c.tagName === 'A') { if (webUrl(href)) c.setAttribute('href', href); else { c.replaceWith(...c.childNodes); continue; } }
    if (c.classList.contains('lnk')) {
      if (!webUrl(url)) { c.remove(); continue; }
      c.setAttribute('data-url', url); c.setAttribute('contenteditable', 'false');
    }
    if (c.classList.contains('cico')) c.textContent = icon || '💡';
    if (c.matches('.box, .tarr, .cico')) c.setAttribute('contenteditable', 'false');
    if (c.tagName === 'SPAN' && !c.attributes.length) c.replaceWith(...c.childNodes);
    else if (c.tagName === 'FONT' && !c.attributes.length) c.replaceWith(...c.childNodes);
  }
}
function cleanHTML(html) {
  const t = document.createElement('template');           // inert: nothing runs, nothing loads
  t.innerHTML = String(html || '');
  cleanNode(t.content);
  const d = document.createElement('div'); d.appendChild(t.content);
  return d.innerHTML;
}

/* ---------- list ---------- */
function noteWhen(ts) {
  const d = new Date(ts * 1000), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const days = (now - d) / 864e5;
  if (days < 6) return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  return `${d.getDate()} ${MON[d.getMonth()].slice(0, 3)}`;
}
function noteName(n) {
  if (n.title && n.title.trim()) return n.title.trim();
  const first = (n.text || '').split('\n').map(s => s.trim()).find(Boolean);
  return first || 'New note';
}
function notePreview(n) {
  const lines = (n.text || '').split('\n').map(s => s.trim()).filter(Boolean);
  if (!(n.title && n.title.trim())) lines.shift();
  return lines.join('  ') || 'No text';
}
function noteListHTML() {
  const q = S.nq.trim().toLowerCase();
  const all = (S.d.notes || []).filter(n => !q || (n.title + '\n' + n.text).toLowerCase().includes(q));
  const cur = S.d.note && S.d.note.id;
  const row = n => `<div class="nitem ${n.id === cur ? 'on' : ''}" data-act="nopen" data-id="${n.id}">
      <div class="nt">${esc(noteName(n))}</div><div class="np">${esc(notePreview(n))}</div>
      <span class="nd">${noteWhen(n.updated)}</span><button class="x" data-act="ndel" data-id="${n.id}" title="Delete">${ICON.x || '&times;'}</button></div>`;
  const pin = all.filter(n => n.pinned), rest = all.filter(n => !n.pinned);
  if (!all.length) return `<div class="nempty">${q ? 'No notes match' : 'No notes yet'}</div>`;
  return (pin.length ? `<div class="cap">Pinned</div>${pin.map(row).join('')}` : '')
    + (rest.length ? `<div class="cap">${pin.length ? 'Notes' : ''}</div>${rest.map(row).join('')}` : '');
}

/* ---------- block types (the "/" menu, Turn into, Ctrl+Alt+digit) ---------- */
const SV = p => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const NB = [   // key, name, icon, search words, shortcut
  ['p', 'Text', '<b class="nbi">Aa</b>', 'text paragraph plain normal', 'Ctrl+Alt+0'],
  ['h2', 'Heading 1', '<b class="nbi">H1</b>', 'heading h1 title big #', 'Ctrl+Alt+1'],
  ['h3', 'Heading 2', '<b class="nbi">H2</b>', 'heading h2 subtitle ##', 'Ctrl+Alt+2'],
  ['h4', 'Heading 3', '<b class="nbi">H3</b>', 'heading h3 ###', 'Ctrl+Alt+3'],
  ['todo', 'To-do list', SV('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'), 'todo to-do checkbox check task [] list', 'Ctrl+Alt+4'],
  ['ul', 'Bulleted list', SV('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4" cy="6" r="1" fill="currentColor"/><circle cx="4" cy="12" r="1" fill="currentColor"/><circle cx="4" cy="18" r="1" fill="currentColor"/>'), 'bulleted bullet list ul - unordered', 'Ctrl+Alt+5'],
  ['ol', 'Numbered list', SV('<path d="M10 6h10M10 12h10M10 18h10M4 4v4M3.5 14h2l-2 3h2"/>'), 'numbered number list ol 1. ordered', 'Ctrl+Alt+6'],
  ['tog', 'Toggle list', SV('<path d="m9 6 6 6-6 6"/>'), 'toggle collapse fold details dropdown >', 'Ctrl+Alt+7'],
  ['ncode', 'Code', SV('<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/>'), 'code block snippet terminal copy ``` email', 'Ctrl+Alt+8'],
  ['blockquote', 'Quote', SV('<path d="M5 6v12M10 8h9M10 12h9M10 16h6"/>'), 'quote blockquote citation "', 'Ctrl+Alt+9'],
  ['callout', 'Callout', SV('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 10h8M8 14h5"/>'), 'callout note box tip info highlight', ''],
  ['hr', 'Divider', SV('<path d="M4 12h16"/>'), 'divider line separator hr ---', ''],
];
const NBK = Object.fromEntries(NB.map(b => [b[0], b]));

const NI = {
  search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  plus: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  grip: '<svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor"><circle cx="3" cy="3" r="1.4"/><circle cx="9" cy="3" r="1.4"/><circle cx="3" cy="8" r="1.4"/><circle cx="9" cy="8" r="1.4"/><circle cx="3" cy="13" r="1.4"/><circle cx="9" cy="13" r="1.4"/></svg>',
  chev: '<svg width="10" height="10" viewBox="0 0 10 10"><path d="M2.5 4l2.5 2.5L7.5 4" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  link: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2m2 5a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2"/></svg>',
  copy: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  spark: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>',
  tee: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 5h14M12 5v14"/></svg>',
  right: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  more: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>',
  trash: SV('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>'),
  dup: SV('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  up: SV('<path d="M12 19V5M6 11l6-6 6 6"/>'), down: SV('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  turn: SV('<path d="M4 7h13l-3-3M20 17H7l3 3"/>'), color: SV('<path d="M6 20 12 4l6 16M8.5 14h7"/>'),
};

/* ---------- the shell ---------- */
function nbtn(act, label, key, inner, extra = '') {
  return `<button type="button" data-act="nfmt" data-v="${act}" title="${esc(label + (key ? '  ' + key : ''))}" aria-label="${esc(label)}"${extra}>${inner}</button>`;
}
const NOTE_INLINE = [   // the formatting buttons in both bars
  ['b', 'Bold', 'Ctrl+B', '<b>B</b>'], ['i', 'Italic', 'Ctrl+I', '<i>i</i>'], ['u', 'Underline', 'Ctrl+U', '<u>U</u>'],
  ['strike', 'Strikethrough', 'Ctrl+Shift+S', '<s>S</s>'], ['code', 'Inline code', 'Ctrl+E', '<span class="ncodei">&lt;/&gt;</span>'],
];
function inlineBtns() { return NOTE_INLINE.map(([k, l, s, i]) => nbtn(k, l, s, i, ' aria-pressed="false"')).join(''); }
function noteMeta(n) {
  return `Edited ${noteWhen(n.updated)}${n.pinned ? ' &middot; Pinned' : ''}`;
}
function notePage() {
  return S.d.settings?.note_page || { font: 'sans', small: false, wide: false };
}
function notesShell() {
  const n = S.d.note, pg = notePage();
  return `<div class="notes">
    <section class="nlist">
      <label class="nsearch">${NI.search}<input id="nq" placeholder="Search notes" autocomplete="off" spellcheck="false" value="${esc(S.nq)}"></label>
      <button class="nnew" data-act="nnew">${ICON.plus} New note <kbd>Ctrl N</kbd></button>
      <div class="nitems" id="nitems">${noteListHTML()}</div>
    </section>
    <section class="ned">${n ? `
      <div class="nbar" id="ntop" role="toolbar" aria-label="Formatting">
        ${nbtn('turn', 'Turn into', 'Ctrl+/', '<span id="nturnlbl">Text</span>' + NI.chev, ' class="nwide"')}
        <select id="nfont" aria-label="Font" title="Font">${NOTE_FONTS.map(f => `<option>${f}</option>`).join('')}</select>
        <span class="nsep"></span>
        ${nbtn('smaller', 'Smaller text', 'Ctrl+Shift+,', '−')}<span id="nsize" class="nsize" title="Text size">15</span>${nbtn('larger', 'Bigger text', 'Ctrl+Shift+.', '+')}
        <span class="nsep"></span>
        ${inlineBtns()}
        ${nbtn('link', 'Link', 'Ctrl+K', NI.link)}
        ${nbtn('color', 'Colour', 'Ctrl+Shift+H', '<span class="ncolA">A</span>' + NI.chev, ' class="nwide"')}
        <span class="nsep"></span>
        ${nbtn('fix', 'Fix spacing' + (S.d.note_spacing_ai ? ' (AI)' : ''), 'Ctrl+Alt+M', NI.spark + '<span>Fix spacing</span>', ' class="nwide"')}
        <span class="nsaved" id="nsaved" role="status">Saved</span>
        ${nbtn('page', 'Page options and shortcuts', '', NI.more)}
      </div>
      <div class="npage ${pg.wide ? 'wide' : ''} ${pg.small ? 'small' : ''} f-${pg.font}" id="npage">
        <div class="ninner">
          <input id="ntitle" class="ntitle" placeholder="Untitled" maxlength="200" autocomplete="off" spellcheck="false" value="${esc(n.title)}">
          <div class="nmeta" id="nmeta">${noteMeta(n)}</div>
          <div id="nbody" class="nbody" contenteditable="true" spellcheck="true" role="textbox" aria-label="Note body" aria-multiline="true"></div>
          <div class="ntail" id="ntail"></div>
        </div>
        <div class="ngut" id="ngut" hidden>
          <button type="button" id="ngadd" title="Click to add a block below&#10;Alt+click to add a block above">${NI.plus}</button>
          <button type="button" id="ngrip" title="Drag to move&#10;Click to open menu">${NI.grip}</button>
        </div>
        <div class="ndrop" id="ndrop" hidden></div>
      </div>
      <div id="nfloat" class="nbar nfloat" role="toolbar" aria-label="Selection formatting" hidden>
        ${nbtn('turn', 'Turn into', 'Ctrl+/', NI.tee + '<span id="nturnlbl2">Text</span>' + NI.right, ' class="nfrow"')}
        <div class="nfgrid">
          ${nbtn('color', 'Colour', 'Ctrl+Shift+H', '<span class="nfA">A</span>')}
          ${['b', 'i', 'u'].map(k => { const [, l, s, i] = NOTE_INLINE.find(x => x[0] === k); return nbtn(k, l, s, i, ' aria-pressed="false"'); }).join('')}
          ${nbtn('clear', 'Clear formatting', 'Ctrl+\\', 'T<sub>x</sub>')}
          ${nbtn('link', 'Link', 'Ctrl+K', NI.link)}
          ${['strike', 'code'].map(k => { const [, l, s, i] = NOTE_INLINE.find(x => x[0] === k); return nbtn(k, l, s, i, ' aria-pressed="false"'); }).join('')}
          ${nbtn('smaller', 'Smaller text', 'Ctrl+Shift+,', '−')}${nbtn('larger', 'Bigger text', 'Ctrl+Shift+.', '+')}
        </div>
        ${nbtn('fix', 'Fix spacing' + (S.d.note_spacing_ai ? ' (AI)' : ''), 'Ctrl+Alt+M', NI.spark + '<span>Fix spacing</span>', ' class="nfrow nfline"')}
      </div>
      <div id="npop" class="npop" hidden></div>
      <dialog class="nlink" id="nlink" aria-labelledby="nlinklabel">
        <form id="nlinkform">
          <label id="nlinklabel" for="nlinkurl">Link address</label>
          <input id="nlinkurl" type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://example.com" required>
          <div class="nlink-actions"><button type="button" id="nunlink" hidden>Remove link</button><button type="button" id="nlinkcancel">Cancel</button><button type="submit" class="tbtn">Apply</button></div>
        </form>
      </dialog>` : `<div class="nblank"><b>Notes</b><span>Links, call prep, anything you want to keep.</span><button class="tbtn" data-act="nnew">New note</button></div>`}
    </section></div>`;
}
function notesRender(m) {
  const n = S.d.note, same = $('#nbody') && n && m.dataset.nid === String(n.id);
  if (same) {                                   // a reload: leave the page alone, redraw the list
    $('#nitems').innerHTML = noteListHTML();
    $('#nmeta').innerHTML = noteMeta(n);
    return;
  }
  noteRange = null; nClosePop();
  m.innerHTML = notesShell();
  m.dataset.nid = n ? String(n.id) : '';
  S.noteId = n ? n.id : null;
  if (n) {
    const pending = notePending.get(n.id);
    $('#ntitle').value = pending?.title ?? n.title;
    $('#nbody').innerHTML = cleanHTML(pending?.body ?? n.body) || '<p><br></p>';
    hydrateNote($('#nbody'));
    $('#nsaved').textContent = pending ? 'Not saved' : 'Saved';
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* old engine */ }
    if (S.nfocus) { const f = S.nfocus; S.nfocus = null; (f === 'title' ? $('#ntitle') : $('#nbody')).focus(); }
  }
}

/* ---------- saving: what to save is read the moment you type, so leaving the tab never loses it ---------- */
function codeText(el) {                                 // a code block's text, lines from <br> and blocks
  let out = '';
  const walk = n => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) out += c.data;
      else if (c.tagName === 'BR') out += '\n';
      else if (c.nodeType === 1 && c.tagName !== 'BUTTON' && !c.classList.contains('ncbar')) {
        const block = /^(DIV|P)$/.test(c.tagName);
        if (block && out && !out.endsWith('\n')) out += '\n';
        walk(c);
      }
    }
  };
  walk(el);
  return out.replace(/\u00a0/g, ' ').replace(/\n$/, '');
}
function noteText(body) {
  const copy = body.cloneNode(true);
  for (const card of copy.querySelectorAll('.lnk')) card.textContent = card.querySelector('.lt')?.textContent || card.dataset.url;
  for (const x of copy.querySelectorAll('.ncbar, .tarr, .cico')) x.remove();
  for (const code of copy.querySelectorAll('.ncode')) code.textContent = codeText(code);
  for (const br of copy.querySelectorAll('br')) br.replaceWith('\n');
  for (const block of copy.querySelectorAll('p, div, h2, h3, h4, blockquote, li, ul, ol, hr')) block.after('\n');
  return copy.textContent.replace(/\u00a0/g, ' ').replace(/\u200b/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

function noteChanged() {
  const n = S.d && S.d.note; if (!n || !$('#nbody')) return;
  const title = $('#ntitle').value, body = $('#nbody');
  const fields = { title, body: cleanHTML(body.innerHTML), text: noteText(body) };
  notePending.set(n.id, fields);
  const L = (S.d.notes || []).find(x => x.id === n.id);
  if (L) { L.title = title; L.text = fields.text; L.updated = Date.now() / 1000; }
  n.updated = Date.now() / 1000;
  $('#nsaved').textContent = 'Saving';
  clearTimeout(noteTimer); noteTimer = setTimeout(noteFlush, NOTE_SAVE_MS);
  clearTimeout(noteChanged.list); noteChanged.list = setTimeout(() => { if ($('#nitems')) $('#nitems').innerHTML = noteListHTML(); }, 250);
}
function noteFlush() {
  clearTimeout(noteTimer);
  noteSave = noteSave.then(async () => {
    for (const [id, fields] of [...notePending]) {
      if (notePending.get(id) !== fields) continue;
      try {
        await call('save_note', id, fields);
        if (notePending.get(id) !== fields) continue;
        notePending.delete(id);
        if (S.noteId === id && $('#nsaved')) $('#nsaved').textContent = 'Saved';
      } catch (e) {
        if (notePending.get(id) === fields && S.noteId === id && $('#nsaved')) $('#nsaved').textContent = 'Not saved';
      }
    }
  });
  return noteSave;
}
async function noteLeave() {                           // before opening another note: save, drop an empty one
  await noteFlush();
  const n = S.d && S.d.note;
  if (n && !notePending.has(n.id) && $('#nbody') && !$('#ntitle').value.trim() && !noteText($('#nbody'))) {
    await call('delete_note', n.id).catch(() => {});
  }
}

/* ---------- blocks: find them, make them, turn one into another ---------- */
const isHolder = el => el && (el.id === 'nbody' || el.classList?.contains('tkids'));
function blockOf(node) {                               // the block holding a node: a child of #nbody or of a toggle's .tkids
  while (node && !isHolder(node.parentNode)) { if (node.id === 'nbody') return null; node = node.parentNode; }
  return node && node.nodeType === 1 ? node : null;
}
function caretBlock() {
  const body = $('#nbody'), s = getSelection();
  if (!body || !s.rangeCount || !body.contains(s.anchorNode)) return null;
  wrapLoose(body);
  return blockOf(s.anchorNode);
}
function allBlocks() {
  const out = [];
  const walk = holder => { for (const b of holder.children) { out.push(b); if (b.classList.contains('tog') && b.classList.contains('open')) walk(b.querySelector(':scope > .tkids')); } };
  if ($('#nbody')) walk($('#nbody'));
  return out;
}
function blockKind(b) {
  if (!b || b.nodeType !== 1) return 'p';
  const t = b.tagName;
  if (/^(H2|H3|H4|UL|OL|BLOCKQUOTE|HR)$/.test(t)) return t.toLowerCase();
  for (const k of ['todo', 'tog', 'ncode', 'callout', 'lnk']) if (b.classList.contains(k)) return k;
  return 'p';
}
function editPart(b) {                                 // where the words of a block live
  return b.querySelector(':scope > .tdt, :scope > .tsum, :scope > .ctx') || b;
}
function placeCaret(el, atEnd = true) {
  const r = document.createRange(); r.selectNodeContents(el); r.collapse(!atEnd);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
function wrapLoose(body) {                               // bare text typed straight into the page gets a <p>
  const s = getSelection(); const n = s.anchorNode;
  if (n && n.nodeType === 3 && isHolder(n.parentNode)) {
    const off = s.anchorOffset;
    const p = document.createElement('p'); n.replaceWith(p); p.appendChild(n);
    const r = document.createRange(); r.setStart(n, Math.min(off, n.length)); r.collapse(true);
    s.removeAllRanges(); s.addRange(r);
  }
}
function nEl(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function makeBlock(kind, inner = '') {
  const w = inner || '<br>';
  switch (kind) {
    case 'h2': case 'h3': case 'h4': case 'blockquote': return nEl(`<${kind}>${w}</${kind}>`);
    case 'ul': case 'ol': return nEl(`<${kind}><li>${w}</li></${kind}>`);
    case 'todo': return nEl(`<div class="todo"><span class="box" contenteditable="false"></span><span class="tdt">${w}</span></div>`);
    case 'tog': return nEl(`<div class="tog open"><span class="tarr" contenteditable="false"></span><div class="tsum">${w}</div><div class="tkids"><p><br></p></div></div>`);
    case 'callout': return nEl(`<div class="callout"><span class="cico" contenteditable="false">💡</span><div class="ctx">${w}</div></div>`);
    case 'ncode': { const d = nEl('<div class="ncode"></div>'); d.innerHTML = inner || '<br>'; return d; }
    case 'hr': return nEl('<hr>');
    default: return nEl(`<p>${w}</p>`);
  }
}
function blockInner(b) {                               // the inline HTML of a block (lists: every item, joined by <br>)
  const k = blockKind(b);
  if (k === 'ul' || k === 'ol') return [...b.children].map(li => li.innerHTML).join('<br>');
  if (k === 'ncode') return esc(codeText(b)).replace(/\n/g, '<br>');
  if (k === 'hr' || k === 'lnk') return '';
  const part = editPart(b);
  return /^\s*(<br>)?\s*$/.test(part.innerHTML) ? '' : part.innerHTML;
}
function turnInto(b, kind) {
  if (!b) return;
  const from = blockKind(b);
  if (from === 'lnk' || (from === kind && kind !== 'p')) return focusBlock(b);
  let inner = blockInner(b);
  if (kind === 'ncode') inner = esc(noteText(editPart(b))).replace(/\n/g, '<br>');
  else if (from === 'ncode') inner = esc(codeText(b)).replace(/\n/g, '<br>');
  let nb;
  if ((kind === 'ul' || kind === 'ol') && (from === 'ul' || from === 'ol')) {
    nb = document.createElement(kind); nb.append(...b.children);
  } else if ((kind === 'ul' || kind === 'ol' || kind === 'todo') && inner.includes('<br>') && kind !== 'ncode') {
    // several lines become several items
    const lines = inner.split('<br>').filter(x => x.trim());
    if (kind === 'todo') { const rows = lines.map(l => makeBlock('todo', l)); b.replaceWith(...rows); noteChanged(); return focusBlock(rows[rows.length - 1]); }
    nb = document.createElement(kind); nb.innerHTML = lines.map(l => `<li>${l}</li>`).join('');
  } else nb = makeBlock(kind, inner);
  if (from === 'tog') {                                // a toggle's children stay, just below it
    const kids = b.querySelector(':scope > .tkids');
    if (kids && kind !== 'tog') b.after(...[...kids.children].filter(k => noteText(k) || k.tagName === 'HR'));
    else if (kids && kind === 'tog') nb.querySelector('.tkids').replaceWith(kids);
  }
  if (['todo', 'callout', 'tog', 'p', 'h2', 'h3', 'h4', 'blockquote'].includes(kind) && b.style.textAlign) nb.style.textAlign = b.style.textAlign;
  for (const c of b.classList) if (c.startsWith('c-') || c.startsWith('bg-')) nb.classList.add(c);
  b.replaceWith(nb);
  if (kind === 'hr') { const p = makeBlock('p'); nb.after(p); placeCaret(p); }
  else focusBlock(nb);
  if (kind === 'ncode') hydrateNote($('#nbody'));
  noteChanged();
  return nb;
}
function focusBlock(b, atEnd = true) {
  if (!b) return;
  $('#nbody').focus();
  const k = blockKind(b);
  if (k === 'ul' || k === 'ol') return placeCaret(atEnd ? b.lastElementChild : b.firstElementChild, atEnd);
  if (k === 'hr' || k === 'lnk') { const n = b.nextElementSibling || b.after(makeBlock('p')) || b.nextElementSibling; return placeCaret(n, false); }
  placeCaret(editPart(b), atEnd);
}
function insertBlockAfter(b, kind, above = false) {
  const nb = makeBlock(kind);
  if (!b) $('#nbody').append(nb);
  else if (above) b.before(nb); else b.after(nb);
  if (kind === 'hr') { const p = makeBlock('p'); nb.after(p); placeCaret(p); }
  else focusBlock(nb);
  noteChanged();
  return nb;
}
function emptyBlock(b) { return !noteText(editPart(b)) && !b.querySelector?.('hr, .lnk'); }

/* ---------- popovers: the "/" menu, Turn into, colours, block menu, page menu ---------- */
let pop = null;   // { items, sel, onPick, filter, slash }
function nClosePop() {
  const p = $('#npop'); if (p) { p.hidden = true; p.innerHTML = ''; }
  pop = null;
}
function nOpenPop(items, rect, onPick, opts = {}) {
  const p = $('#npop'); if (!p) return;
  pop = { all: items, items, sel: Math.max(0, items.findIndex(i => !i.head && !i.off)), onPick, ...opts };
  drawPop();
  p.hidden = false;
  const w = p.offsetWidth, h = p.offsetHeight;
  let x = rect.left, y = rect.bottom + 6;
  if (y + h > innerHeight - 8) y = Math.max(8, rect.top - h - 6);
  p.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px';
  p.style.top = y + 'px';
}
function drawPop() {
  const p = $('#npop'); if (!p || !pop) return;
  if (!pop.items.some(i => !i.head)) { p.innerHTML = '<div class="npnone">No results</div>'; return; }
  p.innerHTML = (pop.title ? `<div class="nphead">${esc(pop.title + (pop.q ? ': ' + pop.q : ''))}</div>` : '') + pop.items.map((it, i) => it.head
    ? `<div class="nphead">${esc(it.head)}</div>`
    : `<button type="button" class="npit ${i === pop.sel ? 'on' : ''} ${it.cur ? 'cur' : ''}" data-i="${i}">
        <span class="npic">${it.icon || ''}</span><span class="npname">${esc(it.name)}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span>
        ${it.key ? `<kbd>${esc(it.key)}</kbd>` : ''}${it.cur ? '<span class="npcheck">✓</span>' : ''}</button>`).join('');
  p.querySelector('.npit.on')?.scrollIntoView({ block: 'nearest' });
}
function popMove(d) {
  if (!pop) return;
  const idx = pop.items.map((it, i) => it.head ? -1 : i).filter(i => i >= 0);
  if (!idx.length) return;
  const at = idx.indexOf(pop.sel);
  pop.sel = idx[(at + d + idx.length) % idx.length];
  drawPop();
}
function popPick(i = pop?.sel) {
  if (!pop) return;
  const it = pop.items[i]; if (!it || it.head) return;
  const slash = pop.slash ? { ...pop.slash, q: slashQuery() || '' } : null;
  const fn = pop.onPick; nClosePop(); fn(it, slash);
}
function filterItems(items, q) {
  q = q.trim().toLowerCase();
  if (!q) return items;
  const words = q.split(/\s+/);
  return items.filter(it => !it.head && words.every(w => (it.name + ' ' + (it.words || '')).toLowerCase().includes(w)));
}
function caretRect() {
  const s = getSelection(); if (!s.rangeCount) return null;
  const r = s.getRangeAt(0).cloneRange();
  let rect = r.getClientRects()[0];
  if (!rect) { const b = blockOf(r.startContainer); rect = (b ? editPart(b) : $('#nbody')).getBoundingClientRect(); }
  return rect;
}
function blockItems(cur) {
  return NB.map(([k, name, icon, words, key]) => ({ k, name, icon, words, key, cur: cur === k }));
}

/* "/" menu: typing / opens it, more letters filter it, Enter picks, Esc closes */
function openSlash() {
  const s = getSelection(); if (!s.rangeCount) return;
  const r = s.getRangeAt(0);
  if (r.startContainer.nodeType !== 3) return;
  const node = r.startContainer, at = r.startOffset - 1;
  if (node.data[at] !== '/') return;
  const before = node.data.slice(0, at);
  if (before && !/\s$/.test(before)) return;          // "a/b" is a path, not a command
  if (blockOf(node) && blockKind(blockOf(node)) === 'ncode') return;
  nOpenPop([{ head: 'Basic blocks' }, ...blockItems(), { head: 'Actions' },
    { k: '_fix', name: 'Fix spacing', icon: NI.spark, words: 'fix spacing clean ai format terminal tidy', key: 'Ctrl+Alt+M' },
    { k: '_pastecode', name: 'Paste as code block', icon: NI.copy, words: 'paste clipboard code block copyable', key: 'Ctrl+Alt+V' }],
  caretRect(), slashPick, { slash: { node, at } });
  pop.all = pop.items;
}
function slashQuery() {
  if (!pop?.slash) return null;
  const { node, at } = pop.slash, s = getSelection();
  if (!node.isConnected || node.data[at] !== '/' || !s.rangeCount) return null;
  const r = s.getRangeAt(0);
  if (r.startContainer !== node || r.startOffset <= at) return null;
  return node.data.slice(at + 1, r.startOffset);
}
function slashUpdate() {
  const q = slashQuery();
  if (q === null || q.length > 24 || /\s{2}/.test(q)) return nClosePop();
  pop.items = filterItems(pop.all, q);
  if (!pop.items.length && q.endsWith(' ')) return nClosePop();
  pop.sel = Math.max(0, pop.items.findIndex(i => !i.head));
  drawPop();
}
function slashPick(it, slash) {
  const { node, at, q } = slash || {};
  if (node?.isConnected) {                             // remove the "/word" that was typed
    const r = document.createRange(); r.setStart(node, at); r.setEnd(node, Math.min(node.length, at + 1 + (q || '').length));
    r.deleteContents(); const s = getSelection(); s.removeAllRanges(); r.collapse(true); s.addRange(r);
  }
  const b = caretBlock();
  if (it.k === '_fix') return fixSpacing();
  if (it.k === '_pastecode') return pasteAsCode();
  if (!b) return insertBlockAfter(null, it.k);
  if (emptyBlock(b) && blockKind(b) !== 'ncode') turnInto(b, it.k);
  else insertBlockAfter(b, it.k);
}

/* Turn into / colour / block menu / page menu */
function turnMenu(b, rect) {
  if (!b) return;
  nOpenPop(blockItems(blockKind(b)), rect, it => { turnInto(b, it.k); }, { title: 'Turn into', filterable: true });
}
let lastColor = { kind: 'fg', name: 'yellow' };
function colorItems() {
  const sw = (c, bg) => `<span class="nsw ${bg ? 'bg' : ''}" style="${bg ? 'background:' + c : 'color:' + c}">A</span>`;
  return [{ head: 'Text colour' }, { k: 'fg:', name: 'Default', icon: sw('rgba(255,255,255,.88)') },
    ...Object.entries(NOTE_COLORS).map(([k, [fg]]) => ({ k: 'fg:' + k, name: k[0].toUpperCase() + k.slice(1), icon: sw(fg) })),
    { head: 'Background' }, { k: 'bg:', name: 'Default background', icon: sw('transparent', 1) },
    ...Object.entries(NOTE_COLORS).map(([k, [, bg]]) => ({ k: 'bg:' + k, name: k[0].toUpperCase() + k.slice(1) + ' background', icon: sw(bg, 1) }))];
}
function colorMenu(rect, block) {
  nOpenPop(colorItems(), rect, it => {
    const [kind, name] = it.k.split(':');
    if (block) colorBlock(block, kind, name);
    else { lastColor = { kind, name }; colorText(kind, name); }
  }, { title: block ? 'Block colour' : 'Colour', filterable: true });
}
function colorText(kind, name) {
  if (!restoreNoteRange() || getSelection().isCollapsed) return;
  document.execCommand('styleWithCSS', false, true);
  if (kind === 'fg') document.execCommand('foreColor', false, name ? NOTE_COLORS[name][0] : 'rgb(235,235,235)');
  else document.execCommand('hiliteColor', false, name ? NOTE_COLORS[name][1] : 'transparent');
  document.execCommand('styleWithCSS', false, false);
  noteChanged(); noteToolbar();
}
function colorBlock(b, kind, name) {
  for (const c of [...b.classList]) if (c.startsWith(kind === 'fg' ? 'c-' : 'bg-')) b.classList.remove(c);
  if (name) b.classList.add((kind === 'fg' ? 'c-' : 'bg-') + name);
  noteChanged();
}
function blockMenu(b, rect) {
  if (!b) return;
  const items = [
    { k: 'turn', name: 'Turn into', icon: NI.turn, key: 'Ctrl+/' },
    { k: 'color', name: 'Colour', icon: NI.color },
    { k: 'dup', name: 'Duplicate', icon: NI.dup, key: 'Ctrl+D' },
    { k: 'up', name: 'Move up', icon: NI.up, key: 'Ctrl+Shift+↑' },
    { k: 'down', name: 'Move down', icon: NI.down, key: 'Ctrl+Shift+↓' },
    { k: 'copy', name: 'Copy text', icon: NI.copy },
    { k: 'fix', name: 'Fix spacing', icon: NI.spark, key: 'Ctrl+Alt+M' },
    { k: 'del', name: 'Delete', icon: NI.trash, key: 'Del' },
  ];
  nOpenPop(items, rect, it => {
    if (it.k === 'turn') turnMenu(b, rect);
    else if (it.k === 'color') colorMenu(rect, b);
    else if (it.k === 'dup') dupBlock(b);
    else if (it.k === 'up' || it.k === 'down') moveBlock(b, it.k === 'up' ? -1 : 1);
    else if (it.k === 'copy') copyText(blockKind(b) === 'ncode' ? codeText(b) : noteText(b));
    else if (it.k === 'fix') { selectBlock(b); fixSpacing(); }
    else if (it.k === 'del') delBlock(b);
  }, { title: NBK[blockKind(b)]?.[1] || 'Block' });
}
function pageMenu(rect) {
  const pg = notePage();
  nOpenPop([{ head: 'Font' },
    { k: 'f:sans', name: 'Default', icon: '<b class="nbi">Ag</b>', cur: pg.font === 'sans' },
    { k: 'f:serif', name: 'Serif', icon: '<b class="nbi" style="font-family:Georgia">Ag</b>', cur: pg.font === 'serif' },
    { k: 'f:mono', name: 'Mono', icon: '<b class="nbi" style="font-family:Consolas">Ag</b>', cur: pg.font === 'mono' },
    { head: 'Page' },
    { k: 'small', name: 'Small text', icon: '<b class="nbi">a</b>', cur: pg.small },
    { k: 'wide', name: 'Full width', icon: SV('<path d="M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3"/>'), cur: pg.wide },
    { head: 'Help' },
    { k: 'keys', name: 'Keyboard shortcuts', icon: '<b class="nbi">⌨</b>', key: 'Ctrl+Shift+/' },
  ], rect, async it => {
    if (it.k === 'keys') return showKeys();
    const next = { ...pg };
    if (it.k.startsWith('f:')) next.font = it.k.slice(2); else next[it.k] = !pg[it.k];
    S.d.settings = await call('set_setting', 'note_page', next);
    const p = $('#npage'); p.classList.toggle('wide', next.wide); p.classList.toggle('small', next.small);
    p.classList.remove('f-sans', 'f-serif', 'f-mono'); p.classList.add('f-' + next.font);
  });
}
const NOTE_KEYS = [
  ['Text', ''], ['Bold / Italic / Underline', 'Ctrl+B / I / U'], ['Strikethrough', 'Ctrl+Shift+S'], ['Inline code', 'Ctrl+E'],
  ['Link', 'Ctrl+K'], ['Last colour again', 'Ctrl+Shift+H'], ['Bigger / smaller text', 'Ctrl+Shift+. / ,'], ['Fix spacing', 'Ctrl+Alt+M'],
  ['Paste as code block', 'Ctrl+Alt+V'], ['Blocks', ''], ['Block menu  ( / )', 'type /'], ['Turn into', 'Ctrl+/'],
  ['Text, Heading 1-3', 'Ctrl+Alt+0 … 3'], ['To-do, bullets, numbers', 'Ctrl+Alt+4 / 5 / 6'], ['Toggle, code, quote', 'Ctrl+Alt+7 / 8 / 9'],
  ['Tick a to-do / open a toggle', 'Ctrl+Enter'], ['Duplicate block', 'Ctrl+D'], ['Move block', 'Ctrl+Shift+↑ / ↓'],
  ['Indent / outdent', 'Tab / Shift+Tab'], ['New line in a block', 'Shift+Enter'], ['Markdown', ''],
  ['# ## ###', 'headings'], ['- or *', 'bullets'], ['1.', 'numbers'], ['[]', 'to-do'], ['>', 'toggle'], ['"', 'quote'],
  ['```', 'code block'], ['---', 'divider'], ['**bold**  *italic*  `code`  ~strike~', 'inline'],
];
function showKeys() {
  const m = $('#nkeys') || document.body.appendChild(nEl('<dialog class="nlink nkeys" id="nkeys"></dialog>'));
  m.innerHTML = '<b>Keyboard shortcuts</b><div class="nkgrid">' + NOTE_KEYS.map(([a, b]) => b === ''
    ? `<div class="nkh">${esc(a)}</div>` : `<span>${esc(a)}</span><kbd>${esc(b)}</kbd>`).join('') +
    '</div><div class="nlink-actions"><button type="button" class="tbtn" onclick="this.closest(\'dialog\').close()">Done</button></div>';
  m.showModal();
}

/* ---------- block actions ---------- */
function selectBlock(b) {
  const r = document.createRange(); r.selectNodeContents(blockKind(b) === 'ncode' ? b : editPart(b));
  const s = getSelection(); s.removeAllRanges(); s.addRange(r); noteRange = r.cloneRange();
}
function dupBlock(b) {
  const c = b.cloneNode(true); b.after(c); focusBlock(c); noteChanged();
}
function moveBlock(b, d) {
  const sib = d < 0 ? b.previousElementSibling : b.nextElementSibling;
  if (!sib) return;
  const s = getSelection(), r = s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
  if (d < 0) sib.before(b); else sib.after(b);
  if (r) { s.removeAllRanges(); s.addRange(r); }
  noteChanged(); placeGutter(b);
}
function delBlock(b) {
  const next = b.nextElementSibling || b.previousElementSibling;
  const holder = b.parentNode;
  b.remove();
  if (!holder.children.length) holder.append(makeBlock('p'));
  focusBlock(next && next.isConnected ? next : holder.lastElementChild, !b.nextElementSibling);
  hideGutter(); noteChanged();
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch (error) {
    const box = document.createElement('textarea');
    box.className = 'nclipboard-fallback'; box.value = text;
    document.body.append(box); box.select();
    try { if (!document.execCommand('copy')) throw new Error('Clipboard unavailable'); }
    catch (failure) { toast('Could not copy'); return; } finally { box.remove(); }
  }
  toast('Copied');
}
function hydrateNote(body) {                         // the copy button on every code block (never saved)
  for (const c of body.querySelectorAll('.ncode')) {
    if (c.querySelector(':scope > .ncbar')) continue;
    c.insertAdjacentHTML('afterbegin', `<span class="ncbar" contenteditable="false"><button type="button" data-act="ncodefix" title="Fix spacing">${NI.spark}</button><button type="button" data-act="ncopy" title="Copy">${NI.copy}<span>Copy</span></button></span>`);
  }
  for (const t of body.querySelectorAll('.tog')) {
    if (!t.querySelector(':scope > .tkids')) t.append(nEl('<div class="tkids"><p><br></p></div>'));
  }
}

/* ---------- the gutter: + and ⋮⋮ left of the block under the mouse; drag ⋮⋮ to move ---------- */
let gutBlock = null, drag = null;
function hideGutter() { const g = $('#ngut'); if (g) g.hidden = true; gutBlock = null; }
function placeGutter(b) {
  const g = $('#ngut'), page = $('#npage');
  if (!g || !b || !b.isConnected) return hideGutter();
  gutBlock = b;
  const pr = page.getBoundingClientRect(), br = b.getBoundingClientRect();
  const lh = blockKind(b) === 'hr' ? br.height : Math.min(br.height, parseFloat(getComputedStyle(editPart(b)).lineHeight) || 24);
  g.hidden = false;
  g.style.top = (br.top - pr.top + page.scrollTop + lh / 2 - 12) + 'px';
  g.style.left = (br.left - pr.left + page.scrollLeft - 50) + 'px';
}
function blockAtY(y) {
  let best = null;
  for (const b of allBlocks()) {
    const r = b.getBoundingClientRect();
    if (y >= r.top - 3 && y <= r.bottom + 3) best = b;   // the last hit is the deepest (toggle children come after it)
  }
  return best;
}
function dropTarget(y) {                             // the gap nearest to the mouse, among top-level blocks
  const blocks = [...$('#nbody').children].filter(b => b !== drag.b);
  let best = { before: blocks[0] || null, y: blocks[0]?.getBoundingClientRect().top ?? 0 };
  for (const b of blocks) {
    const r = b.getBoundingClientRect();
    if (y > r.top + r.height / 2) best = { after: b, y: r.bottom };
  }
  return best;
}

/* ---------- selection bar + top bar state ---------- */
let noteRange;
function noteToolbar() {
  const body = $('#nbody'), s = getSelection();
  if (!body || !s.rangeCount || !body.contains(s.getRangeAt(0).commonAncestorContainer)) {
    if (!document.activeElement?.closest?.('.nbar, .npop')) hideNoteFloat();
    return;
  }
  noteRange = s.getRangeAt(0).cloneRange();
  const b = blockOf(s.anchorNode), name = NBK[blockKind(b)]?.[1] || 'Text';
  for (const id of ['#nturnlbl', '#nturnlbl2']) if ($(id)) $(id).textContent = name;
  const face = String(document.queryCommandValue('fontName')).replace(/['"]/g, '').split(',')[0].trim();
  $('#nfont').value = NOTE_FONTS.find(f => f.toLowerCase() === face.toLowerCase()) || 'Inter';
  const node = s.anchorNode?.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode;
  if (node && $('#nsize')) $('#nsize').textContent = Math.round(parseFloat(getComputedStyle(node).fontSize));
  const st = { b: 'bold', i: 'italic', u: 'underline', strike: 'strikeThrough' };
  for (const [k] of NOTE_INLINE) {
    const on = k === 'code' ? !!inlineCode() : document.queryCommandState(st[k]);
    for (const btn of document.querySelectorAll(`.nbar [data-v="${k}"]`)) btn.setAttribute('aria-pressed', String(!!on));
  }
  positionNoteFloat();
}
/* Like Notion: the card waits until the mouse is let go, then fades and scales in from the selection. */
let nMouseSel = false, nFloatT;
function hideNoteFloat() {
  const t = $('#nfloat'); if (!t || t.hidden) return;
  clearTimeout(nFloatT); t.classList.remove('on');
  nFloatT = setTimeout(() => { t.hidden = true; }, 130);
}
function positionNoteFloat() {
  const toolbar = $('#nfloat'), page = $('#npage');
  if (nMouseSel || !noteRange || noteRange.collapsed || !noteRange.toString().trim() || $('#nlink').open || drag) return hideNoteFloat();
  const rect = noteRange.getBoundingClientRect(), visible = page.getBoundingClientRect();
  if (!rect.width || rect.bottom <= visible.top || rect.top >= visible.bottom) return hideNoteFloat();
  const fresh = !toolbar.classList.contains('on');
  clearTimeout(nFloatT); toolbar.hidden = false;
  const left = noteRange.getClientRects()[0]?.left ?? rect.left;
  const above = Math.max(visible.top, rect.top) - toolbar.offsetHeight - 8;
  const up = above >= visible.top - 40;
  toolbar.style.left = Math.max(8, Math.min(innerWidth - toolbar.offsetWidth - 8, left - 8)) + 'px';
  toolbar.style.top = (up ? above : Math.min(innerHeight - toolbar.offsetHeight - 8, rect.bottom + 8)) + 'px';
  if (fresh) {
    toolbar.style.transformOrigin = (up ? 'bottom ' : 'top ') + Math.max(12, Math.min(toolbar.offsetWidth - 12, left - parseFloat(toolbar.style.left) + 8)) + 'px';
    toolbar.dataset.up = up ? '1' : '';
    void toolbar.offsetWidth;   // start from the closed state, then animate in
    toolbar.classList.add('on');
  }
}
function restoreNoteRange() {
  const body = $('#nbody'), s = getSelection();
  if (!body) return false;
  body.focus({ preventScroll: true });
  if (noteRange && body.contains(noteRange.commonAncestorContainer)) { s.removeAllRanges(); s.addRange(noteRange); }
  else if (!s.rangeCount || !body.contains(s.getRangeAt(0).commonAncestorContainer)) placeCaret(body.lastElementChild || body);
  return true;
}

/* ---------- inline formatting ---------- */
function noteCommand(command, value) {
  document.execCommand('styleWithCSS', false, false);
  if (document.execCommand(command, false, value)) noteChanged();
  noteToolbar();
}
function inlineCode() {
  const s = getSelection(); if (!s.rangeCount) return null;
  let n = s.getRangeAt(0).commonAncestorContainer;
  if (n.nodeType === 3) n = n.parentElement;
  const c = n?.closest?.('#nbody code');
  return c && !c.closest('.ncode') ? c : null;
}
function toggleInlineCode() {
  const c = inlineCode();
  if (c) { const r = document.createRange(); r.selectNode(c); const s = getSelection(); s.removeAllRanges(); s.addRange(r); noteCommand('insertText', c.textContent); return; }
  const s = getSelection(); if (s.isCollapsed) return;
  const t = s.toString();
  if (t.includes('\n')) return turnInto(caretBlock(), 'ncode');
  noteCommand('insertHTML', '<code>' + esc(t) + '</code>\u200b');
}
function changeNoteSize(d) {
  const s = getSelection();
  if (s.isCollapsed) { const b = caretBlock(); if (b) selectBlock(b); }
  const cur = NOTE_SIZES.indexOf(String(document.queryCommandValue('fontSize')));
  const next = Math.max(0, Math.min(NOTE_SIZES.length - 1, (cur < 0 ? 2 : cur) + d));
  if (next !== cur) noteCommand('fontSize', NOTE_SIZES[next]);
  if ($('#nsize')) $('#nsize').textContent = NOTE_PX[next];
}
function openNoteLink() {
  const s = getSelection();
  let node = s.getRangeAt(0).commonAncestorContainer;
  if (node.nodeType !== 1) node = node.parentElement;
  const link = node.closest('#nbody a[href]');
  if (link) { const range = document.createRange(); range.selectNodeContents(link); s.removeAllRanges(); s.addRange(range); }
  noteRange = s.getRangeAt(0).cloneRange();
  $('#nunlink').hidden = !link;
  const field = $('#nlinkurl');
  field.value = link?.getAttribute('href') || '';
  field.setCustomValidity('');
  $('#nlink').showModal(); field.select();
}
function closeNoteLink(command, url) {
  $('#nlink').close();
  if (!restoreNoteRange() || !command) return;
  if (command === 'createLink' && getSelection().isCollapsed) noteCommand('insertHTML', '<a href="' + esc(url) + '">' + esc(url) + '</a>');
  else noteCommand(command, url);
}
function formatNote(key, btn) {
  const rect = btn ? btn.getBoundingClientRect() : caretRect();
  if (!restoreNoteRange()) return;
  const b = caretBlock();
  if (key === 'link') { hideNoteFloat(); openNoteLink(); }
  else if (key === 'smaller' || key === 'larger') changeNoteSize(key === 'smaller' ? -1 : 1);
  else if (key === 'fix') fixSpacing();
  else if (key === 'turn') turnMenu(b, rect);
  else if (key === 'color') colorMenu(rect);
  else if (key === 'page') pageMenu(rect);
  else if (key === 'code') toggleInlineCode();
  else if (key === 'clear') noteCommand('removeFormat');
  else noteCommand({ b: 'bold', i: 'italic', u: 'underline', strike: 'strikeThrough' }[key]);
}

/* ---------- typing: markdown at the start of a block, **inline** marks, Enter/Backspace like Notion ---------- */
function markdownShortcut() {
  const b = caretBlock(); if (!b || b.tagName !== 'P') return false;
  const t = b.textContent.replace(/\u00a0/g, ' ');
  const s = getSelection(); if (!s.rangeCount) return false;
  const r = s.getRangeAt(0), head = document.createRange(); head.setStart(b, 0); head.setEnd(r.startContainer, r.startOffset);
  const typed = head.toString().replace(/\u00a0/g, ' ');
  const map = { '# ': 'h2', '## ': 'h3', '### ': 'h4', '- ': 'ul', '* ': 'ul', '+ ': 'ul', '1. ': 'ol', '[] ': 'todo', '[ ] ': 'todo', '[x] ': 'todo', '> ': 'tog', '" ': 'blockquote', '| ': 'blockquote' };
  const kind = map[typed];
  if (!kind) return false;
  // drop the typed marker, keep the rest of the line
  head.deleteContents();
  const nb = turnInto(b, kind);
  if (typed === '[x] ' && nb) nb.classList.add('done');
  if (t.length > typed.length) focusBlock(nb, false);
  return true;
}
function blockMarkdown(e) {                          // ``` and --- fire on the third character
  const b = caretBlock(); if (!b || b.tagName !== 'P') return false;
  const t = b.textContent.replace(/\u00a0/g, ' ').trim();
  if (e.data === '`' && t === '```') { b.innerHTML = '<br>'; turnInto(b, 'ncode'); return true; }
  if (e.data === '-' && t === '---') { b.innerHTML = '<br>'; turnInto(b, 'hr'); return true; }
  return false;
}
function inlineMarkdown(e) {
  if (!['`', '*', '~', '_'].includes(e.data)) return false;
  const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return false;
  const node = s.anchorNode; if (node.nodeType !== 3 || node.parentElement.closest('.ncode, code')) return false;
  const before = node.data.slice(0, s.anchorOffset);
  const rules = [[/(\*\*([^*\s][^*]*?)\*\*)$/, 'b'], [/(__([^_\s][^_]*?)__)$/, 'b'], [/(?:^|[^*])(\*([^*\s][^*]*?)\*)$/, 'i'],
    [/(?:^|[^_\w])(_([^_\s][^_]*?)_)$/, 'i'], [/(`([^`]+)`)$/, 'code'], [/(~~?([^~\s][^~]*?)~~?)$/, 's']];
  for (const [re, tag] of rules) {
    const m = before.match(re); if (!m) continue;
    const r = document.createRange(); r.setStart(node, s.anchorOffset - m[1].length); r.setEnd(node, s.anchorOffset);
    s.removeAllRanges(); s.addRange(r);
    document.execCommand('insertHTML', false, `<${tag}>${esc(m[2])}</${tag}>\u200b`);
    return true;
  }
  return false;
}
function splitToParagraph(b) {                     // Enter in a heading/quote/callout/toggle title: rest of line goes to a new text block
  const part = editPart(b), s = getSelection(), r = s.getRangeAt(0);
  r.deleteContents();
  const tail = document.createRange(); tail.setStart(r.endContainer, r.endOffset); tail.setEnd(part, part.childNodes.length);
  const rest = tail.extractContents();
  if (!part.textContent && !part.querySelector('br')) part.innerHTML = '<br>';
  const p = makeBlock('p');
  if (rest.textContent) p.replaceChildren(rest);
  b.after(p); placeCaret(p, false); noteChanged();
}
function atStart(part) {
  const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return false;
  const r = s.getRangeAt(0), head = document.createRange();
  head.setStart(part, 0); head.setEnd(r.startContainer, r.startOffset);
  return !head.toString().replace(/\u200b/g, '').length && !head.cloneContents().querySelector?.('br, img');
}
function enterKey(e) {
  const b = caretBlock(); if (!b) return false;
  const k = blockKind(b), part = editPart(b);
  if (k === 'ncode') {
    if (e.ctrlKey || (codeText(b).endsWith('\n') && atEnd(b))) {   // Ctrl+Enter, or Enter on an empty last line, leaves the code block
      e.preventDefault();
      if (!e.ctrlKey) { const brs = b.querySelectorAll(':scope > br'); brs[brs.length - 1]?.remove(); }
      const p = makeBlock('p'); b.after(p); placeCaret(p); noteChanged(); return true;
    }
    e.preventDefault(); document.execCommand('insertLineBreak'); noteChanged(); return true;
  }
  if (e.ctrlKey) {                                    // Ctrl+Enter: tick a to-do, open/close a toggle
    if (k === 'todo') { e.preventDefault(); b.classList.toggle('done'); noteChanged(); return true; }
    if (k === 'tog') { e.preventDefault(); b.classList.toggle('open'); noteChanged(); return true; }
    return false;
  }
  if (e.shiftKey) return false;                       // Shift+Enter: a new line inside the block (native)
  const empty = !part.textContent.replace(/[\u00a0\u200b]/g, '').trim();
  if (k === 'todo') {
    e.preventDefault();
    if (empty) { turnInto(b, 'p'); return true; }
    const s = getSelection(), r = s.getRangeAt(0); r.deleteContents();
    const tail = document.createRange(); tail.setStart(r.endContainer, r.endOffset); tail.setEnd(part, part.childNodes.length);
    const rest = tail.extractContents();
    if (!part.textContent) part.innerHTML = '<br>';
    const d = makeBlock('todo'); if (rest.textContent) d.querySelector('.tdt').replaceChildren(rest);
    b.after(d); placeCaret(d.querySelector('.tdt'), false); noteChanged(); return true;
  }
  if (k === 'tog') {
    e.preventDefault();
    if (empty) { turnInto(b, 'p'); return true; }
    if (b.classList.contains('open') && atEnd(part)) {
      const kids = b.querySelector(':scope > .tkids'), first = kids.firstElementChild;
      const p = first && first.tagName === 'P' && emptyBlock(first) ? first : makeBlock('p');
      if (p !== first) kids.prepend(p);
      placeCaret(p); noteChanged(); return true;
    }
    splitToParagraph(b); return true;
  }
  if (['h2', 'h3', 'h4', 'blockquote', 'callout'].includes(k)) {
    e.preventDefault();
    if (empty) { turnInto(b, 'p'); return true; }
    splitToParagraph(b); return true;
  }
  if (k === 'p' && empty && b.parentNode.classList.contains('tkids') && !b.nextElementSibling) {
    e.preventDefault();                               // empty last line in a toggle: step out of it
    const tog = b.parentNode.parentNode; if (b.parentNode.children.length > 1) b.remove();
    const p = makeBlock('p'); tog.after(p); placeCaret(p); noteChanged(); return true;
  }
  return false;
}
function atEnd(part) {
  const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return false;
  const r = s.getRangeAt(0), tail = document.createRange();
  tail.setStart(r.endContainer, r.endOffset); tail.setEnd(part, part.childNodes.length);
  return !tail.toString().replace(/[\u200b\n]/g, '').length;
}
function backspaceKey(e) {
  const b = caretBlock(); if (!b) return false;
  const k = blockKind(b);
  if (k === 'p' || k === 'ul' || k === 'ol') {
    if (k === 'p' && atStart(b)) {                    // into a code block / after a divider: handle the edges
      const prev = b.previousElementSibling;
      if (prev && (prev.tagName === 'HR' || prev.classList.contains('lnk'))) { e.preventDefault(); prev.remove(); noteChanged(); return true; }
      if (!prev && b.parentNode.classList.contains('tkids') && emptyBlock(b)) {
        e.preventDefault(); const tog = b.parentNode.parentNode; if (b.parentNode.children.length > 1) b.remove(); focusBlock(tog); noteChanged(); return true;
      }
    }
    return false;
  }
  const part = k === 'ncode' ? b : editPart(b);
  if (k === 'ncode') {
    if (!codeText(b).length) { e.preventDefault(); turnInto(b, 'p'); return true; }
    return false;
  }
  if (atStart(part)) { e.preventDefault(); turnInto(b, 'p'); focusBlock(caretBlock(), false); return true; }
  return false;
}

/* ---------- pasting: plain text; a lone link becomes a card; terminal text becomes a code block ---------- */
function linkCard(url) {
  let host = ''; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { host = url; }
  const id = 'l' + Math.random().toString(36).slice(2, 9);
  return { id, html: `<div class="lnk" contenteditable="false" data-url="${esc(url)}" data-lid="${id}"><span class="fav">${esc((host[0] || '?').toUpperCase())}</span><span class="lt">${esc(host)}</span><span class="lu">${esc(url)}</span></div><p><br></p>` };
}
function linkify(line) {
  return esc(line).replace(/https?:\/\/[^\s<>"]+/gi, u => `<a href="${u}">${u}</a>`);
}
async function notePaste(e) {
  e.preventDefault();
  const t = (e.clipboardData.getData('text/plain') || '').replace(/\r\n?/g, '\n');
  if (!t) return;
  const b = caretBlock();
  if (b && blockKind(b) === 'ncode') { document.execCommand('insertHTML', false, esc(t.replace(NOTE_ANSI, '')).replace(/\n/g, '<br>')); noteChanged(); return; }
  if (noteLooksLikeBlock(t)) { insertCode(fixNoteSpacing(t)); return; }
  const one = t.trim();
  if (webUrl(one)) {
    const c = linkCard(one);
    document.execCommand('insertHTML', false, c.html);
    noteChanged();
    const title = await api.link_title(one).catch(() => '');
    const card = document.querySelector(`[data-lid="${c.id}"]`);
    if (title && card) { card.querySelector('.lt').textContent = title; card.removeAttribute('data-lid'); noteChanged(); }
    else if (card) card.removeAttribute('data-lid');
    return;
  }
  if (!t.includes('\n') && !/https?:\/\//i.test(t)) { document.execCommand('insertText', false, t); return; }
  const lines = t.replace(/\n+$/, '').split('\n');
  if (lines.length === 1) { document.execCommand('insertHTML', false, linkify(lines[0])); return; }
  document.execCommand('insertHTML', false, lines.map(l => `<p>${linkify(l) || '<br>'}</p>`).join(''));
  noteChanged();
}
function insertCode(text) {
  const b = caretBlock();
  const nb = makeBlock('ncode', esc(text).replace(/\n/g, '<br>') + (text ? '' : ''));
  if (b && emptyBlock(b) && blockKind(b) === 'p') b.replaceWith(nb);
  else if (b) b.after(nb); else $('#nbody').append(nb);
  if (!nb.nextElementSibling) nb.after(makeBlock('p'));
  hydrateNote($('#nbody'));
  placeCaret(nb.nextElementSibling, false);
  noteChanged();
}
async function pasteAsCode() {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch (e) { /* no clipboard access */ }
  if (!text.trim()) { turnInto(caretBlock(), 'ncode'); return; }
  insertCode(fixNoteSpacing(text.replace(/\r\n?/g, '\n')));
}

/* ---------- fix spacing: AI (OpenRouter) when a key is set, else a local clean-up ---------- */
const NOTE_ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]/g;
function fixNoteSpacing(text) {
  const lines = text.replace(NOTE_ANSI, '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n')
    .map(line => line.replace(/[ \t]+$/g, ''));
  const nonempty = lines.filter(line => line.trim());
  if (!nonempty.length) return '';
  const indent = nonempty.reduce((shortest, line) => {
    const prefix = line.match(/^[ \t]*/)[0];
    let length = 0;
    while (length < shortest.length && shortest[length] === prefix[length]) length++;
    return shortest.slice(0, length);
  }, nonempty[0].match(/^[ \t]*/)[0]);
  return lines.map(line => line.startsWith(indent) ? line.slice(indent.length) : line)
    .join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
}
function noteLooksLikeBlock(text) {
  return text.replace(NOTE_ANSI, '') !== text ||
    (text.includes('\n') && /^(?:[\t ]*(?:Subject:|PS [A-Z]:\\.*>|[$#>%] |[^\s]+@[^\s]+:[^\n]*[$#] ))/im.test(text));
}
function fixProse(text) {                      // plain words: squash double spaces, re-join lines a terminal cut mid-sentence
  const lines = fixNoteSpacing(text).split('\n').map(l => l.replace(/^[ \t]+/, '').replace(/(\S)[ \t]{2,}(?=\S)/g, '$1 '));
  const out = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    if (prev && l && !/[.!?:;,)\]"']$/.test(prev) && /^[a-z(]/.test(l) && !/^([-*+•]|\d+[.)])\s/.test(l)) out[out.length - 1] = prev + ' ' + l;
    else out.push(l);
  }
  return out.join('\n');
}
let fixBusy = false;
async function fixSpacing() {
  if (fixBusy) return;
  const body = $('#nbody'); if (!body) return;
  restoreNoteRange();
  const s = getSelection();
  let b = caretBlock();
  const code = b && blockKind(b) === 'ncode' ? b : null;
  if (s.isCollapsed) { if (!b) return; selectBlock(code || b); }
  const sel = getSelection(), r = sel.getRangeAt(0).cloneRange();
  const box = document.createElement('div'); box.append(r.cloneContents());
  const inCode = code && code.contains(r.commonAncestorContainer);
  const text = inCode ? codeText(box) : noteText(box);
  if (!text.trim()) return;
  const raw = inCode ? text : r.toString();
  let fixed = inCode ? fixNoteSpacing(text) : fixProse(text), how = 'Spacing fixed';
  if (S.d.note_spacing_ai && text.length <= 8000) {
    fixBusy = true; toast('Fixing spacing…');
    try { fixed = await api.fix_note_spacing(text); how = 'Spacing fixed with AI'; }
    catch (e) { how = 'AI could not do it, fixed locally'; }
    finally { fixBusy = false; }
    if (!r.startContainer.isConnected) return;
    sel.removeAllRanges(); sel.addRange(r);
  }
  if (fixed === raw) { toast('Spacing already looks right'); return; }
  if (inCode) document.execCommand('insertHTML', false, esc(fixed).replace(/\n/g, '<br>'));
  else if (fixed.includes('\n')) document.execCommand('insertHTML', false, fixed.split(/\n/).map(l => `<p>${linkify(l) || '<br>'}</p>`).join(''));
  else document.execCommand('insertText', false, fixed);
  hydrateNote(body); noteChanged(); toast(how);
}

/* ---------- wiring ---------- */
Object.assign(ACT, {
  nopen: async el => {
    const id = Number(el.dataset.id);
    if (S.d.note && S.d.note.id === id) return;
    await noteLeave(); S.noteId = id; S.armed = null; load();
  },
  nnew: async () => {
    await noteLeave();
    const n = await call('add_note');
    S.noteId = n.id; S.nq = ''; S.nfocus = 'title'; load();
  },
  ndel: el => twice(el, async () => {
    closeMenu();
    const id = Number(el.dataset.id);
    notePending.delete(id);
    await noteSave;
    await call('delete_note', id);
    if (S.noteId === id) S.noteId = null;
    if ($('#main')) $('#main').dataset.nid = '';
    load();
  }, el.closest('#menu') ? 'Click again to delete' : 'Delete'),
  npin: async el => {
    closeMenu(); await noteFlush();
    const n = (S.d.notes || []).find(x => x.id === Number(el.dataset.id)); if (!n) return;
    await call('save_note', n.id, { pinned: !n.pinned }); load();
  },
  nfmt: el => formatNote(el.dataset.v, el),
  ncopy: el => copyText(codeText(el.closest('.ncode'))),
  ncodefix: el => { selectBlock(el.closest('.ncode')); fixSpacing(); },
});

document.addEventListener('selectionchange', () => { noteToolbar(); if (pop?.slash) slashUpdate(); });
document.addEventListener('scroll', e => { if (e.target.id === 'npage') { hideNoteFloat(); if (!drag) nClosePop(); } }, true);
window.addEventListener('resize', () => { hideNoteFloat(); nClosePop(); });
document.addEventListener('focusout', e => {
  if (e.target.id === 'nbody' && !e.relatedTarget?.closest?.('.nbar, .npop')) hideNoteFloat();
});
document.addEventListener('change', e => {
  if (e.target.id === 'nfont' && NOTE_FONTS.includes(e.target.value) && restoreNoteRange()) noteCommand('fontName', e.target.value);
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'nlinkform') return;
  e.preventDefault();
  const field = $('#nlinkurl'), url = field.value.trim();
  if (!webUrl(url)) { field.setCustomValidity('Enter an address starting with https:// or http://.'); field.reportValidity(); return; }
  closeNoteLink('createLink', url);
});
document.addEventListener('cancel', e => {
  if (e.target.id !== 'nlink') return;
  e.preventDefault(); closeNoteLink();
}, true);
document.addEventListener('click', e => {
  if (e.target.id === 'nlinkcancel') closeNoteLink();
  if (e.target.id === 'nunlink') closeNoteLink('unlink');
  const it = e.target.closest?.('#npop .npit');
  if (it) { e.preventDefault(); popPick(Number(it.dataset.i)); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'nlinkurl') { e.target.setCustomValidity(''); return; }
  if (e.target.id === 'nq') { S.nq = e.target.value; $('#nitems').innerHTML = noteListHTML(); return; }
  if (e.target.id === 'ntitle') return noteChanged();
  if (e.target.id === 'nbody') {
    hideGutter();
    if (e.inputType === 'insertText') {
      if (e.data === ' ' && markdownShortcut()) { noteChanged(); return; }
      if (blockMarkdown(e) || inlineMarkdown(e)) { noteChanged(); return; }
      if (e.data === '/' && !pop) openSlash();
    }
    if (pop?.slash) slashUpdate();
    noteChanged();
  }
});
function noteShortcut(e) {
  if (e.altKey && e.shiftKey && !e.ctrlKey && e.code === 'Digit5') return 'strike';
  if (!e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.shiftKey) return { Comma: 'smaller', Period: 'larger', KeyS: 'strike', KeyX: 'strike', KeyH: 'hilite', Digit7: 'ol', Digit8: 'ul', Digit9: 'todo' }[e.code];
  return { KeyB: 'b', KeyI: 'i', KeyU: 'u', KeyK: 'link', KeyE: 'code', Slash: 'turn', KeyD: 'dup', Backslash: 'clear' }[e.code];
}
document.addEventListener('keydown', e => {
  if (S.tab !== 'notes' || $('#nlink')?.open || $('#nkeys')?.open || e.isComposing) return;
  if (pop) {                                          // a menu is open: arrows, Enter, Esc drive it
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); popMove(e.key === 'ArrowDown' ? 1 : -1); return; }
    if (e.key === 'Enter' || (e.key === 'Tab' && pop.slash)) {
      e.preventDefault(); popPick(); return;
    }
    if (e.key === 'Escape') { e.preventDefault(); nClosePop(); restoreNoteRange(); return; }
    if (!pop.slash && pop.filterable && e.key.length === 1 && !e.ctrlKey) {
      e.preventDefault(); pop.q = (pop.q || '') + e.key; pop.items = filterItems(pop.all, pop.q); pop.sel = Math.max(0, pop.items.findIndex(i => !i.head)); drawPop(); return;
    }
    if (!pop.slash && pop.filterable && e.key === 'Backspace') { e.preventDefault(); pop.q = (pop.q || '').slice(0, -1); pop.items = filterItems(pop.all, pop.q); drawPop(); return; }
    if (!pop.slash) nClosePop();
  }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); ACT.nnew(); return; }
  if (e.target.id === 'ntitle' && (e.key === 'Enter' || e.key === 'ArrowDown')) {
    e.preventDefault(); const b = $('#nbody'); b.focus(); placeCaret(b.firstElementChild ? editPart(b.firstElementChild) : b, false); return;
  }
  if (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyS' && ['ntitle', 'nbody'].includes(e.target.id)) { e.preventDefault(); noteFlush(); return; }
  if (e.target.id !== 'nbody') return;
  if (e.key === 'Escape') { hideNoteFloat(); return; }
  if (e.ctrlKey && e.shiftKey && !e.altKey && (e.code === 'Slash')) { e.preventDefault(); showKeys(); return; }
  if (e.ctrlKey && e.altKey && !e.shiftKey) {
    if (e.code === 'KeyM' || e.code === 'KeyV') { e.preventDefault(); noteToolbar(); e.code === 'KeyM' ? fixSpacing() : pasteAsCode(); return; }
    const i = /^Digit([0-9])$/.exec(e.code)?.[1];
    if (i) { e.preventDefault(); const k = ['p', 'h2', 'h3', 'h4', 'todo', 'ul', 'ol', 'tog', 'ncode', 'blockquote'][+i]; turnInto(caretBlock(), k); return; }
  }
  if (e.ctrlKey && e.shiftKey && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault(); const b = caretBlock(); if (b) moveBlock(b, e.key === 'ArrowUp' ? -1 : 1); return;
  }
  if (e.key === 'Enter' && enterKey(e)) { noteToolbar(); return; }
  if (e.key === 'Backspace' && backspaceKey(e)) { noteToolbar(); return; }
  if (e.key === 'Tab') {
    e.preventDefault();
    const b = caretBlock(), k = blockKind(b);
    if (k === 'ncode') { if (!e.shiftKey) document.execCommand('insertText', false, '    '); }
    else if (k === 'ul' || k === 'ol') noteCommand(e.shiftKey ? 'outdent' : 'indent');
    return;
  }
  const key = noteShortcut(e);
  if (!key) return;
  e.preventDefault();
  noteToolbar();
  if (key === 'dup') { const b = caretBlock(); if (b) dupBlock(b); }
  else if (key === 'hilite') colorText(lastColor.kind, lastColor.name);
  else if (key === 'ul' || key === 'ol' || key === 'todo') turnInto(caretBlock(), key);
  else formatNote(key);
}, true);
document.addEventListener('paste', e => { if (e.target.closest && e.target.closest('#nbody')) notePaste(e); });

document.addEventListener('mousemove', e => {
  if (S.tab !== 'notes' || !$('#npage')) return;
  if (drag) {
    if (!drag.on && Math.abs(e.clientY - drag.y0) + Math.abs(e.clientX - drag.x0) > 4) {
      drag.on = true; drag.b.classList.add('ndragging'); nClosePop(); hideNoteFloat(); document.body.classList.add('ndragcur');
    }
    if (drag.on) {
      const t = dropTarget(e.clientY), page = $('#npage'), pr = page.getBoundingClientRect(), br = $('#nbody').getBoundingClientRect(), line = $('#ndrop');
      drag.t = t; line.hidden = false;
      line.style.top = (t.y - pr.top + page.scrollTop - 2) + 'px';
      line.style.left = (br.left - pr.left) + 'px'; line.style.width = br.width + 'px';
      if (e.clientY < pr.top + 40) page.scrollTop -= 12; else if (e.clientY > pr.bottom - 40) page.scrollTop += 12;
    }
    return;
  }
  if (pop && !pop.slash) return;
  const page = $('#npage'); if (!page.contains(e.target) && !e.target.closest?.('#ngut')) return;
  const br = $('#nbody').getBoundingClientRect();
  if (e.clientX < br.left - 80 || e.clientX > br.right + 20) return hideGutter();
  const b = blockAtY(e.clientY);
  if (b) placeGutter(b); else if (!e.target.closest?.('#ngut')) hideGutter();
});
document.addEventListener('mousedown', e => {
  if (!$('#nbody')) return;
  if (e.button === 0 && e.target.closest?.('.nbar')) {
    noteToolbar();
    if (e.target.closest('.nbar button')) e.preventDefault();
  }
  if (pop && !e.target.closest?.('#npop')) nClosePop();
  if (e.target.closest?.('#npop')) e.preventDefault();
  if (!e.target.closest?.('.nbar, #nbody, #npop')) hideNoteFloat();
  if (e.button === 0 && e.target.closest?.('#nbody')) { nMouseSel = true; hideNoteFloat(); }
  if (e.target.closest?.('#ngrip') && gutBlock) {
    e.preventDefault(); drag = { b: gutBlock, x0: e.clientX, y0: e.clientY, on: false }; return;
  }
  if (e.target.closest?.('#ngadd') && gutBlock) {
    e.preventDefault();
    const b = gutBlock, nb = insertBlockAfter(b, 'p', e.altKey);
    if (nb) document.execCommand('insertText', false, '/');
    return;
  }
  const box = e.target.closest?.('#nbody .box');
  if (box) { e.preventDefault(); box.parentElement.classList.toggle('done'); noteChanged(); return; }
  const arr = e.target.closest?.('#nbody .tarr');
  if (arr) { e.preventDefault(); arr.parentElement.classList.toggle('open'); noteChanged(); return; }
  const ico = e.target.closest?.('#nbody .cico');
  if (ico) {
    e.preventDefault();
    const list = ['💡', '📌', '⚠️', '✅', '❗', '📞', '🔥', '⭐', '📝', '💬'];
    ico.textContent = list[(list.indexOf(ico.textContent) + 1) % list.length]; noteChanged(); return;
  }
  const card = e.target.closest?.('#nbody .lnk');
  if (card && e.button === 0) { e.preventDefault(); api.open_url(card.dataset.url); return; }
  const a = e.target.closest?.('#nbody a[href]');
  if (a && e.button === 0 && e.ctrlKey) { e.preventDefault(); api.open_url(a.getAttribute('href')); return; }
  if (e.target.id === 'ntail' || (e.target.id === 'npage' || e.target.classList?.contains('ninner'))) {   // click below the last block: a fresh line
    const body = $('#nbody'), last = body.lastElementChild;
    if (e.clientY < body.getBoundingClientRect().bottom) return;
    e.preventDefault();
    if (last && last.tagName === 'P' && emptyBlock(last)) focusBlock(last);
    else insertBlockAfter(last, 'p');
  }
});
for (const ev of ['dragend', 'drop']) document.addEventListener(ev, () => { if (nMouseSel) { nMouseSel = false; setTimeout(noteToolbar, 0); } });   // dragging selected text skips mouseup
document.addEventListener('mouseup', e => {
  if (nMouseSel) { nMouseSel = false; setTimeout(noteToolbar, 0); }
  if (!drag) return;
  const d = drag; drag = null;
  document.body.classList.remove('ndragcur');
  d.b.classList.remove('ndragging'); if ($('#ndrop')) $('#ndrop').hidden = true;
  if (!d.on) { blockMenu(d.b, $('#ngrip').getBoundingClientRect()); return; }
  const t = d.t; if (!t) return;
  if (t.after) t.after.after(d.b); else if (t.before) t.before.before(d.b);
  noteChanged(); placeGutter(d.b);
});
document.addEventListener('contextmenu', e => {
  const it = e.target.closest && e.target.closest('.nitem[data-id]'); if (!it) return;
  e.preventDefault();
  const n = (S.d.notes || []).find(x => x.id === Number(it.dataset.id)); if (!n) return;
  const m = $('#menu');
  m.innerHTML = `<button data-act="npin" data-id="${n.id}"><i></i>${n.pinned ? 'Unpin' : 'Pin to top'}</button><hr>
    <button class="mdel" data-act="ndel" data-id="${n.id}"><i></i>Delete</button>`;
  m.classList.add('show');
  m.style.left = Math.max(8, Math.min(e.clientX, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(e.clientY, innerHeight - m.offsetHeight - 8)) + 'px';
  S.menu = 1;
});
window.addEventListener('blur', () => { noteFlush(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) noteFlush(); });
