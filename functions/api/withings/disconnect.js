// functions/api/withings/disconnect.js — remove KV entry

export async function onRequestPost({ request, env }) {
  const url   = new URL(request.url);
  const token = url.searchParams.get('token');

  if (!token || token.length < 16) {
    return new Response('invalid token', { status: 400 });
  }

  await env.SYNC_KV.delete(`withings:${token}`);
  return new Response(JSON.stringify({ ok: true }), {
    headers: { 'Content-Type': 'application/json' },
  });
}
