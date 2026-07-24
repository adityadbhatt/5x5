// functions/api/withings/callback.js — exchange code, store tokens, redirect

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const code  = url.searchParams.get('code');
  const token = url.searchParams.get('state'); // sync token passed as OAuth state

  if (!code || !token) {
    return new Response('Missing code or state', { status: 400 });
  }

  const clientId     = env.WITHINGS_CLIENT_ID;
  const clientSecret = env.WITHINGS_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return new Response('Withings not configured', { status: 503 });
  }

  const callbackUrl = `${url.origin}/api/withings/callback`;

  // Exchange code for tokens
  const body = new URLSearchParams({
    action:        'requesttoken',
    grant_type:    'authorization_code',
    client_id:     clientId,
    client_secret: clientSecret,
    code,
    redirect_uri:  callbackUrl,
  });

  const res = await fetch('https://wbsapi.withings.net/v2/oauth2', {
    method:  'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  const data = await res.json();

  if (data.status !== 0) {
    console.error('Withings token error:', data);
    return Response.redirect(`${url.origin}/?withings=error`, 302);
  }

  const { access_token, refresh_token, expires_in } = data.body;
  const expiresAt = Date.now() + expires_in * 1000;

  await env.SYNC_KV.put(
    `withings:${token}`,
    JSON.stringify({ accessToken: access_token, refreshToken: refresh_token, expiresAt })
  );

  return Response.redirect(`${url.origin}/?withings=connected`, 302);
}
