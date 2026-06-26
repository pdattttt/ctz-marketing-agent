# CTZ Vercel Free + Supabase Cloud Staging

This runbook prepares CTZ Studio for a remote staging demo on Vercel Hobby/Free.
Use it for internal testing only. Do not treat Hobby as company production hosting.

## Safety Rules

- Vercel frontend env must contain only `VITE_` variables.
- Keep `SUPABASE_SERVICE_ROLE_KEY`, provider secrets, token encryption keys, and AI keys in Supabase Edge Function secrets.
- Use a dedicated Supabase staging project with seed/demo data first.
- Do not expose local Supabase or the local media service to the internet.
- After the first Vercel deployment, update both `VITE_APP_URL` and `CTZ_APP_ORIGIN` to the real Vercel URL, then redeploy.

## Supabase Staging

Create a Supabase Cloud project and note:

```text
Project ref: <project-ref>
Project URL: https://<project-ref>.supabase.co
Anon/publishable key: <anon-key>
Service role key: <service-role-key>
```

From the workspace root:

```powershell
npx.cmd supabase login
npx.cmd supabase link --project-ref <project-ref>
npx.cmd supabase db push
npx.cmd supabase functions deploy ctz-ai --project-ref <project-ref>
npx.cmd supabase functions deploy ctz-oauth --project-ref <project-ref>
npx.cmd supabase functions deploy ctz-products --project-ref <project-ref>
npx.cmd supabase functions deploy ctz-publish --project-ref <project-ref>
```

Set Edge Function secrets from `.env.staging.server.example`.
For a local secrets file, use a `.local` suffix so it stays ignored by git:

```powershell
Copy-Item ctz-marketing-agent\.env.staging.server.example ctz-marketing-agent\.env.staging.server.local
# Fill real values in .env.staging.server.local
npx.cmd supabase secrets set --env-file ctz-marketing-agent\.env.staging.server.local --project-ref <project-ref>
```

Seed clean demo data from the root `supabase/` seed files. Do not import production social tokens or customer data.

## Vercel Project

Import the GitHub repo into Vercel and use these settings:

```text
Framework Preset: Vite
Root Directory: ctz-marketing-agent
Install Command: npm install
Build Command: npm run build
Output Directory: dist
```

Add these environment variables to the Vercel Preview environment:

```text
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<anon-key>
VITE_SUPABASE_FUNCTIONS_URL=https://<project-ref>.supabase.co/functions/v1
VITE_APP_URL=https://<vercel-preview-url>
```

Before copying values into Vercel, you can validate a local frontend env file:

```powershell
Copy-Item ctz-marketing-agent\.env.staging.public.example ctz-marketing-agent\.env.staging.public.local
# Fill real VITE values in .env.staging.public.local
cd ctz-marketing-agent
npm.cmd run staging:check-env -- .env.staging.public.local
```

## Social Callback URLs

Register these URLs in the provider developer consoles:

```text
Facebook: https://<project-ref>.supabase.co/functions/v1/ctz-oauth/facebook/callback
TikTok:   https://<project-ref>.supabase.co/functions/v1/ctz-oauth/tiktok/callback
Google:   https://<project-ref>.supabase.co/functions/v1/ctz-oauth/youtube/callback
```

Facebook, TikTok, and YouTube publishing may still fail until each app is in the correct sandbox/review state.

## Smoke Test

1. Open the Vercel URL from another machine.
2. Sign in with a staging CTZ user.
3. Create or update a product dossier.
4. Create a campaign and run AI copy/image generation if keys are configured.
5. Upload and view media from the `ctz-media` bucket.
6. Connect each social provider with test accounts only.
7. Publish only private/unlisted test content until app review and permissions are confirmed.
