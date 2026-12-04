# Deployment

The app is a static Vite build hosted on Vercel. No server runs in production and no environment variables are needed.

## Build settings

| Setting | Value |
|---|---|
| Framework preset | Vite |
| Install command | `npm ci` (Vercel default when `package-lock.json` is present) |
| Build command | `npm run build` (also set in `vercel.json`) |
| Output directory | `dist` (also set in `vercel.json`) |
| Node.js version | 22.12 or newer (`engines` in `package.json`; 24.x works) |

## Option A: Vercel dashboard (recommended)

1. Sign in to vercel.com with the GitHub account that owns `jegadeesh17/BangkokPlotStudio`. When Vercel asks, grant it access to that private repository.
2. Choose **Add New > Project**, pick `BangkokPlotStudio` and click **Import**.
3. Check that the framework preset is **Vite** and the build and output settings match the table above.
4. Click **Deploy**. The first build produces a `*.vercel.app` URL.

Once the project is linked, each push to `main` deploys to production automatically.

## Option B: Vercel CLI

Run these from the repository root. `npx` fetches the CLI without a global install.

```bash
npx vercel login    # once, to sign in
npx vercel          # preview deployment; the first run asks you to link or create the project
npx vercel --prod   # production deployment
```

Deploy from a clean checkout of `main` so the live URL matches committed code. The CLI uploads the local directory, so uncommitted changes would ship too.

## Make the production URL public

Deployment protection must be off for production, or visitors see a Vercel sign-in page instead of the map.

1. Open the project in the Vercel dashboard and go to **Settings > Deployment Protection**.
2. Turn protection off for **Production** deployments. Vercel's labels change from time to time, so look for the production option and set it to none.

## Confirm the URL loads

1. Open the production URL in a private (incognito) window, signed out of Vercel and GitHub.
2. Expected: a map of Sukhumvit Soi 16-24 in Bangkok on the left and a side panel on the right headed "Bangkok Plot Studio" (on a phone-width screen the panel sits below the map), grey 3D buildings at zoom 16 with a 60 degree tilt, a navigation control at the top right of the map and the map attribution at the bottom right.
3. From a terminal, `curl -I https://<your-url>` should return `HTTP/2 200`. A `401` means deployment protection is still on.

## Roll back

In the Vercel dashboard, open **Deployments**, choose the last good deployment, open its menu and select **Promote to Production**. The previous build goes live again without a rebuild.

## Local development

```bash
npm ci
npm run dev        # http://localhost:5173
npm run build      # type-check, then build to dist/
npm run preview    # serves dist/ at http://localhost:4173
npm test
```

## Environment variables

None are required. The map style and tiles are fetched from `tiles.openfreemap.org` in the browser without an API key.
