import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { buildApiUrl, normalizeApiBaseUrl, normalizeWsUrl } from '../src/utils/config.ts';

const TEST_PORT = Number(process.env.TEST_PORT || 3096);
const API_ONLY_PORT = Number(process.env.API_ONLY_PORT || 3092);
const ALLOWED_ORIGIN = 'https://allowed.example';
const EXTRA_ORIGIN = 'https://extra.example';
const NETLIFY_ORIGIN = 'https://airbeam-web.netlify.app';
const EVIL_ORIGIN = 'https://evil.example';

const results = [];
function record(group, name, ok, detail = '') {
  results.push({ group, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? ' :: ' + detail : ''}`);
}

function httpReq({ port = TEST_PORT, method = 'GET', path: reqPath, headers = {}, body = null, agent }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers, agent }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode || 0, headers: res.headers, body: buf, text: buf.toString('utf8') });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(Buffer.isBuffer(body) ? body : String(body));
    req.end();
  });
}

function openWs(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const queue = [];
    const waiters = [];
    let upgradeStatus = null;

    ws.on('unexpected-response', (_req, res) => {
      upgradeStatus = res.statusCode || 0;
      res.resume();
      reject(Object.assign(new Error(`Unexpected server response: ${upgradeStatus}`), { statusCode: upgradeStatus }));
    });
    ws.on('message', (raw) => {
      let parsed;
      try { parsed = JSON.parse(raw.toString()); } catch { parsed = { raw: raw.toString() }; }
      const idx = waiters.findIndex((w) => w.pred(parsed));
      if (idx >= 0) {
        const w = waiters.splice(idx, 1)[0];
        clearTimeout(w.timer);
        w.resolve(parsed);
      } else {
        queue.push(parsed);
      }
    });
    ws.on('close', (code) => {
      while (waiters.length) {
        const w = waiters.shift();
        clearTimeout(w.timer);
        w.reject(new Error(`WS closed (${code}) before message`));
      }
    });
    ws.on('error', (err) => {
      if (!upgradeStatus) reject(err);
    });
    ws.on('open', () => {
      resolve({
        ws,
        send(obj) { ws.send(JSON.stringify(obj)); },
        waitFor(pred, timeoutMs = 3000) {
          const i = queue.findIndex(pred);
          if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              const wi = waiters.findIndex((x) => x.timer === timer);
              if (wi >= 0) waiters.splice(wi, 1);
              rej(new Error(`Timeout waiting for WS message (${timeoutMs}ms)`));
            }, timeoutMs);
            waiters.push({ pred, resolve: res, reject: rej, timer });
          });
        },
        close() { try { ws.close(); } catch {} },
      });
    });
  });
}

function buildMultipart(fileField, filename, contentBuf, extraFields = {}) {
  const boundary = '----AirbeamVerify' + Math.random().toString(16).slice(2);
  const parts = [];
  for (const [k, v] of Object.entries(extraFields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${fileField}"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`));
  parts.push(contentBuf);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { contentType: `multipart/form-data; boundary=${boundary}`, body: Buffer.concat(parts) };
}

