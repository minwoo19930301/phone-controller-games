// Shared chat module: typed + spoken chat for phones, speech-bubble feed for the big screen.
// ES module, no dependencies. User text is only ever written with textContent.

import { cleanChat, chatRateCheck, CHAT_MAX_LEN, CHAT_MIN_GAP_MS } from './chat-core.mjs';
export { cleanChat, chatRateCheck, CHAT_MAX_LEN, CHAT_MIN_GAP_MS };

let cssDone = false;
function ensureCss() {
  if (cssDone || typeof document === 'undefined') return;
  cssDone = true;
  const st = document.createElement('style');
  st.textContent = `
.pcchat{display:flex;gap:6px;align-items:center;width:100%;box-sizing:border-box;font-family:inherit}
.pcchat input{flex:1;min-width:0;height:40px;border-radius:20px;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.35);color:#fff;padding:0 14px;font-size:16px;outline:none}
.pcchat input:focus{border-color:rgba(255,255,255,.6)}
.pcchat input:disabled{opacity:.45}
.pcchat input.interim{color:#ffd98a;font-style:italic}
.pcchat button{flex:none;width:40px;height:40px;border-radius:50%;border:0;background:rgba(255,255,255,.18);color:#fff;font-size:18px;line-height:1;padding:0;cursor:pointer}
.pcchat button:disabled{opacity:.4}
.pcchat button.rec{background:#e5484d;animation:pcchat-pulse 1s infinite}
.pcchat.shake input{animation:pcchat-shake .25s}
@keyframes pcchat-pulse{50%{box-shadow:0 0 0 8px rgba(229,72,77,.25)}}
@keyframes pcchat-shake{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}
.pcfeed{display:flex;flex-direction:column;gap:6px;pointer-events:none;font-family:inherit}
.pcfeed.off{display:none}
.pcfeed .row{display:flex;align-items:flex-start;gap:8px;max-width:100%;animation:pcfeed-in .25s ease-out;transition:opacity .8s}
.pcfeed .row.old{opacity:0}
.pcfeed .nm{flex:none;font-weight:800;font-size:15px;padding:3px 9px;border-radius:12px;color:#111;white-space:nowrap}
.pcfeed .tx{background:rgba(255,255,255,.92);color:#111;border-radius:6px 14px 14px 14px;padding:5px 12px;font-size:17px;line-height:1.3;word-break:break-word}
.pcfeed .mic{font-size:13px;margin-left:4px;opacity:.7}
@keyframes pcfeed-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
`;
  document.head.appendChild(st);
}

export function mountPhoneChat(container, opts = {}) {
  const { send, lang = 'ko-KR', placeholder = '채팅 입력', voice = true } = opts;
  ensureCss();
  const el = document.createElement('div');
  el.className = 'pcchat';
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = CHAT_MAX_LEN;
  input.placeholder = placeholder;
  input.autocomplete = 'off';
  input.enterKeyHint = 'send';
  const sendBtn = document.createElement('button');
  sendBtn.type = 'button';
  sendBtn.textContent = '➤';
  sendBtn.setAttribute('aria-label', 'send');
  el.append(input, sendBtn);

  const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  let micBtn = null;
  let rec = null;
  let enabled = true;
  let rate = { last: undefined };
  let destroyed = false;

  function submit(raw, via) {
    const text = cleanChat(raw);
    if (!text || !enabled) return false;
    const r = chatRateCheck(rate, Date.now());
    if (!r.ok) {
      el.classList.remove('shake');
      void el.offsetWidth;
      el.classList.add('shake');
      return false;
    }
    rate = r.state;
    try { if (typeof send === 'function') send(text, via); } catch (e) { console.error(e); }
    return true;
  }

  sendBtn.addEventListener('click', () => {
    if (submit(input.value, 'text')) input.value = '';
    input.focus();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      if (submit(input.value, 'text')) input.value = '';
    }
  });

  function stopRec() {
    if (rec) { try { rec.stop(); } catch (_) { /* ignore */ } }
  }
  function endRecUi() {
    rec = null;
    if (micBtn) micBtn.classList.remove('rec');
    input.classList.remove('interim');
  }
  function startRec() {
    if (!SR || !enabled || rec) return;
    const r = new SR();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    let finalText = '';
    let sent = false;
    r.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) finalText += t; else interim += t;
      }
      input.classList.add('interim');
      input.value = cleanChat(finalText + interim);
      if (finalText && !interim && !sent) {
        sent = true;
        if (submit(finalText, 'voice')) input.value = '';
        stopRec();
      }
    };
    r.onerror = () => { endRecUi(); };
    r.onend = () => {
      if (!sent && finalText.trim()) { sent = true; if (submit(finalText, 'voice')) input.value = ''; }
      else if (!sent) input.value = '';
      endRecUi();
    };
    try {
      r.start();
      rec = r;
      micBtn.classList.add('rec');
    } catch (_) { endRecUi(); }
  }

  if (voice && SR) {
    micBtn = document.createElement('button');
    micBtn.type = 'button';
    micBtn.textContent = '🎤';
    micBtn.setAttribute('aria-label', 'voice');
    micBtn.addEventListener('click', () => { if (rec) stopRec(); else startRec(); });
    el.appendChild(micBtn);
  }

  container.appendChild(el);

  function setEnabled(v) {
    enabled = !!v;
    input.disabled = !enabled;
    sendBtn.disabled = !enabled;
    if (micBtn) micBtn.disabled = !enabled;
    if (!enabled) stopRec();
  }
  return {
    el,
    setEnabled,
    setPlaceholder(t) { input.placeholder = String(t ?? ''); },
    focus() { input.focus(); },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopRec();
      el.remove();
    },
  };
}

export function mountChatFeed(container, opts = {}) {
  const { max = 6, fadeMs = 12000 } = opts;
  ensureCss();
  const el = document.createElement('div');
  el.className = 'pcfeed';
  container.appendChild(el);
  const timers = new Map();

  function drop(row) {
    const t = timers.get(row);
    if (t) { clearTimeout(t.a); clearTimeout(t.b); timers.delete(row); }
    row.remove();
  }
  function clear() { Array.from(el.children).forEach(drop); }

  function add(msg = {}) {
    const text = cleanChat(msg.text);
    if (!text) return null;
    const row = document.createElement('div');
    row.className = 'row';
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = cleanChat(msg.name, 24) || '?';
    if (msg.color) nm.style.background = /^[#\w(),.%\s-]{1,40}$/.test(String(msg.color)) ? String(msg.color) : '';
    const tx = document.createElement('span');
    tx.className = 'tx';
    tx.textContent = text;
    if (msg.via === 'voice') {
      const mic = document.createElement('span');
      mic.className = 'mic';
      mic.textContent = '🎤';
      tx.appendChild(mic);
    }
    if (msg.slot != null) row.dataset.slot = String(msg.slot);
    row.append(nm, tx);
    el.appendChild(row);
    while (el.children.length > max) drop(el.firstElementChild);
    if (fadeMs > 0) {
      const a = setTimeout(() => row.classList.add('old'), fadeMs);
      const b = setTimeout(() => drop(row), fadeMs + 900);
      timers.set(row, { a, b });
    }
    return row;
  }
  return { el, add, clear, setVisible(v) { el.classList.toggle('off', !v); } };
}
