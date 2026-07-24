# 5×5 Tracker

Local-first StrongLifts 5×5 PWA. Fully offline after first visit. Syncs to Cloudflare KV. Optional Withings sleep integration.

## Deploy

### 1. Create GitHub repo & connect to Cloudflare Pages

1. Create a new GitHub repo and push this directory.
2. Go to [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Select your repo. Set:
   - **Build command**: *(leave blank)*
   - **Deploy command**: `npx wrangler deploy`
4. Click **Save and Deploy**. The first deploy will fail until you complete step 2 below.

### 2. Create KV namespace & bind it

1. In Cloudflare Dashboard → **Workers & Pages** → **KV** → **Create a namespace**.
2. Name it `fivex5-kv` (or anything you like). Copy the **Namespace ID**.
3. Open `wrangler.jsonc` and replace `<PASTE_KV_NAMESPACE_ID_HERE>` with the copied ID.
4. Commit and push. The next deploy will succeed.

### 3. Connect Withings (optional)

1. Register an app at [Withings Developer Portal](https://developer.withings.com/dashboard/).
   - Application type: **Public**
   - Callback URL: `https://<your-pages-domain>/api/withings/callback`
2. In Cloudflare Dashboard → your Pages project → **Settings** → **Environment variables**, add:
   - `WITHINGS_CLIENT_ID` = your Withings application client ID
   - `WITHINGS_CLIENT_SECRET` = your Withings application client secret
3. Redeploy (or trigger manually).
4. Open the app → **Settings** → **Connect Withings**.

### 4. Install to phone home screen

- **iOS (Safari)**: Open `https://<your-pages-domain>` → Share → **Add to Home Screen**
- **Android (Chrome)**: Open the URL → menu → **Add to Home Screen** (or tap the install banner)

The app works fully offline after the first load.

### 5. Restore on a new phone

1. Install the app on the new phone (step 4).
2. Go to **Settings** — note the new sync token is different.
3. On the old phone (or in any browser), open **Settings** → **Export JSON**.
4. On the new phone, open **Settings** → **Import JSON** and select the exported file.
   - Alternatively, if you know the old token: fetch `https://<domain>/api/sync?token=<old-token>`, save the JSON, import it on the new phone.
5. Update the sync token in the imported state to the new phone's token, or just use **Sync now** after import (the old token will still sync to cloud; you can run them in parallel).

## Local development

```bash
npm install -g wrangler
wrangler dev
```

Open `http://localhost:8787`.

## Run tests

```bash
node tests/logic.test.js
```

## Generate icons

```bash
node gen-icons.js
```

## Architecture notes

- All state lives in `localStorage` under key `fivex5.state` as a single JSON document.
- `logic.js` has no DOM access — all program rules (progression, warmup, plate calc) live there and are tested in Node.
- `/api/sync` (POST/GET) uses last-write-wins; single device, no merge needed.
- Withings refresh tokens are single-use. If a KV write fails during rotation the connection is orphaned — fix by tapping **Reconnect Withings** in Settings.
- The service worker caches the app shell; all `/api/*` requests go network-only.
