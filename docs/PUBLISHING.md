# Publishing Early Bids Get Work — the short version

You never build or host anything yourself. GitHub builds the installers for you.

## Every release (about 2 minutes of your time)
1. Make sure the **Check** run on GitHub is green for the latest commit.
2. Set the version: edit `"version"` in `package.json` (for example `0.1.1`) and commit.
3. Tag and push: `git tag v0.1.1 && git push origin v0.1.1`
4. Wait ~10 minutes. GitHub (Actions → **Release**) builds `Early Bids Get Work Setup x.y.z.exe` (Windows) and the `.dmg` (Mac) and puts them in a **draft Release**.
5. Open the draft on GitHub, download the installer, install it on a clean computer, click through the first-run steps, then press **Publish release**. The release page is your download link.

## What your beta testers (v1: you) do
Download the `.exe`, double-click, finish the setup steps. Data stays in the user's own app-data folder; there is no account and no server. Uninstalling keeps the data unless the user deletes it.

## Until the installer is signed
Windows shows "Windows protected your PC" and macOS says the app is from an unidentified developer. For your own beta: **More info → Run anyway** (Windows) or right-click → Open (Mac). Before selling to others, add signing (see `commercial-release` skill): put the certificate in the repository secrets `CSC_LINK` and `CSC_KEY_PASSWORD`; the workflow already uses them when present.

## Running it without an installer (developers)
`npm install` then `npm run desktop` (window) or `npm run dev` (browser). `npm run pack` makes an unpacked app in `release/` to inspect.

## Hosting a website later
The marketing preview is the static prototype: `npm run build:prototype` and upload `dist/prototype` to any static host (it is already set up for Netlify through `netlify.toml`).
