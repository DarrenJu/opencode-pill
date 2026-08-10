'use strict';

/**
 * aggregator.js
 * Periodically scans all opencode instances and aggregates their status.
 *
 * Emits 'state' with a snapshot:
 *   {
 *     online: boolean,
 *     overall: { state, label, color },
 *     instances: [{ port, directory, state, active: [{ sid, title, state, model }] }],
 *     totals: { sessions, tokens_in, tokens_out },
 *   }
 */

const EventEmitter = require('events');
const { scanAll, httpGetJson } = require('./scanner');

const SCAN_INTERVAL = 5000;
const POLL_INTERVAL = 2000;
const META_INTERVAL = 10000;
const PROBE_TIMEOUT = 1500;

function normalizeState(raw) {
  if (raw === 'busy') return 'busy';
  if (raw === 'error') return 'error';
  if (raw === 'permission' || raw === 'needs_permission' || raw === 'waiting_permission') {
    return 'permission';
  }
  return 'idle';
}

class Aggregator extends EventEmitter {
  constructor({ host = '127.0.0.1' } = {}) {
    super();
    this.host = host;
    this.instances = new Map(); // port -> { port, version, directory, statusMap, lastSeen }
    this.sessionMeta = new Map(); // sid -> { title, model, tokens_in, tokens_out, updated }
    this.lastMetaFetch = 0;
    this.running = false;
    this._pollTimer = null;
    this._scanTimer = null;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._tick();
    this._scanTimer = setInterval(() => this._scan(), SCAN_INTERVAL);
    this._pollTimer = setInterval(() => this._poll(), POLL_INTERVAL);
  }

  async _tick() {
    await this._scan();
    await this._poll();
  }

  stop() {
    this.running = false;
    if (this._scanTimer) clearInterval(this._scanTimer);
    if (this._pollTimer) clearInterval(this._pollTimer);
    this._scanTimer = null;
    this._pollTimer = null;
  }

  async _scan() {
    try {
      const found = await scanAll(this.host);
      const seen = new Set();
      for (const inst of found) {
        seen.add(inst.port);
        const existing = this.instances.get(inst.port);
        if (existing) {
          existing.version = inst.version;
          existing.directory = inst.directory;
          existing.lastSeen = Date.now();
        } else {
          this.instances.set(inst.port, {
            port: inst.port,
            version: inst.version,
            directory: inst.directory,
            statusMap: {},
            online: true,
            lastSeen: Date.now(),
          });
        }
      }
      for (const [port, inst] of this.instances) {
        if (!seen.has(port)) {
          // Mark offline but keep briefly; prune after 15s
          inst.online = false;
          if (Date.now() - inst.lastSeen > 15000) {
            this.instances.delete(port);
          }
        }
      }
    } catch (e) {
      // ignore, keep last state
    }
  }

  async _fetchStatus(inst) {
    try {
      const [status] = await Promise.all([
        httpGetJson(this.host, inst.port, '/session/status', PROBE_TIMEOUT),
      ]);
      inst.statusMap = status || {};
      inst.online = true;
      inst.lastSeen = Date.now();
    } catch {
      inst.online = false;
    }
  }

  async _maybeRefreshMeta() {
    const now = Date.now();
    if (now - this.lastMetaFetch < META_INTERVAL) return;
    // Pick any online instance; session history is globally shared.
    const online = [...this.instances.values()].filter((i) => i.online);
    if (online.length === 0) return;
    const inst = online[0];
    try {
      const sessions = await httpGetJson(this.host, inst.port, '/session', 3000);
      if (Array.isArray(sessions)) {
        for (const s of sessions) {
          const tokens = s.tokens || {};
          this.sessionMeta.set(s.id, {
            id: s.id,
            title: s.title || '(untitled)',
            model: (s.model && s.model.id) || '',
            provider: (s.model && s.model.providerID) || '',
            agent: s.agent || '',
            directory: s.directory || '',
            cost: Number(s.cost || 0),
            tokens_in: Number(tokens.input || 0),
            tokens_out: Number(tokens.output || 0),
            tokens_reasoning: Number(tokens.reasoning || 0),
            cache_read: Number((tokens.cache && tokens.cache.read) || 0),
            summary: s.summary || { additions: 0, deletions: 0, files: 0 },
            created: Number((s.time && s.time.created) || 0),
            updated: Number((s.time && s.time.updated) || 0),
          });
        }
      }
      this.lastMetaFetch = now;
    } catch {
      // retry later
    }
  }

