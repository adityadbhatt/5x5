// functions/api/withings/sleep.js — fetch & cache nightly sleep summary

export async function onRequestGet({ request, env }) {
  const url   = new URL(request.url);
  const token = url.searchParams.get('token');
  const date  = url.searchParams.get('date'); // YYYY-MM-DD

  if (!token || token.length < 16 || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return json({ error: 'invalid params' }, 400);
  }

  // Check cache first (24h TTL stored as metadata)
  const cacheKey = `sleepcache:${token}:${date}`;
  const cached = await env.SYNC_KV.get(cacheKey, { type: 'json' });
  if (cached) return json(cached);

  // Load Withings credentials
  const credsRaw = await env.SYNC_KV.get(`withings:${token}`);
  if (!credsRaw) return json({ error: 'not connected' }, 401);

  let creds = JSON.parse(credsRaw);

  // Refresh access token if expired (with 60s buffer)
  if (Date.now() >= creds.expiresAt - 60_000) {
    creds = await refreshToken(creds, token, env);
    if (!creds) return json({ error: 'token refresh failed' }, 401);
  }

  // Call Withings sleep summary
  const startDate = dateToUnix(date);
  const endDate   = startDate + 86400;

  const params = new URLSearchParams({
    action:     'getsummary',
    startdateymd: date,
    enddateymd: nextDay(date),
    data_fields: 'deepsleepduration,sleep_score,breathing_disturbances_intensity,hr_average',
  });

  const res = await fetch(`https://wbsapi.withings.net/v2/sleep?${params}`, {
    headers: { Authorization: `Bearer ${creds.accessToken}` },
  });

  const data = await res.json();

  if (data.status !== 0) {
    console.error('Withings sleep error:', data.status, data.error);
    return json({ error: 'withings error', status: data.status }, 502);
  }

  const series = data.body?.series;
  if (!series || !series.length) {
    return json({ error: 'no sleep data' }, 404);
  }

  // Aggregate across all sleep periods for the night
  let totalSleepMin = 0, deepSleepMin = 0, score = null, avgHr = null;
  for (const s of series) {
    const d = s.data || {};
    if (d.deepsleepduration)  deepSleepMin  += Math.round(d.deepsleepduration  / 60);
    if (s.startdate && s.enddate) totalSleepMin += Math.round((s.enddate - s.startdate) / 60);
    if (d.sleep_score != null && score == null) score = d.sleep_score;
    if (d.hr_average  != null && avgHr == null) avgHr = Math.round(d.hr_average);
  }

  const result = { score, deepSleepMin, totalSleepMin, avgHr };

  // Cache for 24 h
  await env.SYNC_KV.put(cacheKey, JSON.stringify(result), { expirationTtl: 86400 });

  return json(result);
}

async function refreshToken(creds, token, env) {
  const clientId     = env.WITHINGS_CLIENT_ID;
  const clientSecret = env.WITHINGS_CLIENT_SECRET;

  const body = new URLSearchParams({
    action:        'requesttoken',
    grant_type:    'refresh_token',
    client_id:     clientId,
    client_secret: clientSecret,
    refresh_token: creds.refreshToken,
  });

  try {
    const res  = await fetch('https://wbsapi.withings.net/v2/oauth2', {
      method:  'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const data = await res.json();

    if (data.status !== 0) return null;

    const { access_token, refresh_token, expires_in } = data.body;
    const expiresAt = Date.now() + expires_in * 1000;
    const newCreds  = { accessToken: access_token, refreshToken: refresh_token, expiresAt };

    // MUST persist new refresh token before using new access token
    await env.SYNC_KV.put(`withings:${token}`, JSON.stringify(newCreds));
    return newCreds;
  } catch {
    return null;
  }
}

function dateToUnix(dateStr) {
  return Math.floor(new Date(dateStr + 'T00:00:00Z').getTime() / 1000);
}

function nextDay(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
