# Going live: pack sharing

The game already runs on GitHub Pages. This puts the pack server ([server/](../server/)) online so creators can sign in with GitHub, publish from the Forge, and browse, like, remix and report packs in the gallery. Until it's done, the live game simply hides those screens.

**What you'll end up with**

| | Address (example) | Where it runs |
|---|---|---|
| The game | `https://play.fightforge.gg` | GitHub Pages, as today |
| The pack server | `https://api.fightforge.gg` | Fly.io, one small machine with a 1 GB disk |

Replace `fightforge.gg` everywhere below with the domain you buy, and `fight-forge-api` with your Fly app name if you change it.

**Why one domain for both:** sign-in is a cookie set by the server. Safari and Firefox block cookies between unrelated sites (`github.io` and `fly.dev`), so with the free addresses sign-in only works in Chrome. Two subdomains of one domain are the same site, so the cookie works in every browser.

**Cost:** the domain is about $10 to $15 a year. Fly.io bills by use: this server sleeps when nobody is using it, so expect roughly $2 to $5 a month, mostly the disk and the machine while awake. Fly asks for a card when you sign up.

**Time:** about 45 minutes, most of it waiting for DNS.

---

## 1. Buy the domain

Any registrar works (Cloudflare Registrar, Porkbun and Namecheap are cheap and simple). You'll only need its DNS settings page, to add two records.

## 2. Create the server on Fly.io

1. Install `flyctl`: <https://fly.io/docs/flyctl/install/>.
2. Sign up and sign in: `fly auth signup` (or `fly auth login`).
3. In a clone of this repository, from its top folder:

   ```sh
   fly apps create fight-forge-api           # pick another name if it's taken, and put it in fly.toml
   fly volumes create ff_data --size 1 --region iad --yes
   fly deploy
   ```

   `iad` is Virginia. If most players are elsewhere, choose a region from `fly platform regions` and change `primary_region` in `fly.toml` to match.

4. Check it: open `https://fight-forge-api.fly.dev/health`. You should see `{"ok":true}`.

## 3. Point the domain at both

In your registrar's DNS settings, add:

| Type | Name | Value |
|---|---|---|
| CNAME | `play` | `hynding.github.io` |
| CNAME | `api` | `fight-forge-api.fly.dev` |

Then:

1. **Server certificate:** run `fly certs add api.fightforge.gg`. Check `fly certs show api.fightforge.gg` until it says the certificate is issued (usually a few minutes).
2. **Game domain:** in the repository's Settings → Pages, set Custom domain to `play.fightforge.gg` and save. Once the check passes, tick **Enforce HTTPS**.
3. **Serve the game from the top of the domain:** in Settings → Secrets and variables → Actions → **Variables**, add `BASE_PATH` = `/`. (Without a custom domain the game lives under `/fight-forge/`; with one it's at `/`.)

The old `hynding.github.io/fight-forge/` address redirects to the new one by itself.

## 4. Create the GitHub sign-in app

1. On GitHub: Settings → Developer settings → OAuth Apps → **New OAuth App**.
   - Application name: `Fight Forge`
   - Homepage URL: `https://play.fightforge.gg`
   - Authorization callback URL: `https://api.fightforge.gg/auth/github/callback`
2. Register it, then **Generate a new client secret**.
3. Give both to the server (they're stored by Fly, never in the repository):

   ```sh
   fly secrets set GITHUB_CLIENT_ID=<client id> GITHUB_CLIENT_SECRET=<client secret>
   ```

## 5. Tell the server and the game where each other are

1. In `fly.toml`, set:

   ```toml
   ALLOWED_ORIGINS = "https://play.fightforge.gg"
   PUBLIC_URL = "https://api.fightforge.gg"
   ```

   Commit that to `main` (or ask Claude to), then run `fly deploy` once more. `ADMINS = "github:hynding"` already makes you a moderator; add more as a comma-separated list.

2. In Settings → Secrets and variables → Actions → **Variables**, add `VITE_API_URL` = `https://api.fightforge.gg`.
3. In the Actions tab, run the **Deploy** workflow (Run workflow, on `main`) so the game is rebuilt with the server's address.

## 6. Let server changes deploy themselves (optional, recommended)

```sh
fly tokens create deploy
```

Add the token as a repository **secret** named `FLY_API_TOKEN` (Settings → Secrets and variables → Actions → Secrets). From then on, the **Deploy API** workflow runs the server's tests and deploys it whenever a change to the server reaches `main`. Without the secret, that workflow does nothing.

## 7. Check it works

1. Open `https://play.fightforge.gg`. The start menu shows **BROWSE PACKS**.
2. Open the Forge, make or pick a pack, and on its pack page, under Publish online, **Sign in with GitHub**, then **Publish**.
3. In a private window (and ideally Safari or Firefox), open BROWSE PACKS: the pack is there and plays.

## Looking after it

- **Backups:** Fly snapshots the `ff_data` disk every day and keeps 5 days (`fly volumes list`, then `fly volumes snapshots list <volume id>`). To keep copies yourself, `fly ssh sftp get /data/fight-forge.db` downloads the database.
- **Logs:** `fly logs`.
- **Moderation:** sign in as an admin and use the Reports panel in the gallery.
- **First visit after a quiet spell** takes a second or two while the machine wakes. To keep it always on, set `min_machines_running = 1` in `fly.toml` (costs a little more).
- **All server settings** are listed in [server/README.md](../server/README.md).

---

## Without a domain

Everything above works with the free addresses too: skip step 3, use `https://hynding.github.io` as `ALLOWED_ORIGINS` and the Homepage URL, `https://fight-forge-api.fly.dev` as `PUBLIC_URL`, `VITE_API_URL` and in the callback URL, and add `CROSS_SITE = "1"` to `fly.toml`'s `[env]`. Sign-in will then work in Chrome but not in Safari or Firefox; browsing and playing packs works everywhere.
