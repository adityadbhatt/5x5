// functions/api/withings/login.js — redirect to Withings OAuth2

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token');

  if (!token || token.length < 16) {
    return new Response('Missing or invalid token', { status: 400 });
  }

  const clientId = env.WITHINGS_CLIENT_ID;
  if (!clientId) {
    return new Response('Withings not configured', { status: 503 });
  }

  const callbackUrl = `${url.origin}/api/withings/callback`;

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: callbackUrl,
    scope: 'user.activity,user.metrics',
    state: token,
  });

  return Response.redirect(
    `https://account.withings.com/oauth2_user/authorize2?${params}`,
    302
  );
}