const child = spawn(process.execPath, ['server.ts'], {
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(TEST_PORT),
    APP_URL: ALLOWED_ORIGIN,
    ALLOWED_ORIGINS: `${EXTRA_ORIGIN},${NETLIFY_ORIGIN}`,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let exited = false;
let exitInfo = null;
let serverLogs = '';
child.stdout.on('data', (d) => { serverLogs += d.toString(); });
child.stderr.on('data', (d) => { serverLogs += d.toString(); });
child.on('exit', (code, signal) => {
  exited = true;
  exitInfo = { code, signal };
});

async function waitReady() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await httpReq({ path: '/api/health' });
      if (r.status === 200) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Isolated prod server failed to start: ' + serverLogs);
}

try {
  await waitReady();

  // --- SECURITY GROUP 1: WebSocket session ownership & authorization ---
  {
    const sender = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    const attacker = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    const receiver = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);

    sender.send({ type: 'register', deviceId: 's1', displayName: 'Sender', deviceKind: 'laptop' });
    await sender.waitFor((m) => m.type === 'registered');
    receiver.send({ type: 'register', deviceId: 'r1', displayName: 'Receiver', deviceKind: 'mobile' });
    await receiver.waitFor((m) => m.type === 'registered');
    attacker.send({ type: 'register', deviceId: 'a1', displayName: 'Attacker', deviceKind: 'desktop' });
    await attacker.waitFor((m) => m.type === 'registered');

    sender.send({ type: 'session:create', files: [{ id: 'file-1', name: 'doc.txt', size: 12, mimeType: 'text/plain' }], mode: 'p2p', expiry: '1h' });
    const created = await sender.waitFor((m) => m.type === 'session:created');
    const sid = created.session.sessionId;
    const code = created.session.code;

    const actions = [
      { type: 'session:accept', sessionId: sid },
      { type: 'session:decline', sessionId: sid },
      { type: 'session:request-relay', sessionId: sid },
      { type: 'session:cancel', sessionId: sid },
      { type: 'webrtc:offer', sessionId: sid, payload: { sdp: 'fake' } },
      { type: 'webrtc:answer', sessionId: sid, payload: { sdp: 'fake' } },
      { type: 'webrtc:ice', sessionId: sid, payload: { candidate: 'fake' } },
      { type: 'transfer:complete', sessionId: sid },
    ];
    let blockedCount = 0;
    const unblocked = [];
    for (const act of actions) {
      attacker.send(act);
      try {
        const resp = await attacker.waitFor((m) => m.type === 'error' || m.type === 'session:error', 1000);
        if (resp) blockedCount += 1;
      } catch {
        unblocked.push(act.type);
      }
    }
    record('SEC-1', 'All 8 unauthorized WS actions rejected', blockedCount === 8, `blocked=${blockedCount}/8 unblocked=${unblocked.join(',')}`);

    receiver.send({ type: 'session:join', code });
    const found = await receiver.waitFor((m) => m.type === 'session:found');
    const peerJoined = await sender.waitFor((m) => m.type === 'peer:joined');
    record('SEC-1', 'Authorized session:join notifies sender', found.session.sessionId === sid && peerJoined.sessionId === sid);

    receiver.send({ type: 'webrtc:offer', sessionId: sid, payload: { sdp: 'bad-offer' } });
    const offerDenied = await receiver.waitFor((m) => m.type === 'error');
    record('SEC-1', 'Receiver blocked from sending webrtc:offer', offerDenied.type === 'error', offerDenied.message);

    receiver.send({ type: 'session:accept', sessionId: sid });
    const accepted = await sender.waitFor((m) => m.type === 'session:accepted');
    record('SEC-1', 'Authorized receiver session:accept succeeds', accepted.sessionId === sid);

    sender.send({ type: 'webrtc:answer', sessionId: sid, payload: { sdp: 'bad-answer' } });
    const answerDenied = await sender.waitFor((m) => m.type === 'error');
    record('SEC-1', 'Sender blocked from sending webrtc:answer', answerDenied.type === 'error', answerDenied.message);

    sender.send({ type: 'session:cancel', sessionId: sid });
    const cancelled = await receiver.waitFor((m) => m.type === 'session:cancelled');
    const newcomer = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    newcomer.send({ type: 'session:join', code });
    const joinErr = await newcomer.waitFor((m) => m.type === 'session:error');
    record('SEC-1', 'Join to cancelled session rejected', cancelled.sessionId === sid && joinErr.message.includes('no longer active'), joinErr.message);

    sender.send({ type: 'session:create', files: [{ id: 'file-2', name: 'b.txt', size: 5 }], mode: 'p2p', expiry: '10m' });
    const c2 = await sender.waitFor((m) => m.type === 'session:created');
    receiver.send({ type: 'session:join', code: c2.session.code });
    await receiver.waitFor((m) => m.type === 'session:found');
    receiver.send({ type: 'session:decline', sessionId: c2.session.sessionId });
    const dec = await sender.waitFor((m) => m.type === 'session:declined');
    newcomer.send({ type: 'session:join', code: c2.session.code });
    const joinDecErr = await newcomer.waitFor((m) => m.type === 'session:error');
    record('SEC-1', 'Join to declined session rejected', dec.sessionId === c2.session.sessionId && joinDecErr.message.includes('no longer active'), joinDecErr.message);

    await httpReq({ method: 'DELETE', path: `/api/sessions/${sid}`, headers: { 'X-Owner-Token': created.session.ownerToken } });
    await httpReq({ method: 'DELETE', path: `/api/sessions/${c2.session.sessionId}`, headers: { 'X-Owner-Token': c2.session.ownerToken } });
    sender.close(); receiver.close(); attacker.close(); newcomer.close();
  }

  // --- SECURITY GROUP 2: session:join rate limiting & passcode lockout consistency ---
  {
    const sender = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    const attacker = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    sender.send({ type: 'register', deviceId: 's2', displayName: 'Sender2', deviceKind: 'desktop' });
    await sender.waitFor((m) => m.type === 'registered');

    // 2A: WS passcode lockout on 5th bad attempt blocks WS + HTTP endpoints
    sender.send({
      type: 'session:create',
      files: [{ id: 'pass-1', name: 'secret.txt', size: 6, mimeType: 'text/plain' }],
      passcode: 'Correct99',
      mode: 'relay',
      expiry: '1h',
    });
    const created = await sender.waitFor((m) => m.type === 'session:created');
    const { sessionId: sid, code, shareToken: token, ownerToken } = created.session;

    let lockedWsMsg = null;
    for (let i = 1; i <= 5; i++) {
      attacker.send({ type: 'session:join', code, passcode: `wrong-${i}` });
      const r = await attacker.waitFor((m) => m.type === 'session:passcode-required' || m.type === 'session:error');
      if (i === 5) lockedWsMsg = r;
    }
    record('SEC-2', 'WS passcode lockout triggers on 5th wrong attempt', lockedWsMsg?.type === 'session:error' && /Locked/i.test(lockedWsMsg.message), JSON.stringify(lockedWsMsg));

    attacker.send({ type: 'session:join', code, passcode: 'Correct99' });
    const blockedRightWs = await attacker.waitFor((m) => m.type === 'session:error' || m.type === 'session:found');
    record('SEC-2', 'Locked session blocks valid passcode over WS', blockedRightWs.type === 'session:error', JSON.stringify(blockedRightWs));

    const httpLookup = await httpReq({ path: `/api/sessions/${code}`, headers: { 'X-Passcode': 'Correct99' } });
    record('SEC-2', 'Locked session returns 429 + Retry-After on HTTP lookup', httpLookup.status === 429 && Number(httpLookup.headers['retry-after']) > 0, `status=${httpLookup.status} retryAfter=${httpLookup.headers['retry-after']}`);

    const httpFile = await httpReq({ path: `/api/sessions/${sid}/files/pass-1?token=${token}&passcode=Correct99` });
    record('SEC-2', 'Locked session returns 429 + Retry-After on /files/:fileId', httpFile.status === 429 && Number(httpFile.headers['retry-after']) > 0, `status=${httpFile.status} retryAfter=${httpFile.headers['retry-after']}`);

    const httpZip = await httpReq({ path: `/api/sessions/${sid}/zip?token=${token}&passcode=Correct99` });
    record('SEC-2', 'Locked session returns 429 + Retry-After on /zip', httpZip.status === 429 && Number(httpZip.headers['retry-after']) > 0, `status=${httpZip.status} retryAfter=${httpZip.headers['retry-after']}`);

    await httpReq({ method: 'DELETE', path: `/api/sessions/${sid}`, headers: { 'X-Owner-Token': ownerToken } });

    // 2B: Regression test — 5th wrong passcode DIRECTLY on /files/:fileId immediately returns 429 + Retry-After
    const sFile = JSON.parse((await httpReq({
      method: 'POST',
      path: '/api/sessions',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: [{ id: 'dlf1', name: 'locked.txt', size: 6 }], passcode: 'RightPass', mode: 'relay', expiry: '1h' }),
    })).text);
    const statusesFile = [];
    let file5RetryAfter = 0;
    for (let i = 1; i <= 5; i++) {
      const r = await httpReq({ path: `/api/sessions/${sFile.sessionId}/files/dlf1?token=${sFile.shareToken}&passcode=bad-${i}` });
      statusesFile.push(r.status);
      if (i === 5) file5RetryAfter = Number(r.headers['retry-after'] || 0);
    }
    const fileValidAfterLock = await httpReq({ path: `/api/sessions/${sFile.sessionId}/files/dlf1?token=${sFile.shareToken}&passcode=RightPass` });
    record(
      'SEC-2',
      '/files/:fileId returns 401 x4 then 429 + Retry-After on 5th wrong passcode',
      statusesFile.join(',') === '401,401,401,401,429' && file5RetryAfter > 0 && fileValidAfterLock.status === 429,
      `statuses=${statusesFile.join(',')} retryAfter=${file5RetryAfter} validAfter=${fileValidAfterLock.status}`
    );
    await httpReq({ method: 'DELETE', path: `/api/sessions/${sFile.sessionId}`, headers: { 'X-Owner-Token': sFile.ownerToken } });

    // 2C: Regression test — 5th wrong passcode DIRECTLY on /zip immediately returns 429 + Retry-After
    const sZip = JSON.parse((await httpReq({
      method: 'POST',
      path: '/api/sessions',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: [{ id: 'dlz1', name: 'locked.txt', size: 6 }], passcode: 'RightZip', mode: 'relay', expiry: '1h' }),
    })).text);
    const statusesZip = [];
    let zip5RetryAfter = 0;
    for (let i = 1; i <= 5; i++) {
      const r = await httpReq({ path: `/api/sessions/${sZip.sessionId}/zip?token=${sZip.shareToken}&passcode=bad-${i}` });
      statusesZip.push(r.status);
      if (i === 5) zip5RetryAfter = Number(r.headers['retry-after'] || 0);
    }
    const zipValidAfterLock = await httpReq({ path: `/api/sessions/${sZip.sessionId}/zip?token=${sZip.shareToken}&passcode=RightZip` });
    record(
      'SEC-2',
      '/zip returns 401 x4 then 429 + Retry-After on 5th wrong passcode',
      statusesZip.join(',') === '401,401,401,401,429' && zip5RetryAfter > 0 && zipValidAfterLock.status === 429,
      `statuses=${statusesZip.join(',')} retryAfter=${zip5RetryAfter} validAfter=${zipValidAfterLock.status}`
    );
    await httpReq({ method: 'DELETE', path: `/api/sessions/${sZip.sessionId}`, headers: { 'X-Owner-Token': sZip.ownerToken } });

    // 2D: WS session:join per-socket rate limit (>10/min)
    const spammer = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`, { 'X-Forwarded-For': '198.51.100.77' });
    let rateLimited = false;
    let rateMsg = '';
    for (let i = 1; i <= 12; i++) {
      spammer.send({ type: 'session:join', code: '000000' });
      const r = await spammer.waitFor((m) => m.type === 'session:error');
      if (/Too many join attempts/i.test(r.message)) {
        rateLimited = true;
        rateMsg = r.message;
        break;
      }
    }
    record('SEC-2', 'WS session:join per-socket rate limit triggers (>10/min)', rateLimited, rateMsg);

    sender.close(); attacker.close(); spammer.close();
  }

  // --- SECURITY GROUP 3: device:invite ownership verification ---
  {
    const owner = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    const target = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    const intruder = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);

    owner.send({ type: 'register', deviceId: 'own-3', displayName: 'Owner', deviceKind: 'laptop' });
    await owner.waitFor((m) => m.type === 'registered');
    target.send({ type: 'register', deviceId: 'tgt-3', displayName: 'Target', deviceKind: 'mobile' });
    await target.waitFor((m) => m.type === 'registered');
    intruder.send({ type: 'register', deviceId: 'int-3', displayName: 'Intruder', deviceKind: 'desktop' });
    await intruder.waitFor((m) => m.type === 'registered');

    owner.send({ type: 'session:create', files: [{ id: 'inv-1', name: 'pic.png', size: 100 }], mode: 'p2p', expiry: '1h' });
    const created = await owner.waitFor((m) => m.type === 'session:created');
    const sid = created.session.sessionId;

    intruder.send({ type: 'device:invite', targetDeviceId: 'tgt-3', sessionId: sid });
    const intErr = await intruder.waitFor((m) => m.type === 'error');
    record('SEC-3', 'Non-owner device:invite blocked', /Only the session owner/i.test(intErr.message), intErr.message);

    owner.send({ type: 'device:invite', targetDeviceId: 'tgt-3', sessionId: sid });
    const inv = await target.waitFor((m) => m.type === 'device:invite');
    record('SEC-3', 'Owner device:invite delivered to target', inv.sessionId === sid && inv.from.deviceId === 'own-3');

    let inviteRateLimited = false;
    let invRateMsg = '';
    for (let i = 0; i < 11; i++) {
      owner.send({ type: 'device:invite', targetDeviceId: 'tgt-3', sessionId: sid });
    }
    try {
      const rl = await owner.waitFor((m) => m.type === 'error' && /Too many invites/i.test(m.message), 1500);
      inviteRateLimited = true;
      invRateMsg = rl.message;
    } catch {}
    record('SEC-3', 'device:invite per-socket rate limit triggers (>10/min)', inviteRateLimited, invRateMsg);

    await httpReq({ method: 'DELETE', path: `/api/sessions/${sid}`, headers: { 'X-Owner-Token': created.session.ownerToken } });
    owner.close(); target.close(); intruder.close();
  }

  // --- SECURITY GROUP 4: WebSocket maxPayload (256 KB) without server crash ---
  {
    const bystander = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    const offender = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);

    const closedPromise = new Promise((resolve) => {
      offender.ws.once('close', (code, reason) => resolve({ code, reason: reason?.toString() || '' }));
    });
    offender.ws.send(JSON.stringify({ type: 'ping', pad: 'x'.repeat(300 * 1024) }));
    const closed = await closedPromise;
    await new Promise((r) => setTimeout(r, 250));

    record('SEC-4', 'Oversized WS frame (>256 KB) closes offending socket with code 1009', closed.code === 1009, `code=${closed.code} reason=${closed.reason}`);
    record('SEC-4', 'Server process stays alive after oversized WS frame', !exited && child.exitCode === null, `exited=${exited} exitInfo=${JSON.stringify(exitInfo)}`);

    bystander.send({ type: 'ping' });
    const bystanderPong = await bystander.waitFor((m) => m.type === 'pong');
    record('SEC-4', 'Existing healthy WS connection remains responsive', bystanderPong.type === 'pong');

    const healthAfter = await httpReq({ path: '/api/health' });
    const freshWs = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    freshWs.send({ type: 'ping' });
    const freshPong = await freshWs.waitFor((m) => m.type === 'pong');
    freshWs.close();
    bystander.close();
    record('SEC-4', 'HTTP health & new WS connections still work after oversized frame', healthAfter.status === 200 && freshPong.type === 'pong', `health=${healthAfter.status}`);

    // Send a second oversized frame to verify repeated attacks do not crash the server
    const offender2 = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    const closed2 = await new Promise((resolve) => {
      offender2.ws.once('close', (code) => resolve(code));
      offender2.ws.send(Buffer.alloc(320 * 1024, 0x41));
    });
    await new Promise((r) => setTimeout(r, 200));
    record('SEC-4', 'Repeated oversized binary WS frame closed (1009) & server alive', closed2 === 1009 && !exited, `code=${closed2} exited=${exited}`);
  }

  // --- SECURITY GROUP 5: Explicit production origin validation ---
  {
    const evilHttp = await httpReq({ path: '/api/health', headers: { Origin: EVIL_ORIGIN, 'X-Forwarded-Host': 'evil.example' } });
    record('SEC-5', 'Prod HTTP blocks disallowed Origin (ignores spoofed X-Forwarded-Host)', evilHttp.status === 403, `status=${evilHttp.status}`);

    const evilOpt = await httpReq({ method: 'OPTIONS', path: '/api/health', headers: { Origin: EVIL_ORIGIN } });
    record('SEC-5', 'Prod HTTP OPTIONS blocks disallowed Origin', evilOpt.status === 403, `status=${evilOpt.status}`);

    const goodHttp = await httpReq({ path: '/api/health', headers: { Origin: ALLOWED_ORIGIN } });
    record('SEC-5', 'Prod HTTP allows APP_URL Origin with CORS header', goodHttp.status === 200 && goodHttp.headers['access-control-allow-origin'] === ALLOWED_ORIGIN);

    const extraHttp = await httpReq({ path: '/api/health', headers: { Origin: EXTRA_ORIGIN } });
    record('SEC-5', 'Prod HTTP allows ALLOWED_ORIGINS entry', extraHttp.status === 200 && extraHttp.headers['access-control-allow-origin'] === EXTRA_ORIGIN);

    const noOriginHttp = await httpReq({ path: '/api/health' });
    record('SEC-5', 'Prod HTTP allows missing Origin header', noOriginHttp.status === 200);

    let evilWsCode = 0;
    try {
      const ews = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`, { Origin: EVIL_ORIGIN, 'X-Forwarded-Host': 'evil.example' });
      ews.close();
    } catch (err) {
      evilWsCode = err.statusCode || 0;
    }
    record('SEC-5', 'Prod WS upgrade rejects disallowed Origin with 403', evilWsCode === 403, `status=${evilWsCode}`);

    const goodWs = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`, { Origin: ALLOWED_ORIGIN });
    goodWs.send({ type: 'ping' });
    const goodPong = await goodWs.waitFor((m) => m.type === 'pong');
    goodWs.close();
    record('SEC-5', 'Prod WS upgrade allows APP_URL Origin', goodPong.type === 'pong');

    const hostMatchHttp = await httpReq({ path: '/api/health', headers: { Origin: `http://127.0.0.1:${TEST_PORT}` } });
    record('SEC-5', 'Prod HTTP allows exact Host header match', hostMatchHttp.status === 200);
  }

  // --- SECURITY GROUP 6: Pre-upload session quota enforcement ---
  {
    const session = JSON.parse((await httpReq({
      method: 'POST',
      path: '/api/sessions',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: [{ id: 'quota-1', name: 'big.bin', size: 1024, mimeType: 'application/octet-stream' }], mode: 'relay', expiry: '1h' }),
    })).text);
    const sid = session.sessionId;
    const ownerToken = session.ownerToken;

    const oversizeRes = await httpReq({
      method: 'POST',
      path: `/api/sessions/${sid}/upload`,
      headers: { 'X-Owner-Token': ownerToken, 'Content-Type': 'multipart/form-data; boundary=----FakeBound', 'Content-Length': String(260 * 1024 * 1024) },
    });
    const dirExistsAfter413 = fs.existsSync(path.join(os.tmpdir(), 'airbeam-relay', sid));
    record('SEC-6', 'Pre-upload oversized Content-Length returns 413 + Connection: close with zero disk write', oversizeRes.status === 413 && oversizeRes.headers.connection === 'close' && !dirExistsAfter413, `status=${oversizeRes.status} conn=${oversizeRes.headers.connection} dirExists=${dirExistsAfter413}`);

    const mpUnauth = buildMultipart('file', 'small.txt', Buffer.from('hello'), { fileId: 'quota-1' });
    const unauthUp = await httpReq({
      method: 'POST',
      path: `/api/sessions/${sid}/upload`,
      headers: { 'X-Owner-Token': 'wrong-token', 'Content-Type': mpUnauth.contentType, 'Content-Length': String(mpUnauth.body.length) },
      body: mpUnauth.body,
    });
    record('SEC-6', 'Upload with invalid ownerToken returns 403', unauthUp.status === 403, `status=${unauthUp.status}`);

    const mp = buildMultipart('file', 'small.txt', Buffer.from('Airbeam normal upload payload check 12345'), { fileId: 'quota-1', relativePath: 'folder/small.txt' });
    const okUp = await httpReq({
      method: 'POST',
      path: `/api/sessions/${sid}/upload`,
      headers: { 'X-Owner-Token': ownerToken, 'Content-Type': mp.contentType, 'Content-Length': String(mp.body.length) },
      body: mp.body,
    });
    record('SEC-6', 'Normal upload succeeds with 200 after 413 rejection', okUp.status === 200, `status=${okUp.status}`);

    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const ka1 = await httpReq({
      agent,
      method: 'POST',
      path: `/api/sessions/${sid}/upload`,
      headers: { 'X-Owner-Token': ownerToken, 'Content-Type': 'multipart/form-data; boundary=----FakeBound', 'Content-Length': String(260 * 1024 * 1024) },
    });
    const ka2 = await httpReq({
      agent,
      method: 'POST',
      path: `/api/sessions/${sid}/upload`,
      headers: { 'X-Owner-Token': ownerToken, 'Content-Type': mp.contentType, 'Content-Length': String(mp.body.length) },
      body: mp.body,
    });
    agent.destroy();
    record('SEC-6', 'Keep-alive agent normal upload succeeds right after 413', ka1.status === 413 && ka1.headers.connection === 'close' && ka2.status === 200, `ka1=${ka1.status}(${ka1.headers.connection}) ka2=${ka2.status}`);

    await httpReq({ method: 'DELETE', path: `/api/sessions/${sid}`, headers: { 'X-Owner-Token': ownerToken } });
  }

  // --- REGRESSION CHECKS ---
  {
    const s = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);
    const r = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`);

    s.send({ type: 'register', deviceId: 'reg-s', displayName: 'RegSender', deviceKind: 'laptop' });
    await s.waitFor((m) => m.type === 'registered');
    r.send({ type: 'register', deviceId: 'reg-r', displayName: 'RegReceiver', deviceKind: 'tablet' });
    const rList = await r.waitFor((m) => m.type === 'devices:update');
    record('REG', 'Device discovery broadcasts online peers', Array.isArray(rList.devices) && rList.devices.some((d) => d.deviceId === 'reg-s'));

    s.send({
      type: 'session:create',
      files: [
        { id: 'rf1', name: 'alpha.txt', relativePath: 'docs/alpha.txt', size: 18, mimeType: 'text/plain' },
        { id: 'rf2', name: 'beta.txt', relativePath: 'docs/beta.txt', size: 18, mimeType: 'text/plain' },
      ],
      mode: 'p2p',
      expiry: '1h',
    });
    const created = await s.waitFor((m) => m.type === 'session:created');
    const { sessionId: sid, code, shareToken, ownerToken } = created.session;

    const lkCode = await httpReq({ path: `/api/sessions/${code}` });
    const lkTok = await httpReq({ path: `/api/sessions/${shareToken}`, headers: { 'X-Share-Token': shareToken } });
    const lkTokNoHdr = await httpReq({ path: `/api/sessions/${shareToken}` });
    record('REG', 'HTTP session lookup works by code and shareToken (header enforced)', lkCode.status === 200 && lkTok.status === 200 && lkTokNoHdr.status === 403, `code=${lkCode.status} tokenWithHdr=${lkTok.status} tokenNoHdr=${lkTokNoHdr.status}`);

    r.send({ type: 'session:join', code });
    await r.waitFor((m) => m.type === 'session:found');
    await s.waitFor((m) => m.type === 'peer:joined');
    r.send({ type: 'session:accept', sessionId: sid });
    await s.waitFor((m) => m.type === 'session:accepted');

    s.send({ type: 'webrtc:offer', sessionId: sid, payload: { type: 'offer', sdp: 'v=0' } });
    const gotOffer = await r.waitFor((m) => m.type === 'webrtc:offer');
    r.send({ type: 'webrtc:answer', sessionId: sid, payload: { type: 'answer', sdp: 'v=0' } });
    const gotAnswer = await s.waitFor((m) => m.type === 'webrtc:answer');
    s.send({ type: 'webrtc:ice', sessionId: sid, payload: { candidate: 'cand-s' } });
    const gotIceR = await r.waitFor((m) => m.type === 'webrtc:ice');
    r.send({ type: 'webrtc:ice', sessionId: sid, payload: { candidate: 'cand-r' } });
    const gotIceS = await s.waitFor((m) => m.type === 'webrtc:ice');
    record('REG', 'WebRTC offer/answer/ICE signaling relays cleanly', gotOffer.payload.sdp === 'v=0' && gotAnswer.payload.sdp === 'v=0' && gotIceR.payload.candidate === 'cand-s' && gotIceS.payload.candidate === 'cand-r');

    r.send({ type: 'session:request-relay', sessionId: sid });
    const gotReqRelay = await s.waitFor((m) => m.type === 'session:request-relay');
    record('REG', 'Receiver session:request-relay delivered to sender', gotReqRelay.sessionId === sid);

    const content1 = Buffer.from('Hello from alpha!!');
    const content2 = Buffer.from('Hello from beta!!!');
    const mp1 = buildMultipart('file', 'alpha.txt', content1, { fileId: 'rf1', relativePath: 'docs/alpha.txt' });
    const up1 = await httpReq({ method: 'POST', path: `/api/sessions/${sid}/upload`, headers: { 'X-Owner-Token': ownerToken, 'Content-Type': mp1.contentType, 'Content-Length': String(mp1.body.length) }, body: mp1.body });
    const relayReady1 = await r.waitFor((m) => m.type === 'session:relay-ready');
    const mp2 = buildMultipart('file', 'beta.txt', content2, { fileId: 'rf2', relativePath: 'docs/beta.txt' });
    const up2 = await httpReq({ method: 'POST', path: `/api/sessions/${sid}/upload`, headers: { 'X-Owner-Token': ownerToken, 'Content-Type': mp2.contentType, 'Content-Length': String(mp2.body.length) }, body: mp2.body });
    record('REG', 'Relay uploads succeed & notify receiver', up1.status === 200 && up2.status === 200 && relayReady1.session.relayReady === true);

    const badDl = await httpReq({ path: `/api/sessions/${sid}/files/rf1?token=invalid` });
    const dl1 = await httpReq({ path: `/api/sessions/${sid}/files/rf1?token=${shareToken}` });
    record('REG', 'Single file relay download validates token & preserves bytes', badDl.status === 403 && dl1.status === 200 && dl1.body.equals(content1));

    const zipRes = await httpReq({ path: `/api/sessions/${sid}/zip?token=${shareToken}` });
    const isZipSig = zipRes.body.length > 22 && zipRes.body[0] === 0x50 && zipRes.body[1] === 0x4b && zipRes.body[2] === 0x03 && zipRes.body[3] === 0x04;
    record('REG', 'ZIP relay download streams valid archive with both files', zipRes.status === 200 && isZipSig && zipRes.body.includes(Buffer.from('docs/alpha.txt')) && zipRes.body.includes(Buffer.from('docs/beta.txt')));

    s.send({ type: 'transfer:complete', sessionId: sid });
    const doneEvt = await r.waitFor((m) => m.type === 'transfer:complete');
    record('REG', 'transfer:complete relays cleanly', doneEvt.sessionId === sid);

    const badDel = await httpReq({ method: 'DELETE', path: `/api/sessions/${sid}`, headers: { 'X-Owner-Token': 'nope' } });
    const okDel = await httpReq({ method: 'DELETE', path: `/api/sessions/${sid}`, headers: { 'X-Owner-Token': ownerToken } });
    const afterDel = await httpReq({ path: `/api/sessions/${sid}` });
    record('REG', 'DELETE enforces ownerToken & wipes session', badDel.status === 403 && okDel.status === 200 && afterDel.status === 404);

    s.send({
      type: 'session:create',
      files: [{ id: 'pf1', name: 'ok.txt', size: 4, mimeType: 'text/plain' }],
      passcode: 'GoodPass',
      mode: 'relay',
      expiry: '10m',
    });
    const pc = await s.waitFor((m) => m.type === 'session:created');
    const mpPass = buildMultipart('file', 'ok.txt', Buffer.from('test'), { fileId: 'pf1' });
    await httpReq({ method: 'POST', path: `/api/sessions/${pc.session.sessionId}/upload`, headers: { 'X-Owner-Token': pc.session.ownerToken, 'Content-Type': mpPass.contentType, 'Content-Length': String(mpPass.body.length) }, body: mpPass.body });
    const dlPassOk = await httpReq({ path: `/api/sessions/${pc.session.sessionId}/files/pf1?token=${pc.session.shareToken}&passcode=GoodPass` });
    record('REG', 'Passcode-protected relay download succeeds with valid passcode', dlPassOk.status === 200 && dlPassOk.text === 'test');
    await httpReq({ method: 'DELETE', path: `/api/sessions/${pc.session.sessionId}`, headers: { 'X-Owner-Token': pc.session.ownerToken } });

    s.close(); r.close();
  }

  // --- SPLIT-HOSTING & CORS CHECKS ---
  {
    // 1. Config URL normalization & scheme validation
    record(
      'SPLIT',
      'normalizeApiBaseUrl trims slashes and rejects invalid schemes',
      normalizeApiBaseUrl('  https://api.airbeam.example///  ') === 'https://api.airbeam.example' &&
        normalizeApiBaseUrl('http://localhost:3000/') === 'http://localhost:3000' &&
        normalizeApiBaseUrl('javascript:alert(1)') === '' &&
        normalizeApiBaseUrl('ftp://bad.example') === '' &&
        normalizeApiBaseUrl('') === '' &&
        normalizeApiBaseUrl('not-a-url') === ''
    );
    record(
      'SPLIT',
      'normalizeWsUrl trims slashes and rejects non-WS schemes',
      normalizeWsUrl('  wss://api.airbeam.example/ws///  ') === 'wss://api.airbeam.example/ws' &&
        normalizeWsUrl('ws://localhost:3000/ws/') === 'ws://localhost:3000/ws' &&
        normalizeWsUrl('https://api.airbeam.example/ws') === '' &&
        normalizeWsUrl('') === ''
    );
    record(
      'SPLIT',
      'buildApiUrl handles empty base, leading slash, and full base',
      buildApiUrl('', '/api/sessions') === '/api/sessions' &&
        buildApiUrl('', 'api/sessions') === '/api/sessions' &&
        buildApiUrl('https://api.airbeam.example', '/api/sessions') === 'https://api.airbeam.example/api/sessions' &&
        buildApiUrl('https://api.airbeam.example', 'api/sessions') === 'https://api.airbeam.example/api/sessions'
    );

    // 2. Exposed headers for Netlify origin
    const netlifyHealth = await httpReq({ path: '/api/health', headers: { Origin: NETLIFY_ORIGIN } });
    const exposeHdr = String(netlifyHealth.headers['access-control-expose-headers'] || '').toLowerCase();
    record(
      'SPLIT',
      'Allowed Netlify origin receives ACAO and exposes Retry-After + Content-Disposition',
      netlifyHealth.status === 200 &&
        netlifyHealth.headers['access-control-allow-origin'] === NETLIFY_ORIGIN &&
        exposeHdr.includes('retry-after') &&
        exposeHdr.includes('content-disposition'),
      `status=${netlifyHealth.status} expose=${exposeHdr}`
    );

    // 3. CORS OPTIONS preflights for upload, session lookup, and delete
    const preflightUpload = await httpReq({
      method: 'OPTIONS',
      path: '/api/sessions/test-id/upload',
      headers: {
        Origin: NETLIFY_ORIGIN,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'X-Owner-Token',
      },
    });
    const preflightLookup = await httpReq({
      method: 'OPTIONS',
      path: '/api/sessions/123456',
      headers: {
        Origin: NETLIFY_ORIGIN,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'X-Share-Token, X-Passcode',
      },
    });
    const preflightDelete = await httpReq({
      method: 'OPTIONS',
      path: '/api/sessions/test-id',
      headers: {
        Origin: NETLIFY_ORIGIN,
        'Access-Control-Request-Method': 'DELETE',
        'Access-Control-Request-Headers': 'X-Owner-Token',
      },
    });
    const allowHdrs = String(preflightUpload.headers['access-control-allow-headers'] || '').toLowerCase();
    const allowMethods = String(preflightUpload.headers['access-control-allow-methods'] || '').toUpperCase();
    record(
      'SPLIT',
      'OPTIONS preflight succeeds for upload, lookup, and delete from Netlify origin',
      preflightUpload.status === 204 &&
        preflightLookup.status === 204 &&
        preflightDelete.status === 204 &&
        allowHdrs.includes('x-owner-token') &&
        allowHdrs.includes('x-share-token') &&
        allowHdrs.includes('x-passcode') &&
        allowMethods.includes('POST') &&
        allowMethods.includes('GET') &&
        allowMethods.includes('DELETE'),
      `up=${preflightUpload.status} lk=${preflightLookup.status} del=${preflightDelete.status}`
    );

    // 4. Netlify origin allowed for WS upgrade
    const netlifyWs = await openWs(`ws://127.0.0.1:${TEST_PORT}/ws`, { Origin: NETLIFY_ORIGIN });
    netlifyWs.send({ type: 'ping' });
    const netlifyPong = await netlifyWs.waitFor((m) => m.type === 'pong');
    netlifyWs.close();
    record('SPLIT', 'Netlify origin allowed on WebSocket /ws upgrade', netlifyPong.type === 'pong');

    // 5. API-only production mode (when dist/index.html does not exist)
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airbeam-api-only-'));
    let apiOnlyChild = null;
    try {
      fs.copyFileSync(path.resolve('server.ts'), path.join(tmpDir, 'server.ts'));
      fs.symlinkSync(path.resolve('node_modules'), path.join(tmpDir, 'node_modules'), 'dir');
      fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ type: 'module' }));
      apiOnlyChild = spawn(process.execPath, [path.join(tmpDir, 'server.ts')], {
        cwd: tmpDir,
        env: { ...process.env, NODE_ENV: 'production', PORT: String(API_ONLY_PORT), ALLOWED_ORIGINS: NETLIFY_ORIGIN },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      for (let i = 0; i < 40; i++) {
        try {
          const h = await httpReq({ port: API_ONLY_PORT, path: '/api/health' });
          if (h.status === 200) break;
        } catch {}
        await new Promise((r) => setTimeout(r, 150));
      }
      const apiRoot = await httpReq({ port: API_ONLY_PORT, path: '/' });
      const apiMissing = await httpReq({ port: API_ONLY_PORT, path: '/does-not-exist' });
      const apiHealth = await httpReq({ port: API_ONLY_PORT, path: '/api/health', headers: { Origin: NETLIFY_ORIGIN } });
      record(
        'SPLIT',
        'API-only production mode serves JSON on / and 404 JSON on unknown routes',
        apiRoot.status === 200 &&
          JSON.parse(apiRoot.text).service === 'airbeam-api' &&
          apiMissing.status === 404 &&
          JSON.parse(apiMissing.text).error === 'Not found.' &&
          apiHealth.status === 200,
        `root=${apiRoot.status} missing=${apiMissing.status} health=${apiHealth.status}`
      );
    } finally {
      if (apiOnlyChild && apiOnlyChild.exitCode === null) {
        apiOnlyChild.kill('SIGTERM');
        await new Promise((res) => {
          const t = setTimeout(res, 2000);
          apiOnlyChild.once('exit', () => { clearTimeout(t); res(); });
        });
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
} catch (err) {
  record('SUITE', 'Fatal error', false, err.stack || err.message);
} finally {
  if (!exited) {
    child.kill('SIGTERM');
    await new Promise((res) => {
      const t = setTimeout(res, 2000);
      child.once('exit', () => { clearTimeout(t); res(); });
    });
  }
}

const failed = results.filter((x) => !x.ok);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed, ${failed.length} failed.`);
if (serverLogs.includes('Unhandled') || serverLogs.includes('RangeError: Max payload size exceeded')) {
  console.log('SERVER_STDERR_ALERT:', serverLogs);
  process.exitCode = 1;
}
if (failed.length > 0) process.exitCode = 1;
