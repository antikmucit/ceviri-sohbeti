(() => {
  'use strict';

  const LANGS = [
    ['auto', 'Otomatik'],
    ['tr', 'Türkçe'],
    ['en', 'İngilizce'],
    ['de', 'Almanca'],
    ['fr', 'Fransızca'],
    ['es', 'İspanyolca'],
    ['it', 'İtalyanca'],
    ['pt', 'Portekizce'],
    ['ru', 'Rusça'],
    ['ar', 'Arapça'],
    ['fa', 'Farsça'],
    ['el', 'Yunanca'],
    ['nl', 'Hollandaca'],
    ['pl', 'Lehçe'],
    ['uk', 'Ukraynaca'],
    ['ro', 'Romence'],
    ['hu', 'Macarca'],
    ['bg', 'Bulgarca'],
    ['cs', 'Çekçe'],
    ['sv', 'İsveççe'],
    ['da', 'Danca'],
    ['fi', 'Fince'],
    ['no', 'Norveççe'],
    ['az', 'Azerbaycan Türkçesi'],
    ['sr', 'Sırpça'],
    ['hr', 'Hırvatça'],
    ['he', 'İbranice'],
    ['hi', 'Hintçe'],
    ['ur', 'Urduca'],
    ['id', 'Endonezce'],
    ['ms', 'Malayca'],
    ['vi', 'Vietnamca'],
    ['th', 'Tayca'],
    ['ja', 'Japonca'],
    ['ko', 'Korece'],
    ['zh-CN', 'Çince (Basitleştirilmiş)'],
    ['zh-TW', 'Çince (Geleneksel)']
  ];

  const nativeBridge = window.AndroidNative || null;

  if (nativeBridge && typeof nativeBridge.supportedLanguages === 'function') {
    try {
      const supported = new Set(String(nativeBridge.supportedLanguages()).split(','));
      for (let i = LANGS.length - 1; i >= 0; i--) {
        const code = LANGS[i][0];
        if (code !== 'auto' && !supported.has(code)) LANGS.splice(i, 1);
      }
    } catch (err) {
      /* yoksay */
    }
  }

  const DEFAULTS = { top: 'tr', bottom: 'en' };
  const FLIP_KEY = 'ceviri-sohbeti-flip';
  const SPLIT_KEY = 'ceviri-sohbeti-split';
  const STATE_KEY = 'ceviri-sohbeti-state';
  const TR_CACHE_KEY = 'ceviri-sohbeti-cache';

  const panes = {};
  const nativeTranslations = new Map();
  let nativeReqSeq = 0;
  let ttsSeq = 0;
  let session = 0;
  let history = [];
  let splitRatio = 0.5;
  let openMenu = null;
  let speakingBtn = null;

  function setupPane(side) {
    const root = document.getElementById('pane-' + side);
    const lang = document.getElementById('lang-' + side);
    const chat = document.getElementById('chat-' + side);
    const input = document.getElementById('input-' + side);
    const form = document.getElementById('form-' + side);

    for (const [code, name] of LANGS) {
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = name;
      lang.appendChild(opt);
    }
    lang.value = DEFAULTS[side];

    panes[side] = {
      side,
      root,
      lang,
      chat,
      input,
      sendBtn: form.querySelector('.send'),
      empty: null,
      busy: false,
      lastLang: null
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      handleSend(side);
    });

    input.addEventListener('input', () => autoGrow(input));

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        handleSend(side);
      }
    });

    lang.addEventListener('change', saveState);

    ensureEmpty(side);
    autoGrow(input);
  }

  function autoGrow(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 108) + 'px';
  }

  function makeEmpty() {
    const div = document.createElement('div');
    div.className = 'empty';
    div.textContent = 'Mesaj yaz, karşı tarafa çevrilsin.';
    return div;
  }

  function ensureEmpty(side) {
    const p = panes[side];
    if (p.empty || p.chat.querySelector('.msg')) return;
    p.empty = makeEmpty();
    p.chat.appendChild(p.empty);
  }

  function hideEmpty(side) {
    const p = panes[side];
    if (p.empty) {
      p.empty.remove();
      p.empty = null;
    }
  }

  function scrollToEnd(side) {
    const chat = panes[side].chat;
    chat.scrollTop = chat.scrollHeight;
  }

  const SPEAKER_ICONS = '<svg class="spk" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>'
    + '<svg class="eq" viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><rect x="4" y="6" width="3.4" height="12" rx="1.4"/><rect x="10.3" y="6" width="3.4" height="12" rx="1.4"/><rect x="16.6" y="6" width="3.4" height="12" rx="1.4"/></svg>';

  function addBubble(side, text, own, lang) {
    const chat = panes[side].chat;
    hideEmpty(side);

    const row = document.createElement('div');
    row.className = 'msg-row ' + (own ? 'own' : 'other');

    const div = document.createElement('div');
    div.className = 'msg ' + (own ? 'own' : 'other');
    div.textContent = text;
    row.appendChild(div);

    if (nativeBridge || window.speechSynthesis) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'speak';
      btn.setAttribute('aria-label', 'Sesli dinle');
      btn.title = 'Sesli dinle';
      btn.dataset.lang = lang || '';
      btn.innerHTML = SPEAKER_ICONS;
      btn.addEventListener('click', () => speakMessage(btn, div.textContent, btn.dataset.lang));
      row.appendChild(btn);
    }

    chat.appendChild(row);
    scrollToEnd(side);
    return row;
  }

  function addPending(side) {
    const chat = panes[side].chat;
    hideEmpty(side);
    const div = document.createElement('div');
    div.className = 'msg other pending';
    div.textContent = 'Çeviriliyor';
    chat.appendChild(div);
    scrollToEnd(side);
    return div;
  }

  function addError(side, message) {
    const chat = panes[side].chat;
    const div = document.createElement('div');
    div.className = 'msg error';
    div.textContent = message || 'Çeviri yapılamadı. Bağlantını kontrol edip tekrar dene.';
    chat.appendChild(div);
    scrollToEnd(side);
  }

  const LANG_ALIASES = { iw: 'he', zh: 'zh-cn', 'zh-hans': 'zh-cn', 'zh-hant': 'zh-tw', nb: 'no' };

  function languageName(code) {
    if (!code) return '';
    const norm = String(code).toLowerCase();
    const target = LANG_ALIASES[norm] || norm;
    for (const [c, name] of LANGS) {
      if (c.toLowerCase() === target) return name;
    }
    return String(code).toUpperCase();
  }

  function addDetectedTag(side, code) {
    const chat = panes[side].chat;
    const div = document.createElement('div');
    div.className = 'lang-tag';
    div.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><span></span>';
    div.querySelector('span').textContent = languageName(code) + ' algılandı';
    chat.appendChild(div);
    scrollToEnd(side);
  }

  function stopSpeaking() {
    if (speakingBtn) {
      const nativeSpeak = !!(nativeBridge && speakingBtn.dataset.ttsId);
      speakingBtn.classList.remove('speaking');
      speakingBtn = null;
      if (nativeSpeak && typeof nativeBridge.stopSpeak === 'function') {
        try {
          nativeBridge.stopSpeak();
        } catch (err) {
          /* yoksay */
        }
      }
    }
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (err) {
        /* yoksay */
      }
    }
  }

  window.__nativeTts = function (res) {
    if (!res) return;
    if (res.type === 'done' || res.type === 'error') {
      if (speakingBtn && speakingBtn.dataset.ttsId === res.id) {
        speakingBtn.classList.remove('speaking');
        speakingBtn = null;
      }
    }
  };

  function speakMessage(btn, text, lang) {
    if (nativeBridge && typeof nativeBridge.speak === 'function') {
      if (speakingBtn === btn) {
        stopSpeaking();
        return;
      }
      stopSpeaking();
      const id = 's' + (++ttsSeq);
      btn.dataset.ttsId = id;
      speakingBtn = btn;
      btn.classList.add('speaking');
      try {
        nativeBridge.speak(id, text, lang || '');
      } catch (err) {
        btn.classList.remove('speaking');
        speakingBtn = null;
      }
      return;
    }

    const synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') return;
    if (speakingBtn === btn) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    const utter = new SpeechSynthesisUtterance(text);
    if (lang) utter.lang = lang;
    const clear = () => {
      if (speakingBtn === btn) {
        btn.classList.remove('speaking');
        speakingBtn = null;
      }
    };
    utter.onend = clear;
    utter.onerror = clear;
    speakingBtn = btn;
    btn.classList.add('speaking');
    try {
      synth.speak(utter);
    } catch (err) {
      clear();
    }
  }

  function showToast(side, message) {
    const p = panes[side];
    if (!p.toast) {
      p.toast = document.createElement('div');
      p.toast.className = 'toast';
      p.root.appendChild(p.toast);
    }
    p.toast.textContent = message;
    p.toast.classList.add('show');
    clearTimeout(p.toastTimer);
    p.toastTimer = setTimeout(() => {
      p.toast.classList.remove('show');
    }, 1600);
  }

  async function copyText(text) {
    if (nativeBridge && typeof nativeBridge.copy === 'function') {
      try {
        nativeBridge.copy(text);
        return true;
      } catch (err) {
        /* aşağıdaki yöntemlere düş */
      }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (err) {
      /* aşağıdaki yedeğe düş */
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (err) {
      return false;
    }
  }

  async function shareText(text) {
    if (nativeBridge && typeof nativeBridge.share === 'function') {
      try {
        nativeBridge.share(text);
        return 'shared';
      } catch (err) {
        /* aşağıdaki yöntemlere düş */
      }
    }
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return 'shared';
      } catch (err) {
        if (err && err.name === 'AbortError') return 'cancelled';
      }
    }
    const ok = await copyText(text);
    return ok ? 'copied' : 'failed';
  }

  function closeMenu() {
    if (!openMenu) return;
    const item = openMenu;
    openMenu = null;
    item.msg.classList.remove('selected');
    const p = panes[item.side];
    if (p.menu) p.menu.hidden = true;
  }

  function openMessageMenu(side, msg) {
    closeMenu();
    const p = panes[side];
    openMenu = { side, msg, text: msg.textContent };
    msg.classList.add('selected');
    p.menu.hidden = false;
  }

  function setupMessageMenu(side) {
    const p = panes[side];
    const wrap = document.createElement('div');
    wrap.className = 'msg-menu';
    wrap.hidden = true;
    wrap.innerHTML = '<div class="msg-menu-backdrop"></div>'
      + '<div class="msg-menu-card" role="menu">'
      + '<button type="button" class="menu-btn" data-action="copy" role="menuitem">'
      + '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M5 16V6a2 2 0 0 1 2-2h9"/></svg>'
      + '<span>Kopyala</span></button>'
      + '<button type="button" class="menu-btn" data-action="share" role="menuitem">'
      + '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4"/><path d="M8 7.5L12 3.5l4 4"/><path d="M6 12v7a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 18 19v-7"/></svg>'
      + '<span>Paylaş</span></button>'
      + '</div>';
    p.root.appendChild(wrap);
    p.menu = wrap;

    wrap.querySelector('.msg-menu-backdrop').addEventListener('click', closeMenu);

    wrap.querySelector('[data-action="copy"]').addEventListener('click', async () => {
      const item = openMenu;
      if (!item) return;
      closeMenu();
      const ok = await copyText(item.text);
      showToast(item.side, ok ? 'Kopyalandı' : 'Kopyalanamadı');
    });

    wrap.querySelector('[data-action="share"]').addEventListener('click', async () => {
      const item = openMenu;
      if (!item) return;
      closeMenu();
      const result = await shareText(item.text);
      if (result === 'copied') showToast(item.side, 'Kopyalandı');
      else if (result === 'failed') showToast(item.side, 'Paylaşılamadı');
    });

    p.chat.addEventListener('click', (e) => {
      const msg = e.target.closest('.msg');
      if (!msg) return;
      if (msg.classList.contains('pending') || msg.classList.contains('error')) return;
      if (!msg.classList.contains('own') && !msg.classList.contains('other')) return;
      if (openMenu && openMenu.msg === msg) {
        closeMenu();
        return;
      }
      openMessageMenu(side, msg);
    });
  }

  function parseGoogle(data) {
    let detected = null;
    const parts = [];
    const walk = (v) => {
      if (typeof v === 'string') {
        parts.push(v);
      } else if (Array.isArray(v)) {
        if (v.length >= 2 && typeof v[0] === 'string' && typeof v[1] === 'string') {
          parts.push(v[0]);
          detected = v[1];
        } else {
          v.forEach(walk);
        }
      }
    };
    walk(data);
    return { text: parts.join(' ').trim(), detected };
  }

  async function translateGoogle(text, sl, tl) {
    const url = 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex'
      + '&sl=' + encodeURIComponent(sl)
      + '&tl=' + encodeURIComponent(tl)
      + '&q=' + encodeURIComponent(text);
    const res = await fetch(url);
    if (!res.ok) throw new Error('Google ' + res.status);
    const data = await res.json();
    const parsed = parseGoogle(data);
    if (!parsed.text) throw new Error('Google boş yanıt');
    return parsed;
  }

  async function translateMyMemory(text, sl, tl) {
    const pair = sl === 'auto' ? 'autodetect|' + tl : sl + '|' + tl;
    const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text)
      + '&langpair=' + encodeURIComponent(pair);
    const res = await fetch(url);
    if (!res.ok) throw new Error('MyMemory ' + res.status);
    const data = await res.json();
    const out = data && data.responseData && data.responseData.translatedText;
    if (typeof out !== 'string' || !out.trim()) throw new Error('MyMemory boş yanıt');
    let detected = null;
    if (sl === 'auto' && typeof data.responseData.detectedLanguage === 'string') {
      detected = data.responseData.detectedLanguage;
    }
    return { text: out.trim(), detected };
  }

  window.__nativeTranslate = function (res) {
    if (!res || !res.id) return;
    const pending = nativeTranslations.get(res.id);
    if (!pending) return;
    nativeTranslations.delete(res.id);
    if (res.ok) {
      pending.resolve({
        text: typeof res.text === 'string' ? res.text : '',
        detected: typeof res.detected === 'string' && res.detected ? res.detected : null
      });
    } else {
      pending.reject(new Error(String(res.error || 'native translate failed')));
    }
  };

  function translateNative(text, sl, tl) {
    return new Promise((resolve, reject) => {
      const id = 't' + (++nativeReqSeq);
      nativeTranslations.set(id, { resolve, reject });
      try {
        nativeBridge.translate(id, text, sl, tl);
      } catch (err) {
        nativeTranslations.delete(id);
        reject(err);
      }
    });
  }

  function trCacheKey(text, sl, tl) {
    return sl + '>' + tl + '>' + text;
  }

  function readTrCache() {
    try {
      const raw = localStorage.getItem(TR_CACHE_KEY);
      const obj = raw ? JSON.parse(raw) : null;
      return obj && typeof obj === 'object' ? obj : {};
    } catch (err) {
      return {};
    }
  }

  function lookupCachedTranslation(text, sl, tl) {
    const hit = readTrCache()[trCacheKey(text, sl, tl)];
    return typeof hit === 'string' && hit ? { text: hit, detected: null } : null;
  }

  function saveCachedTranslation(text, sl, tl, result) {
    try {
      if (!result || typeof result.text !== 'string' || !result.text) return;
      const cache = readTrCache();
      const key = trCacheKey(text, sl, tl);
      if (cache[key]) return;
      cache[key] = result.text;
      const keys = Object.keys(cache);
      if (keys.length > 400) delete cache[keys[0]];
      localStorage.setItem(TR_CACHE_KEY, JSON.stringify(cache));
    } catch (err) {
      /* yoksay */
    }
  }

  async function translate(text, sl, tl) {
    if (nativeBridge && typeof nativeBridge.translate === 'function') {
      return translateNative(text, sl, tl);
    }
    try {
      const res = await translateGoogle(text, sl, tl);
      saveCachedTranslation(text, sl, tl, res);
      return res;
    } catch (err) {
      const cached = lookupCachedTranslation(text, sl, tl);
      if (cached) return cached;
      const res = await translateMyMemory(text, sl, tl);
      saveCachedTranslation(text, sl, tl, res);
      return res;
    }
  }

  async function translateText(text, sl, tl) {
    if (sl === 'auto') {
      if (tl === null) {
        const probe = await translate(text, 'auto', 'en');
        return { text, detected: probe.detected, source: probe.detected };
      }
      const r = await translate(text, 'auto', tl);
      const same = r.detected && r.detected.toLowerCase() === tl.toLowerCase();
      return { text: same ? text : r.text, detected: r.detected, source: r.detected };
    }
    if (tl === null || sl === tl) return { text, detected: null, source: sl };
    const r = await translate(text, sl, tl);
    return { text: r.text, detected: null, source: sl };
  }

  async function handleSend(side) {
    const pane = panes[side];
    if (pane.busy) return;
    const text = pane.input.value.trim();
    if (!text) return;
    if (pane.stopVoice) pane.stopVoice();

    const otherSide = side === 'top' ? 'bottom' : 'top';
    const other = panes[otherSide];
    const sl = pane.lang.value;
    const tl = other.lang.value === 'auto' ? other.lastLang : other.lang.value;
    const mySession = session;

    pane.input.value = '';
    autoGrow(pane.input);
    pane.input.focus({ preventScroll: true });

    pane.busy = true;
    pane.sendBtn.disabled = true;

    const ownBubble = addBubble(side, text, true, sl === 'auto' ? '' : sl);
    const pending = addPending(otherSide);

    let result = null;
    try {
      result = await translateText(text, sl, tl);
    } catch (err) {
      result = null;
    }

    pending.remove();
    pane.busy = false;
    pane.sendBtn.disabled = false;

    if (session !== mySession) return;

    if (result === null) {
      ownBubble.remove();
      let errMsg = null;
      if (nativeBridge) {
        errMsg = 'Çeviri yapılamadı. Bu dilin çevrimdışı paketi henüz cihazda yoksa bir kez internete bağlanıp tekrar dene.';
      } else if (navigator.onLine === false) {
        errMsg = 'Çevrimdışısın ve bu metnin çevirisi cihazda kayıtlı değil. İnternete bağlanınca tekrar dene.';
      }
      addError(side, errMsg);
      ensureEmpty(otherSide);
      if (!pane.input.value) {
        pane.input.value = text;
        autoGrow(pane.input);
      }
      return;
    }

    if (result.source) pane.lastLang = result.source;
    const detected = sl === 'auto' && result.detected ? result.detected : null;
    if (detected) addDetectedTag(side, detected);

    const speakBtn = ownBubble.querySelector('.speak');
    if (speakBtn && result.source) speakBtn.dataset.lang = result.source;

    addBubble(otherSide, result.text, false, tl || result.source || '');

    history.push({
      from: side,
      original: text,
      translated: result.text,
      detected,
      source: result.source || null,
      target: tl || result.source || null
    });
    saveState();
  }

  function clearAll() {
    session++;
    stopSpeaking();
    closeMenu();
    history = [];
    saveState();
    for (const side of ['top', 'bottom']) {
      const p = panes[side];
      p.chat.innerHTML = '';
      p.empty = null;
      ensureEmpty(side);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify({
        messages: history,
        topLang: panes.top.lang.value,
        bottomLang: panes.bottom.lang.value,
        lastLang: { top: panes.top.lastLang, bottom: panes.bottom.lastLang }
      }));
    } catch (err) {
      /* depolama yoksa ya da dolduysa yoksay */
    }
  }

  function langKnown(code) {
    return LANGS.some(([c]) => c === code);
  }

  function renderMessage(record) {
    const otherSide = record.from === 'top' ? 'bottom' : 'top';
    addBubble(record.from, record.original, true, record.source || record.detected || '');
    if (record.detected) addDetectedTag(record.from, record.detected);
    addBubble(otherSide, record.translated, false, record.target || '');
  }

  function loadState() {
    let saved = null;
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (err) {
      saved = null;
    }
    if (!saved || typeof saved !== 'object') return;

    if (typeof saved.topLang === 'string' && langKnown(saved.topLang)) panes.top.lang.value = saved.topLang;
    if (typeof saved.bottomLang === 'string' && langKnown(saved.bottomLang)) panes.bottom.lang.value = saved.bottomLang;
    if (saved.lastLang && typeof saved.lastLang === 'object') {
      if (typeof saved.lastLang.top === 'string') panes.top.lastLang = saved.lastLang.top;
      if (typeof saved.lastLang.bottom === 'string') panes.bottom.lastLang = saved.lastLang.bottom;
    }

    if (Array.isArray(saved.messages)) {
      for (let i = 0; i < saved.messages.length; i++) {
        const m = saved.messages[i];
        if (!m || (m.from !== 'top' && m.from !== 'bottom')) continue;
        if (typeof m.original !== 'string' || typeof m.translated !== 'string') continue;
        const record = {
          from: m.from,
          original: m.original,
          translated: m.translated,
          detected: typeof m.detected === 'string' ? m.detected : null,
          source: typeof m.source === 'string' ? m.source : null,
          target: typeof m.target === 'string' ? m.target : null
        };
        history.push(record);
        renderMessage(record);
      }
    }
  }

  function setupFlip() {
    const pane = panes.top;
    const btn = document.getElementById('flip-top');
    try {
      const saved = localStorage.getItem(FLIP_KEY);
      if (saved === '0') pane.root.classList.remove('flipped');
      else if (saved === '1') pane.root.classList.add('flipped');
    } catch (err) {
      /* depolama kapalıysa sorun değil */
    }
    btn.addEventListener('click', () => {
      const flipped = pane.root.classList.toggle('flipped');
      try {
        localStorage.setItem(FLIP_KEY, flipped ? '1' : '0');
      } catch (err) {
        /* yoksay */
      }
    });
  }

  function applySplit(r) {
    const top = Math.min(0.9, Math.max(0.1, r));
    panes.top.root.style.flexGrow = String(top);
    panes.bottom.root.style.flexGrow = String(1 - top);
  }

  function ratioFromPointer(clientY) {
    const app = document.getElementById('app');
    const divider = document.getElementById('divider');
    const rect = app.getBoundingClientRect();
    const cs = getComputedStyle(app);
    const padTop = parseFloat(cs.paddingTop) || 0;
    const padBottom = parseFloat(cs.paddingBottom) || 0;
    const dividerH = divider.offsetHeight || 18;
    const usable = rect.height - padTop - padBottom - dividerH;
    if (usable <= 0) return 0.5;
    const minPx = Math.min(200, usable * 0.4);
    const topH = clientY - rect.top - padTop - dividerH / 2;
    const minR = minPx / usable;
    const maxR = 1 - minR;
    return Math.min(maxR, Math.max(minR, topH / usable));
  }

  function setupDivider() {
    const divider = document.getElementById('divider');
    try {
      const saved = parseFloat(localStorage.getItem(SPLIT_KEY));
      if (isFinite(saved)) splitRatio = Math.min(0.9, Math.max(0.1, saved));
    } catch (err) {
      /* yoksay */
    }
    applySplit(splitRatio);

    let dragging = false;
    let pointerId = null;

    divider.addEventListener('pointerdown', (e) => {
      dragging = true;
      pointerId = e.pointerId;
      divider.classList.add('dragging');
      try {
        divider.setPointerCapture(e.pointerId);
      } catch (err) {
        /* yoksay */
      }
      e.preventDefault();
    });

    divider.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      splitRatio = ratioFromPointer(e.clientY);
      applySplit(splitRatio);
    });

    const end = () => {
      if (!dragging) return;
      dragging = false;
      divider.classList.remove('dragging');
      try {
        divider.releasePointerCapture(pointerId);
      } catch (err) {
        /* yoksay */
      }
      try {
        localStorage.setItem(SPLIT_KEY, String(splitRatio));
      } catch (err) {
        /* yoksay */
      }
    };

    divider.addEventListener('pointerup', end);
    divider.addEventListener('pointercancel', end);
  }

  function setupVoice(side) {
    const p = panes[side];
    const btn = document.getElementById('mic-' + side);
    const nativeVoice = !!(nativeBridge && typeof nativeBridge.startSpeech === 'function' && typeof nativeBridge.stopSpeech === 'function');
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!nativeVoice && !Recognition) {
      btn.hidden = true;
      return;
    }

    let rec = null;
    let nativeOn = false;

    const setListening = (on) => {
      btn.classList.toggle('listening', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    };

    const stop = () => {
      if (nativeOn) {
        nativeOn = false;
        setListening(false);
        try {
          nativeBridge.stopSpeech();
        } catch (err) {
          /* yoksay */
        }
        return;
      }
      if (!rec) return;
      const r = rec;
      rec = null;
      setListening(false);
      try {
        r.stop();
      } catch (err) {
        /* yoksay */
      }
    };

    p.stopVoice = stop;

    btn.addEventListener('click', () => {
      if (nativeOn || rec) {
        stop();
        return;
      }

      const otherSide = side === 'top' ? 'bottom' : 'top';
      const other = panes[otherSide];
      if (other.stopVoice) other.stopVoice();

      const lang = p.lang.value === 'auto' ? (p.lastLang || '') : p.lang.value;
      p.voiceBase = p.input.value.trim();

      if (nativeVoice) {
        nativeOn = true;
        setListening(true);
        try {
          nativeBridge.startSpeech(side, lang || '');
        } catch (err) {
          nativeOn = false;
          setListening(false);
        }
        return;
      }

      const RecognitionNow = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!RecognitionNow) return;

      let r;
      try {
        r = new RecognitionNow();
      } catch (err) {
        return;
      }

      r.lang = lang || navigator.language || 'tr-TR';
      r.interimResults = true;
      r.continuous = false;
      r.maxAlternatives = 1;

      const baseText = p.voiceBase;

      r.onresult = (event) => {
        let finals = '';
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const t = res[0] ? res[0].transcript : '';
          if (res.isFinal) finals += ' ' + t;
          else interim += ' ' + t;
        }
        const live = (finals + ' ' + interim).replace(/\s+/g, ' ').trim();
        p.input.value = [baseText, live].filter(Boolean).join(' ');
        autoGrow(p.input);
      };

      const done = () => {
        if (rec === r) {
          rec = null;
          setListening(false);
        }
      };

      r.onend = done;
      r.onerror = done;

      try {
        r.start();
      } catch (err) {
        return;
      }
      rec = r;
      setListening(true);
    });
  }

  window.__nativeSpeech = function (res) {
    if (!res || !res.side) return;
    const p = panes[res.side];
    if (!p) return;
    const btn = document.getElementById('mic-' + res.side);
    if (!btn || !btn.classList.contains('listening')) return;
    if (res.type === 'partial' || res.type === 'final') {
      const text = String(res.text || '').replace(/\s+/g, ' ').trim();
      if (!text) return;
      p.input.value = [p.voiceBase || '', text].filter(Boolean).join(' ');
      autoGrow(p.input);
      if (res.type === 'final' && p.stopVoice) p.stopVoice();
      return;
    }
    if (res.type === 'error' && p.stopVoice) p.stopVoice();
  };

  function syncViewport() {
    if (!window.visualViewport) return;
    const app = document.getElementById('app');
    app.style.height = window.visualViewport.height + 'px';
  }

  setupPane('top');
  setupPane('bottom');
  setupFlip();
  setupVoice('top');
  setupVoice('bottom');
  setupMessageMenu('top');
  setupMessageMenu('bottom');
  setupDivider();
  loadState();

  document.getElementById('clear-top').addEventListener('click', clearAll);
  document.getElementById('clear-bottom').addEventListener('click', clearAll);

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncViewport);
    syncViewport();
  }

  if (!nativeBridge && 'serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }
})();
