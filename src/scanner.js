'use strict';

/**
 * scanner.js
 * Discover ALL running opencode instances by scanning `ps` output for
 * `opencode --port N` and probing /global/health on each.
 */

const http = require('http');
const { execSync } = require('child_process');

const PROBE_TIMEOUT = 600;

function httpGetJson(host, port, urlPath, timeout = 1500) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host, port, path: urlPath, method: 'GET', timeout },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.end();
  });
}

function portsFromProcessList() {
  try {
    const cmd =
      process.platform === 'win32'
        ? 'wmic process where "name=\'opencode.exe\'" get CommandLine /format:list'
        : 'ps -A -o command';
    const out = execSync(cmd, { timeout: 3000, maxBuffer: 8 * 1024 * 1024 }).toString();
    const ports = new Set();
    const re = /opencode(?:\s+[^\n]*?)?\s+--port\s+(\d+)/g;
    let m;
    while ((m = re.exec(out)) !== null) {
      ports.add(Number(m[1]));
    }
    return [...ports];
  } catch {
    return [];
  }
}

async function probeInstance(host, port) {
  try {
    const [health, pathInfo] = await Promise.all([
      httpGetJson(host, port, '/global/health', PROBE_TIMEOUT),
      httpGetJson(host, port, '/path', PROBE_TIMEOUT).catch(() => null),
    ]);
    if (!health || !health.healthy) return null;
    return {
      port,
      version: health.version || '',
      directory: (pathInfo && pathInfo.directory) || '',
    };
  } catch {
    return null;
  }
}

/**
 * Return array of live opencode instances:
 *   [{ port, version, directory }]
 */
async function scanAll(host = '127.0.0.1') {
  const ports = portsFromProcessList();
  const results = await Promise.all(ports.map((p) => probeInstance(host, p)));
  return results.filter(Boolean).sort((a, b) => a.port - b.port);
}

module.exports = { scanAll, httpGetJson };
