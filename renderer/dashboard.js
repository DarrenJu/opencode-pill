'use strict';

const STATE_LABELS = {
  idle: '空闲', busy: '运行中', permission: '待授权', error: '错误', offline: '离线',
};

const overallDot = document.getElementById('overall-dot');
const overallLabel = document.getElementById('overall-label');
const statsEl = document.getElementById('stats');
const instCountEl = document.getElementById('inst-count');
const instanceListEl = document.getElementById('instance-list');
const sessionListEl = document.getElementById('session-list');
const searchEl = document.getElementById('search');
const detailPane = document.getElementById('detail-pane');
const detailTitle = document.getElementById('detail-title');
const detailMeta = document.getElementById('detail-meta');
const detailMessages = document.getElementById('detail-messages');
const detailBack = document.getElementById('detail-back');

let currentState = null;
let activeSids = new Set();
let selectedSid = null;
let filter = '';

function fmtTokens(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
  return String(n);
}

function fmtTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const pad = (x) => String(x).padStart(2, '0');
  if (sameDay) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function relTime(ms) {
  if (!ms) return '';
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s < 60) return '刚刚';
  if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
  if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
  return Math.floor(s / 86400) + ' 天前';
}

function dirBase(dir) {
  if (!dir) return '';
  const p = dir.replace(/\/$/, '').split('/');
  return p[p.length - 1] || dir;
}

function setDot(el, color) {
  el.className = 'dot ' + color;
}

function render() {
  const s = currentState;
  if (!s) return;

  setDot(overallDot, s.overall.color);
  overallLabel.textContent = s.overall.label;
  const online = s.instances.filter((i) => i.online).length;
  statsEl.innerHTML =
    `<span><b>${online}</b>/${s.instances.length} 窗口在线</span>` +
    `<span><b>${s.totals.sessions}</b> 会话</span>` +
    `<span>↑<b>${fmtTokens(s.totals.tokens_in)}</b></span>` +
    `<span>↓<b>${fmtTokens(s.totals.tokens_out)}</b></span>`;

  activeSids = new Set();
  for (const inst of s.instances) {
    for (const a of inst.active) activeSids.add(a.sid);
  }

  renderInstances();
  renderSessions();
}

function renderInstances() {
  const s = currentState;
  instCountEl.textContent = `(${s.instances.filter((i) => i.online).length})`;
  instanceListEl.innerHTML = '';
  if (s.instances.length === 0) {
    instanceListEl.innerHTML = '<div class="empty">未发现 opencode 实例</div>';
    return;
  }
  for (const inst of s.instances) {
    const card = document.createElement('div');
    card.className = 'inst' + (inst.online ? '' : ' offline');

    const row = document.createElement('div');
    row.className = 'inst-row';
    const dot = document.createElement('span');
    dot.className = 'dot ' + (inst.online ? inst.state : 'gray');
    row.appendChild(dot);
    const port = document.createElement('span');
    port.className = 'inst-port';
    port.textContent = ':' + inst.port;
    row.appendChild(port);
    const dir = document.createElement('span');
    dir.className = 'inst-dir';
    dir.textContent = dirBase(inst.directory) || inst.directory || '';
    dir.title = inst.directory || '';
    row.appendChild(dir);
    const tag = document.createElement('span');
    tag.className = 'tag ' + inst.state;
    tag.textContent = STATE_LABELS[inst.state] || inst.state;
    row.appendChild(tag);
    card.appendChild(row);

    const meta = document.createElement('div');
    meta.className = 'inst-meta';
    meta.innerHTML =
      `<span>v${inst.version || '?'}</span>` +
      `<span>${inst.active.length} 个活动会话</span>`;
    card.appendChild(meta);

    for (const a of inst.active.slice(0, 2)) {
      const act = document.createElement('div');
      act.className = 'inst-active';
      act.textContent = '• ' + (a.title || a.sid);
      act.title = a.title || '';
      card.appendChild(act);
    }
    if (inst.active.length > 2) {
      const more = document.createElement('div');
      more.className = 'inst-active';
      more.textContent = `+${inst.active.length - 2} 更多`;
      card.appendChild(more);
    }

    instanceListEl.appendChild(card);
  }
}

function renderSessions() {
  const s = currentState;
  let sessions = s.sessions || [];
  if (filter) {
    const q = filter.toLowerCase();
    sessions = sessions.filter(
      (x) => (x.title || '').toLowerCase().includes(q) ||
             (x.model || '').toLowerCase().includes(q) ||
             (x.directory || '').toLowerCase().includes(q)
    );
  }
  sessionListEl.innerHTML = '';
  if (sessions.length === 0) {
    sessionListEl.innerHTML = '<div class="empty">无匹配会话</div>';
    return;
  }
  for (const sess of sessions) {
    let liveState = null;
    for (const inst of s.instances) {
      const a = inst.active.find((x) => x.sid === sess.id);
      if (a) { liveState = a.state; break; }
    }

    const row = document.createElement('div');
    row.className = 'session' + (selectedSid === sess.id ? ' active-session' : '');
    if (liveState) {
      const dot = document.createElement('span');
      dot.className = 'dot ' + liveState;
      row.appendChild(dot);
    } else {
      const sp = document.createElement('span');
      sp.className = 'dot';
      sp.style.visibility = 'hidden';
      row.appendChild(sp);
    }

    const main = document.createElement('div');
    main.className = 'session-main';
    const title = document.createElement('div');
    title.className = 'session-title';
    title.textContent = sess.title || '(untitled)';
    main.appendChild(title);
    const sub = document.createElement('div');
    sub.className = 'session-sub';
    const model = document.createElement('span');
    model.className = 'session-model';
    model.textContent = sess.model || '';
    const tk = document.createElement('span');
    tk.textContent = `↑${fmtTokens(sess.tokens_in)} ↓${fmtTokens(sess.tokens_out)}`;
    const ag = document.createElement('span');
    ag.textContent = sess.agent || '';
    const dir = document.createElement('span');
    dir.textContent = dirBase(sess.directory);
    sub.append(model, tk, ag, dir);
    main.appendChild(sub);
    row.appendChild(main);

    const time = document.createElement('span');
    time.className = 'session-time';
    time.textContent = relTime(sess.updated);
    time.title = new Date(sess.updated).toLocaleString();
    row.appendChild(time);

    row.addEventListener('click', () => openSession(sess));
    sessionListEl.appendChild(row);
  }
}

