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

  let webSpeakSeq = 0;
  let audioTts = null;

  function paneSideOf(el) {
    const pane = el && el.closest ? el.closest('.pane') : null;
    if (!pane || !pane.id) return null;
    return pane.id.replace('pane-', '');
  }

  function stopAudioTts() {
    if (audioTts) {
      try {
        audioTts.pause();
      } catch (err) {
        /* yoksay */
      }
      audioTts = null;
    }
  }

  function stopSpeaking() {
    webSpeakSeq++;
    stopAudioTts();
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
      const b = speakingBtn;
      let side = null;
      if (b && b.dataset.ttsId === res.id) {
        side = paneSideOf(b);
        b.classList.remove('speaking');
        speakingBtn = null;
      }
      if (res.type === 'error' && b && side) {
        // Cihazın o dil için sesi yok ya da okuma başarısız: internetten gelen sesle dene
        const row = b.closest ? b.closest('.msg-row') : null;
        const msgEl = row ? row.querySelector('.msg') : null;
        const text = msgEl ? msgEl.textContent : '';
        const lang = b.dataset.lang || '';
        const started = !!(text && playOnlineSpeech(b, text, lang, webSpeakSeq));
        if (!started) {
          showToast(side, res.code === 'NO_VOICE' ? 'Ses paketi yok (Ayarlar > Metin okuma)' : 'Ses oynatılamadı');
        }
      }
    }
  };

  function pickWebVoice(lang) {
    if (!window.speechSynthesis) return null;
    try {
      const voices = window.speechSynthesis.getVoices() || [];
      if (!voices.length) return null;
      const norm = String(lang || '').toLowerCase();
      if (!norm) return voices[0];
      const base = norm.split('-')[0];
      let part = null;
      for (let i = 0; i < voices.length; i++) {
        const vl = String(voices[i].lang || '').toLowerCase();
        if (vl === norm) return voices[i];
        if (!part && vl.split('-')[0] === base) part = voices[i];
      }
      return part;
    } catch (err) {
      return null;
    }
  }

  function splitSpeechChunks(text) {
    const chunks = [];
    let rest = String(text || '').replace(/\s+/g, ' ').trim();
    const limit = 170;
    while (rest.length > limit) {
      let cut = -1;
      const seps = ['. ', '! ', '? ', ', ', '; ', ': ', ' '];
      for (let i = 0; i < seps.length; i++) {
        const idx = rest.lastIndexOf(seps[i], limit);
        if (idx > 30) {
          cut = idx + seps[i].length;
          break;
        }
      }
      if (cut < 0) cut = limit;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
    return chunks;
  }

  const ONLINE_TTS_ALT = {
    tr: 'tr-TR', en: 'en-US', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT',
    pt: 'pt-PT', ru: 'ru-RU', ar: 'ar-SA', fa: 'fa-IR', el: 'el-GR', nl: 'nl-NL',
    pl: 'pl-PL', uk: 'uk-UA', ro: 'ro-RO', hu: 'hu-HU', bg: 'bg-BG', cs: 'cs-CZ',
    sv: 'sv-SE', da: 'da-DK', fi: 'fi-FI', no: 'nb-NO', az: 'az-AZ', sr: 'sr-RS',
    hr: 'hr-HR', he: 'he-IL', hi: 'hi-IN', ur: 'ur-PK', id: 'id-ID', ms: 'ms-MY',
    vi: 'vi-VN', th: 'th-TH', ja: 'ja-JP', ko: 'ko-KR'
  };

  function playOnlineSpeech(btn, text, lang, seq) {
    if (typeof window.Audio !== 'function') return false;
    const chunks = splitSpeechChunks(text);
    if (!chunks.length) return false;
    stopAudioTts();
    const audio = new Audio();
    audioTts = audio;
    const baseLang = String(lang || 'tr');
    const altLang = ONLINE_TTS_ALT[baseLang] || '';
    let chunkIdx = 0;
    let useAlt = false;
    let attempt = 0;
    const finish = () => {
      if (seq !== webSpeakSeq) return;
      if (speakingBtn === btn) {
        btn.classList.remove('speaking');
        speakingBtn = null;
      }
      if (audioTts === audio) audioTts = null;
    };
    const fail = () => {
      if (seq !== webSpeakSeq) return;
      const side = paneSideOf(btn);
      finish();
      if (side) showToast(side, 'Ses oynatılamadı');
    };
    const playCurrent = () => {
      if (seq !== webSpeakSeq) return;
      if (chunkIdx >= chunks.length) {
        finish();
        return;
      }
      const myAttempt = ++attempt;
      const code = useAlt ? altLang : baseLang;
      audio.src = 'https://code.responsivevoice.org/getvoice.php?t=' + encodeURIComponent(chunks[chunkIdx])
        + '&tl=' + encodeURIComponent(code)
        + '&sv=g1&vn=&p=0.5&r=0.5&g=1';
      const p = audio.play();
      const onFail = () => {
        if (seq !== webSpeakSeq || myAttempt !== attempt) return;
        if (!useAlt && altLang) {
          useAlt = true;
          playCurrent();
          return;
        }
        fail();
      };
      audio.onerror = onFail;
      if (p && typeof p.catch === 'function') p.catch(onFail);
    };
    audio.onended = () => {
      if (seq !== webSpeakSeq) return;
      chunkIdx++;
      playCurrent();
    };
    speakingBtn = btn;
    btn.classList.add('speaking');
    playCurrent();
    return true;
  }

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

    if (speakingBtn === btn) {
      stopSpeaking();
      return;
    }
    stopSpeaking();

    const seq = webSpeakSeq;
    const synth = window.speechSynthesis;
    const voice = pickWebVoice(lang);

    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function' || !voice) {
      playOnlineSpeech(btn, text, lang, seq);
      return;
    }

    const utter = new SpeechSynthesisUtterance(text);
    try {
      utter.voice = voice;
    } catch (err) {
      /* yoksay */
    }
    utter.lang = voice.lang || lang || 'tr-TR';
    let started = false;
    let fellBack = false;

    const clear = () => {
      if (seq !== webSpeakSeq) return;
      if (speakingBtn === btn) {
        btn.classList.remove('speaking');
        speakingBtn = null;
      }
    };

    const fallback = () => {
      if (fellBack || started || seq !== webSpeakSeq) return;
      fellBack = true;
      try {
        synth.cancel();
      } catch (err) {
        /* yoksay */
      }
      playOnlineSpeech(btn, text, lang, seq);
    };

    const fallbackTimer = setTimeout(fallback, 900);

    utter.onstart = () => {
      started = true;
      clearTimeout(fallbackTimer);
    };
    utter.onend = () => {
      clearTimeout(fallbackTimer);
      clear();
    };
    utter.onerror = () => {
      clearTimeout(fallbackTimer);
      if (seq !== webSpeakSeq) return;
      if (!started) fallback();
      else clear();
    };

    speakingBtn = btn;
    btn.classList.add('speaking');
    try {
      synth.speak(utter);
    } catch (err) {
      clearTimeout(fallbackTimer);
      fallback();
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
    closeThemeMenu();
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

  /* ---------- Görünüm: renk paleti ve akşam teması ---------- */

  const THEME_KEY = 'ceviri-sohbeti-theme';
  const PALETTES = [
    { id: 'teal', name: 'Yeşil', hue: 175 },
    { id: 'blue', name: 'Mavi', hue: 212 },
    { id: 'purple', name: 'Mor', hue: 265 },
    { id: 'rose', name: 'Gül', hue: 338 },
    { id: 'amber', name: 'Turuncu', hue: 28 },
    { id: 'green', name: 'Çimen', hue: 135 }
  ];
  const themeState = { dark: false, palette: 'teal', customHue: null };
  let openThemeSide = null;

  const MOON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/></svg>';
  const SUN_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4"/><path d="M12 19.1v2.4"/><path d="M2.5 12h2.4"/><path d="M19.1 12h2.4"/><path d="M5.3 5.3l1.7 1.7"/><path d="M17 17l1.7 1.7"/><path d="M18.7 5.3L17 7"/><path d="M7 17l-1.7 1.7"/></svg>';

  function hsl(h, s, l) {
    return 'hsl(' + h + ' ' + s + '% ' + l + '%)';
  }

  function hexToHue(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return 175;
    const n = parseInt(m[1], 16);
    const r = ((n >> 16) & 255) / 255;
    const g = ((n >> 8) & 255) / 255;
    const b = (n & 255) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    if (d === 0) return 175;
    let h;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
    return Math.round(h);
  }

  function hslToHex(h, s, l) {
    s /= 100;
    l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const to = (x) => Math.round(x * 255).toString(16).padStart(2, '0');
    return '#' + to(f(0)) + to(f(8)) + to(f(4));
  }

  function themeHue() {
    if (themeState.palette === 'custom') {
      return typeof themeState.customHue === 'number' && isFinite(themeState.customHue) ? themeState.customHue : 175;
    }
    const p = PALETTES.find((x) => x.id === themeState.palette) || PALETTES[0];
    return p.hue;
  }

  function themeVars(hue, dark) {
    if (dark) {
      return {
        '--bg': hsl(hue, 16, 10),
        '--pane': hsl(hue, 16, 14),
        '--bar': hsl(hue, 16, 17),
        '--line': hsl(hue, 14, 27),
        '--text': hsl(hue, 20, 93),
        '--muted': hsl(hue, 10, 66),
        '--accent': hsl(hue, 55, 45),
        '--accent-press': hsl(hue, 55, 38),
        '--own-bg': hsl(hue, 55, 42),
        '--own-text': '#ffffff',
        '--other-bg': hsl(hue, 14, 21),
        '--other-border': hsl(hue, 13, 31),
        '--input-bg': hsl(hue, 14, 19),
        '--input-focus-bg': hsl(hue, 14, 24),
        '--placeholder': hsl(hue, 10, 52),
        '--chip-bg': hsl(hue, 14, 23),
        '--tag-bg': hsl(hue, 35, 20),
        '--tag-border': hsl(hue, 35, 32),
        '--tag-text': hsl(hue, 60, 78),
        '--error-bg': hsl(hue, 40, 18),
        '--error-border': hsl(hue, 40, 32),
        '--danger': hsl(0, 70, 72),
        '--toast-bg': hsl(hue, 15, 88),
        '--toast-text': hsl(hue, 18, 12),
        '--grabber': hsl(hue, 10, 55)
      };
    }
    return {
      '--bg': hsl(hue, 22, 92),
      '--pane': hsl(hue, 28, 97),
      '--bar': hsl(hue, 30, 99),
      '--line': hsl(hue, 20, 86),
      '--text': hsl(hue, 30, 13),
      '--muted': hsl(hue, 12, 44),
      '--accent': hsl(hue, 62, 32),
      '--accent-press': hsl(hue, 62, 26),
      '--own-bg': hsl(hue, 62, 32),
      '--own-text': '#ffffff',
      '--other-bg': '#ffffff',
      '--other-border': hsl(hue, 20, 87),
      '--input-bg': hsl(hue, 25, 95),
      '--input-focus-bg': '#ffffff',
      '--placeholder': hsl(hue, 12, 58),
      '--chip-bg': hsl(hue, 25, 93),
      '--tag-bg': hsl(hue, 55, 88),
      '--tag-border': hsl(hue, 50, 78),
      '--tag-text': hsl(hue, 62, 28),
      '--error-bg': hsl(0, 86, 97),
      '--error-border': hsl(0, 86, 88),
      '--danger': hsl(0, 70, 42),
      '--toast-bg': hsl(hue, 30, 13),
      '--toast-text': '#ffffff',
      '--grabber': hsl(hue, 12, 62)
    };
  }

  function applyTheme() {
    const hue = themeHue();
    const dark = !!themeState.dark;
    const vars = themeVars(hue, dark);
    const root = document.documentElement;
    const keys = Object.keys(vars);
    for (let i = 0; i < keys.length; i++) {
      root.style.setProperty(keys[i], vars[keys[i]]);
    }
    root.style.colorScheme = dark ? 'dark' : 'light';
    updateThemeUi();
  }

  function updateThemeUi() {
    const dark = !!themeState.dark;
    for (const side of ['top', 'bottom']) {
      const p = panes[side];
      if (!p || !p.themeMenu) continue;
      const toggle = p.themeMenu.querySelector('.theme-toggle');
      toggle.innerHTML = (dark ? SUN_SVG : MOON_SVG) + '<span>' + (dark ? 'Gündüz teması' : 'Akşam teması') + '</span>';
      const swatches = p.themeMenu.querySelectorAll('.swatch[data-palette]');
      for (let i = 0; i < swatches.length; i++) {
        const sw = swatches[i];
        const on = sw.dataset.palette === themeState.palette;
        sw.classList.toggle('selected', on);
        sw.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      const customWrap = p.themeMenu.querySelector('.swatch-custom');
      if (customWrap) {
        customWrap.classList.toggle('selected', themeState.palette === 'custom');
        customWrap.setAttribute('aria-pressed', themeState.palette === 'custom' ? 'true' : 'false');
        const input = customWrap.querySelector('input');
        if (input) input.value = hslToHex(themeHue(), 65, 45);
      }
    }
  }

  function saveTheme() {
    try {
      localStorage.setItem(THEME_KEY, JSON.stringify({
        dark: !!themeState.dark,
        palette: themeState.palette,
        customHue: themeState.customHue
      }));
    } catch (err) {
      /* yoksay */
    }
  }

  function closeThemeMenu() {
    if (!openThemeSide) return;
    const p = panes[openThemeSide];
    if (p && p.themeMenu) p.themeMenu.hidden = true;
    openThemeSide = null;
  }

  function openThemeMenu(side) {
    closeThemeMenu();
    closeMenu();
    const p = panes[side];
    p.themeMenu.hidden = false;
    openThemeSide = side;
  }

  function setupThemeMenu(side) {
    const p = panes[side];
    const btn = document.getElementById('theme-' + side);

    const wrap = document.createElement('div');
    wrap.className = 'theme-menu';
    wrap.hidden = true;

    let swatches = '';
    for (const pal of PALETTES) {
      swatches += '<button type="button" class="swatch" data-palette="' + pal.id + '" aria-label="' + pal.name + '" title="' + pal.name + '" style="--sw:' + hsl(pal.hue, 55, 45) + '"></button>';
    }
    wrap.innerHTML = '<div class="theme-menu-backdrop"></div>'
      + '<div class="theme-menu-card" role="dialog" aria-label="Görünüm">'
      + '<div class="theme-row"><span class="theme-label">Tema</span>'
      + '<button type="button" class="theme-toggle" aria-label="Gündüz veya akşam teması"></button></div>'
      + '<div class="theme-row"><span class="theme-label">Arka plan rengi</span>'
      + '<div class="swatches">' + swatches
      + '<label class="swatch swatch-custom" title="Özel renk"><input type="color" aria-label="Özel renk"></label>'
      + '</div></div>'
      + '</div>';

    p.root.appendChild(wrap);
    p.themeMenu = wrap;

    wrap.querySelector('.theme-menu-backdrop').addEventListener('click', closeThemeMenu);

    wrap.querySelector('.theme-toggle').addEventListener('click', () => {
      themeState.dark = !themeState.dark;
      saveTheme();
      applyTheme();
    });

    const presetBtns = wrap.querySelectorAll('.swatch[data-palette]');
    for (let i = 0; i < presetBtns.length; i++) {
      const sw = presetBtns[i];
      sw.addEventListener('click', () => {
        themeState.palette = sw.dataset.palette;
        saveTheme();
        applyTheme();
      });
    }

    const custom = wrap.querySelector('.swatch-custom input');
    const onCustom = () => {
      themeState.palette = 'custom';
      themeState.customHue = hexToHue(custom.value);
      saveTheme();
      applyTheme();
    };
    custom.addEventListener('input', onCustom);
    custom.addEventListener('change', onCustom);

    btn.addEventListener('click', () => {
      if (openThemeSide === side) closeThemeMenu();
      else openThemeMenu(side);
    });
  }

  function loadTheme() {
    try {
      const raw = localStorage.getItem(THEME_KEY);
      const saved = raw ? JSON.parse(raw) : null;
      if (saved && typeof saved === 'object') {
        themeState.dark = !!saved.dark;
        const pal = PALETTES.find((x) => x.id === saved.palette);
        if (pal) themeState.palette = pal.id;
        else if (saved.palette === 'custom') themeState.palette = 'custom';
        else themeState.palette = 'teal';
        themeState.customHue = typeof saved.customHue === 'number' && isFinite(saved.customHue) ? saved.customHue : null;
      }
    } catch (err) {
      /* yoksay */
    }
    applyTheme();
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
      try {
        return await translateNative(text, sl, tl);
      } catch (err) {
        // Cihaz çevirisi yapılamadıysa (model yok vb.) çevrimiçi çeviriyi dene
        try {
          const online = await translateGoogle(text, sl, tl);
          saveCachedTranslation(text, sl, tl, online);
          return online;
        } catch (err2) {
          const cached = lookupCachedTranslation(text, sl, tl);
          if (cached) return cached;
          throw err;
        }
      }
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
    if (res.type === 'error') {
      if (p.stopVoice) p.stopVoice();
      showToast(res.side, 'Ses anlaşılamadı, tekrar dene');
    }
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
  setupThemeMenu('top');
  setupThemeMenu('bottom');
  setupDivider();
  loadTheme();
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