  async _poll() {
    const insts = [...this.instances.values()];
    if (insts.length === 0) {
      this.emit('state', this._emptySnapshot());
      return;
    }
    await Promise.all(insts.map((i) => this._fetchStatus(i)));
    await this._maybeRefreshMeta();

    const snapshot = this._buildSnapshot();
    this.emit('state', snapshot);
  }

  _emptySnapshot() {
    return {
      online: false,
      overall: { state: 'offline', label: '无 opencode', color: 'gray' },
      instances: [],
      sessions: [],
      totals: { sessions: this.sessionMeta.size, tokens_in: 0, tokens_out: 0 },
      ts: Date.now(),
    };
  }

  _buildSnapshot() {
    const instances = [];
    let anyOnline = false;
    let worstState = 'idle';
    const rank = { idle: 0, busy: 1, permission: 2, error: 3, offline: -1 };

    for (const inst of this.instances.values()) {
      const active = [];
      let instState = 'idle';
      if (inst.online) {
        anyOnline = true;
        for (const [sid, info] of Object.entries(inst.statusMap || {})) {
          const state = normalizeState(info && info.type);
          const meta = this.sessionMeta.get(sid) || {};
          active.push({
            sid,
            title: meta.title || sid,
            model: meta.model || '',
            state,
            updated: meta.updated || 0,
          });
          if (rank[state] > rank[instState]) instState = state;
        }
      } else {
        instState = 'offline';
      }
      if (rank[instState] > rank[worstState]) worstState = instState;

      active.sort((a, b) => b.updated - a.updated);

      instances.push({
        port: inst.port,
        directory: inst.directory,
        dirName: dirBasename(inst.directory),
        version: inst.version,
        online: inst.online,
        state: instState,
        active,
      });
    }

    instances.sort((a, b) => {
      // online first, then by "most active" rank, then port
      if (a.online !== b.online) return a.online ? -1 : 1;
      const ra = rank[a.state], rb = rank[b.state];
      if (ra !== rb) return rb - ra;
      return a.port - b.port;
    });

    let overall;
    if (!anyOnline) {
      overall = { state: 'offline', label: '无 opencode', color: 'gray' };
    } else if (worstState === 'error') {
      overall = { state: 'error', label: '错误', color: 'red' };
    } else if (worstState === 'permission') {
      overall = { state: 'permission', label: '待授权', color: 'yellow' };
    } else if (worstState === 'busy') {
      overall = { state: 'busy', label: '运行中', color: 'blue' };
    } else {
      overall = { state: 'idle', label: '空闲', color: 'green' };
    }

    let tokensIn = 0, tokensOut = 0;
    const sessions = [];
    for (const m of this.sessionMeta.values()) {
      tokensIn += m.tokens_in;
      tokensOut += m.tokens_out;
      sessions.push(m);
    }
    sessions.sort((a, b) => b.updated - a.updated);

    return {
      online: anyOnline,
      overall,
      instances,
      sessions,
      totals: {
        sessions: this.sessionMeta.size,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
      },
      ts: Date.now(),
    };
  }

  /**
   * Fetch recent messages for a session. Uses any online instance since
   * session history is shared globally.
   */
  async getMessages(sid, limit = 20) {
    const online = [...this.instances.values()].filter((i) => i.online);
    for (const inst of online) {
      try {
        const msgs = await httpGetJson(
          this.host, inst.port, `/session/${sid}/message?limit=${limit}`, 4000
        );
        if (Array.isArray(msgs)) return msgs;
      } catch {
        // try next instance
      }
    }
    return null;
  }

  /** Return a live port (for opening session etc). */
  anyOnlinePort() {
    for (const inst of this.instances.values()) {
      if (inst.online) return inst.port;
    }
    return null;
  }
}

function dirBasename(dir) {
  if (!dir) return '';
  const parts = dir.replace(/\/$/, '').split('/');
  return parts[parts.length - 1] || dir;
}

module.exports = { Aggregator };