// (no-op: sessionMeta entries include id directly)

// ---- detail / messages ----
async function openSession(sess) {
  const sid = sess.id;
  if (!sid) return;
  selectedSid = sid;
  renderSessions();
  detailPane.classList.remove('hidden');
  detailTitle.textContent = sess.title || '(untitled)';
  detailMeta.innerHTML =
    `<span>${sess.model || ''}</span>` +
    `<span>agent: ${sess.agent || '?'}</span>` +
    `<span>↑${fmtTokens(sess.tokens_in)} ↓${fmtTokens(sess.tokens_out)}${sess.tokens_reasoning ? ' (推理 ' + fmtTokens(sess.tokens_reasoning) + ')' : ''}</span>` +
    `<span>缓存读取 ${fmtTokens(sess.cache_read)}</span>` +
    `<span>修改 +${sess.summary.additions}/-${sess.summary.deletions} · ${sess.summary.files} 文件</span>` +
    `<span>${new Date(sess.created).toLocaleString()}</span>`;
  detailMessages.innerHTML = '<div class="loading">加载消息…</div>';
  const msgs = await window.pill.getMessages(sid, 30);
  if (selectedSid !== sid) return;
  if (!msgs) {
    detailMessages.innerHTML = '<div class="empty">无法加载消息</div>';
    return;
  }
  if (msgs.length === 0) {
    detailMessages.innerHTML = '<div class="empty">无消息</div>';
    return;
  }
  detailMessages.innerHTML = '';
  for (const m of msgs) detailMessages.appendChild(renderMessage(m));
  detailMessages.scrollTop = detailMessages.scrollHeight;
}

function renderText(text) {
  const div = document.createElement('div');
  div.className = 'msg-bubble';
  div.textContent = text || '';
  return div;
}

function renderMessage(m) {
  const info = m.info || {};
  const parts = m.parts || [];
  const wrap = document.createElement('div');
  wrap.className = 'msg ' + (info.role || 'assistant');

  const role = document.createElement('div');
  role.className = 'msg-role';
  const t = info.time && info.time.completed ? new Date(info.time.completed).toLocaleTimeString() : '';
  role.textContent = (info.role || '') + (t ? ' · ' + t : '');
  wrap.appendChild(role);

  for (const p of parts) {
    if (p.type === 'text' && p.text) {
      const part = document.createElement('div');
      part.className = 'msg-part';
      part.appendChild(renderText(p.text));
      wrap.appendChild(part);
    } else if (p.type === 'reasoning' && p.text) {
      const part = document.createElement('div');
      part.className = 'msg-part reasoning';
      const bubble = document.createElement('div');
      bubble.className = 'msg-bubble';
      bubble.textContent = '💭 ' + p.text;
      part.appendChild(bubble);
      wrap.appendChild(part);
    } else if (p.type === 'tool') {
      const part = document.createElement('div');
      part.className = 'msg-part';
      const card = document.createElement('div');
      card.className = 'tool-call';
      const head = document.createElement('div');
      const name = document.createElement('span');
      name.className = 'tool-name';
      name.textContent = p.tool || 'tool';
      head.appendChild(name);
      const st = document.createElement('span');
      const status = (p.state && p.state.status) || 'running';
      st.className = 'tool-status ' + status;
      st.textContent = status;
      head.appendChild(st);
      card.appendChild(head);
      const input = p.state && (p.state.input || p.state.output);
      if (input) {
        const inp = document.createElement('div');
        inp.className = 'tool-input';
        let txt = typeof input === 'string' ? input : JSON.stringify(input, null, 2);
        if (txt.length > 800) txt = txt.slice(0, 800) + '…';
        inp.textContent = txt;
        card.appendChild(inp);
      }
      part.appendChild(card);
      wrap.appendChild(part);
    }
  }
  return wrap;
}

detailBack.addEventListener('click', () => {
  selectedSid = null;
  detailPane.classList.add('hidden');
  renderSessions();
});

searchEl.addEventListener('input', () => {
  filter = searchEl.value.trim();
  renderSessions();
});

window.pill.onState((state) => {
  currentState = state;
  render();
  if (selectedSid && detailPane && !detailPane.classList.contains('hidden')) {
    const sess = (state.sessions || []).find((x) => x.id === selectedSid);
    if (sess) {
      detailMeta.innerHTML =
        `<span>${sess.model || ''}</span>` +
        `<span>agent: ${sess.agent || '?'}</span>` +
        `<span>↑${fmtTokens(sess.tokens_in)} ↓${fmtTokens(sess.tokens_out)}</span>` +
        `<span>${relTime(sess.updated)}</span>`;
    }
  }
});
