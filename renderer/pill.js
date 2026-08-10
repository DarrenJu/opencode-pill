'use strict';

const STATE_LABELS = {
  idle: '空闲',
  busy: '运行中',
  permission: '待授权',
  error: '错误',
  offline: '离线',
};

const body = document.body;
const dotEl = document.getElementById('dot');
const countEl = document.getElementById('count');
const titleEl = document.getElementById('title');
const listEl = document.getElementById('instance-list');
const onlineCountEl = document.getElementById('online-count');
const totalsEl = document.getElementById('totals');
const appEl = document.getElementById('app');
const collapsedRow = document.getElementById('collapsed');

let expanded = false;

function truncate(s, n) {
  if (!s) return '';
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function formatTokens(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
  return String(n);
}

function setDotColor(color) {
  dotEl.className = 'dot ' + color;
}

function renderCollapsed(state) {
  setDotColor(state.overall.color);
  const onlineInstances = state.instances.filter((i) => i.online);
  countEl.textContent = onlineInstances.length;

  // Pick the most urgent active session across all instances
  const rank = { error: 3, permission: 2, busy: 1, idle: 0 };
  let best = null;
  for (const inst of state.instances) {
    for (const a of inst.active) {
      if (!best || rank[a.state] > rank[best.state] ||
          (rank[a.state] === rank[best.state] && a.updated > best.updated)) {
        best = a;
      }
    }
  }

  if (best) {
    const label = STATE_LABELS[best.state] || best.state;
    titleEl.textContent = `${label} · ${truncate(best.title, 22)}`;
  } else if (!state.online) {
    titleEl.textContent = '无 opencode';
  } else {
    titleEl.textContent = '全部空闲';
  }
}

function renderExpanded(state) {
  const onlineCount = state.instances.filter((i) => i.online).length;
  onlineCountEl.textContent = `${onlineCount} 在线`;

  listEl.innerHTML = '';
  for (const inst of state.instances) {
    const node = document.createElement('div');
    node.className = 'instance' + (inst.online ? '' : ' offline');

    const row = document.createElement('div');
    row.className = 'inst-row';

    const d = document.createElement('div');
    d.className = 'inst-dot ' + (inst.online ? inst.state : 'gray');
    row.appendChild(d);

    const port = document.createElement('span');
    port.className = 'inst-port';
    port.textContent = ':' + inst.port;
    row.appendChild(port);

    const dir = document.createElement('span');
    dir.className = 'inst-dir';
    dir.textContent = inst.dirName || inst.directory || '';
    row.appendChild(dir);

    const st = document.createElement('span');
    st.className = 'inst-state ' + inst.state;
    st.textContent = STATE_LABELS[inst.state] || inst.state;
    row.appendChild(st);

    node.appendChild(row);

    if (inst.active && inst.active.length) {
      const al = document.createElement('div');
      al.className = 'active-list';
      for (const a of inst.active.slice(0, 3)) {
        const item = document.createElement('div');
        item.className = 'active-item';
        const badge = document.createElement('span');
        badge.className = 'badge ' + a.state;
        badge.textContent = STATE_LABELS[a.state] || a.state;
        item.appendChild(badge);
        item.appendChild(document.createTextNode(truncate(a.title, 34)));
        al.appendChild(item);
      }
      if (inst.active.length > 3) {
        const more = document.createElement('div');
        more.className = 'active-item';
        more.textContent = `+${inst.active.length - 3} 更多`;
        al.appendChild(more);
      }
      node.appendChild(al);
    }

    listEl.appendChild(node);
  }

  totalsEl.textContent =
    `总会话 ${state.totals.sessions} · ↑${formatTokens(state.totals.tokens_in)} · ↓${formatTokens(state.totals.tokens_out)}`;
}

function render(state) {
  renderCollapsed(state);
  if (expanded) renderExpanded(state);
}

function setExpanded(v) {
  expanded = v;
  body.classList.toggle('collapsed', !expanded);
  // Tell main to resize; height is measured after layout
  requestAnimationFrame(() => {
    const h = appEl.scrollHeight;
    window.pill.resize(expanded, h);
  });
}

collapsedRow.addEventListener('click', (e) => {
  setExpanded(!expanded);
});

document.getElementById('open-detail').addEventListener('click', (e) => {
  e.stopPropagation();
  window.pill.openDashboard();
});

// Initial: ask main for config then subscribe
window.pill.getConfig().then((cfg) => {
  if (cfg && cfg.window && cfg.window.expanded) setExpanded(true);
});

window.pill.onState((state) => {
  render(state);
});
