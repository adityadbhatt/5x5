// worker.js — entry point for Cloudflare Worker + Assets
// Routes /api/* requests; everything else falls through to static assets.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors() });
    }

    try {
      if (path === '/api/sync') {
        if (method === 'POST') return await syncPost(request, env);
        if (method === 'GET')  return await syncGet(request, env);
      }
      if (path === '/api/withings/login')      return await withingsLogin(request, env);
      if (path === '/api/withings/callback')   return await withingsCallback(request, env);
      if (path === '/api/withings/sleep')      return await withingsSleep(request, env);
      if (path === '/api/withings/disconnect') return await withingsDisconnect(request, env);
    } catch (err) {
      return jsonResp({ error: String(err.message) }, 500);
    }

    // Static assets
    return env.ASSETS.fetch(request);
  },
};

// ── /api/sync ─────────────────────────────────────────────────────────────────

async function syncPost(request, env) {
  const body = await request.json();
  const { token, state } = body;
  if (!validToken(token)) return jsonResp({ error: 'invalid token' }, 400);
  if (!state || typeof state !== 'object') return jsonResp({ error: 'invalid state' }, 400);

  await env.SYNC_KV.put(`state:${token}`, JSON.stringify(state));

  const week = isoWeek(new Date());
  const snapKey = `snap:${token}:${week}`;
  const existing = await env.SYNC_KV.get(snapKey);
  if (!existing) await env.SYNC_KV.put(snapKey, JSON.stringify(state));

  return jsonResp({ ok: true });
}

async function syncGet(request, env) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token');
  if (!validToken(token)) return jsonResp({ error: 'invalid token' }, 400);

  const data = await env.SYNC_KV.get(`state:${token}`);
  if (!data) return jsonResp({ error: 'not found' }, 404);

  return new Response(data, { headers: { 'Content-Type': 'application/json', ...cors() } });
}

// ── /api/withings/login ───────────────────────────────────────────────────────

async function withingsLogin(request, env) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token');
  if (!validToken(token)) return new Response('Missing token', { status: 400 });

  const clientId = env.WITHINGS_CLIENT_ID;
  if (!clientId) return new Response('Withings not configured', { status: 503 });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: `${url.origin}/api/withings/callback`,
    scope: 'user.activity,user.metrics',
    state: token,
  });
  return Response.redirect(`https://account.withings.com/oauth2_user/authorize2?${params}`, 302);
}

// ── /api/withings/callback ────────────────────────────────────────────────────

async function withingsCallback(request, env) {
  const url = new URL(request.url);
  const code  = url.searchParams.get('code');
  const token = url.searchParams.get('state');
  if (!code || !token) return new Response('Missing code or state', { status: 400 });

  const clientId     = env.WITHINGS_CLIENT_ID;
  const clientSecret = env.WITHINGS_CLIENT_SECRET;
  if (!clientId || !clientSecret) return new Response('Withings not configured', { status: 503 });

  const body = new URLSearchParams({
    action: 'requesttoken', grant_type: 'authorization_code',
    client_id: clientId, client_secret: clientSecret,
    code, redirect_uri: `${url.origin}/api/withings/callback`,
  });

  const res  = await fetch('https://wbsapi.withings.net/v2/oauth2', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  });
  const data = await res.json();
  if (data.status !== 0) return Response.redirect(`${url.origin}/?withings=error`, 302);

  const { access_token, refresh_token, expires_in } = data.body;
  await env.SYNC_KV.put(
    `withings:${token}`,
    JSON.stringify({ accessToken: access_token, refreshToken: refresh_token, expiresAt: Date.now() + expires_in * 1000 })
  );
  return Response.redirect(`${url.origin}/?withings=connected`, 302);
}

// ── /api/withings/sleep ───────────────────────────────────────────────────────

async function withingsSleep(request, env) {
  const url   = new URL(request.url);
  const token = url.searchParams.get('token');
  const date  = url.searchParams.get('date');
  if (!validToken(token) || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return jsonResp({ error: 'invalid params' }, 400);
  }

  const cacheKey = `sleepcache:${token}:${date}`;
  const cached = await env.SYNC_KV.get(cacheKey, { type: 'json' });
  if (cached) return jsonResp(cached);

  const credsRaw = await env.SYNC_KV.get(`withings:${token}`);
  if (!credsRaw) return jsonResp({ error: 'not connected' }, 401);

  let creds = JSON.parse(credsRaw);
  if (Date.now() >= creds.expiresAt - 60_000) {
    creds = await withingsRefresh(creds, token, env);
    if (!creds) return jsonResp({ error: 'token refresh failed' }, 401);
  }

  const params = new URLSearchParams({
    action: 'getsummary',
    startdateymd: date,
    enddateymd: nextDay(date),
    data_fields: 'deepsleepduration,sleep_score,hr_average',
  });
  const res  = await fetch(`https://wbsapi.withings.net/v2/sleep?${params}`, {
    headers: { Authorization: `Bearer ${creds.accessToken}` },
  });
  const data = await res.json();
  if (data.status !== 0) return jsonResp({ error: 'withings error', status: data.status }, 502);

  const series = data.body?.series;
  if (!series?.length) return jsonResp({ error: 'no sleep data' }, 404);

  let totalSleepMin = 0, deepSleepMin = 0, score = null, avgHr = null;
  for (const s of series) {
    const d = s.data || {};
    if (d.deepsleepduration) deepSleepMin  += Math.round(d.deepsleepduration / 60);
    if (s.startdate && s.enddate) totalSleepMin += Math.round((s.enddate - s.startdate) / 60);
    if (d.sleep_score != null && score == null) score = d.sleep_score;
    if (d.hr_average  != null && avgHr == null) avgHr = Math.round(d.hr_average);
  }

  const result = { score, deepSleepMin, totalSleepMin, avgHr };
  await env.SYNC_KV.put(cacheKey, JSON.stringify(result), { expirationTtl: 86400 });
  return jsonResp(result);
}

async function withingsRefresh(creds, token, env) {
  const body = new URLSearchParams({
    action: 'requesttoken', grant_type: 'refresh_token',
    client_id: env.WITHINGS_CLIENT_ID, client_secret: env.WITHINGS_CLIENT_SECRET,
    refresh_token: creds.refreshToken,
  });
  try {
    const res  = await fetch('https://wbsapi.withings.net/v2/oauth2', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
    });
    const data = await res.json();
    if (data.status !== 0) return null;
    const { access_token, refresh_token, expires_in } = data.body;
    const newCreds = { accessToken: access_token, refreshToken: refresh_token, expiresAt: Date.now() + expires_in * 1000 };
    await env.SYNC_KV.put(`withings:${token}`, JSON.stringify(newCreds));
    return newCreds;
  } catch { return null; }
}

// ── /api/withings/disconnect ──────────────────────────────────────────────────

async function withingsDisconnect(request, env) {
  const url   = new URL(request.url);
  const token = url.searchParams.get('token');
  if (!validToken(token)) return jsonResp({ error: 'invalid token' }, 400);
  await env.SYNC_KV.delete(`withings:${token}`);
  return jsonResp({ ok: true });
}

// ── helpers ───────────────────────────────────────────────────────────────────

function validToken(t) { return typeof t === 'string' && t.length >= 16; }

function jsonResp(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status, headers: { 'Content-Type': 'application/json', ...cors() },
  });
}

function cors() {
  return { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
}

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return `${d.getUTCFullYear()}-W${String(Math.ceil((((d - yearStart) / 86400000) + 1) / 7)).padStart(2, '0')}`;
}

function nextDay(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
