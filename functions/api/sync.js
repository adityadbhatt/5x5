// functions/api/sync.js — Cloudflare Pages Function

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const { token, state } = body;

    if (!token || typeof token !== 'string' || token.length < 16) {
      return json({ error: 'invalid token' }, 400);
    }

    if (!state || typeof state !== 'object') {
      return json({ error: 'invalid state' }, 400);
    }

    const key = `state:${token}`;
    await env.SYNC_KV.put(key, JSON.stringify(state));

    // Weekly snapshot (keyed by ISO week)
    const now = new Date();
    const week = isoWeek(now);
    const snapKey = `snap:${token}:${week}`;
    const existing = await env.SYNC_KV.get(snapKey);
    if (!existing) {
      await env.SYNC_KV.put(snapKey, JSON.stringify(state));
    }

    return json({ ok: true });
  } catch (err) {
    return json({ error: String(err.message) }, 500);
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token');

  if (!token || token.length < 16) {
    return json({ error: 'invalid token' }, 400);
  }

  const data = await env.SYNC_KV.get(`state:${token}`);
  if (!data) return json({ error: 'not found' }, 404);

  return new Response(data, {
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };
}

export async function onRequestOptions() {
  return new Response(null, { headers: corsHeaders() });
}
