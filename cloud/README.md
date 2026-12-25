# Online accounts (Cloudflare Worker + Neon)

This makes accounts and saved projects follow students to any computer. Without it, TechSparx keeps everything in the one browser, as before.

How it fits together: the website talks to a small Worker. Only the Worker knows the database password, kept as an encrypted Cloudflare secret. The website never has it, and the browser never sends a real password, only a one-way fingerprint of it.

## Set it up (about 10 minutes)

1. In Neon, reset the `neondb_owner` password and copy the new **pooled connection string**. Keep it private. Never paste it into chat, a file in this repo, or `config.js`.
2. Go to <https://dash.cloudflare.com>, then **Workers & Pages**, then **Create**, then **Create Worker**. Name it `techsparx-cloud` and click **Deploy**.
3. Click **Edit code**. Delete the sample code, paste in all of `cloud/worker.js`, and click **Deploy**.
4. Open the Worker's **Settings**, then **Variables and Secrets**, then **Add**:
   - Type: **Secret**
   - Name: `DATABASE_URL`
   - Value: the new connection string from step 1
   Click **Deploy**. After saving, nobody can read the value back.
5. Copy the Worker's address (it looks like `https://techsparx-cloud.yourname.workers.dev`).
6. Put that address in `config.js` as `CLOUD_URL`, then commit and push. The address is public and safe to share.

The tables are created automatically the first time someone signs up.

## Sign in with Google, GitHub or Microsoft (optional)

Each service is separate: set up any one, two or all three. A "Continue with ..." button only appears for a service that has both of its secrets. Signed-out students get a made-up username (like `Maker4821`), and signed-in students can **link** a service to their existing account. The Worker keeps no name, email or picture, only the service's private ID number.

Use this **callback address** below (replace the host with your Worker's address): `https://techsparx-api.sambhavc2013.workers.dev/social/callback/NAME`, where NAME is `google`, `github` or `microsoft`.

For each service, add two **Secrets** in the Worker's **Settings → Variables and Secrets** (names in capitals), then **Deploy**:

| Service | Create the app at | Secrets |
|---|---|---|
| Google | <https://console.cloud.google.com/apis/credentials> → *Create credentials* → *OAuth client ID* → *Web application*. Add the callback as an **Authorized redirect URI**. (First time: fill in the *OAuth consent screen*, type **External**.) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| GitHub | <https://github.com/settings/developers> → *OAuth Apps* → *New OAuth App*. Homepage: your site. **Authorization callback URL**: the callback. Then *Generate a new client secret*. | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| Microsoft | <https://entra.microsoft.com> → *App registrations* → *New registration*. Supported account types: **any organizational directory and personal Microsoft accounts**. Redirect URI type **Web** = the callback. Then *Certificates & secrets* → *New client secret* (copy the **Value**). The client ID is the *Application (client) ID*. | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` |

Optional: add a secret `STATE_SECRET` (any long random text) to sign the sign-in links. Without it the Worker uses the database secret.

Redeploy the Worker with the new `cloud/worker.js` first, since the buttons come from it. The new tables and columns are added automatically.

## Working together live (up to 5 people)

Live sharing needs one extra part on the server: a place where each shared project lives while people build it (a Cloudflare *Durable Object* called `Room`). The Cloudflare code editor cannot set that up, so use the deploy script instead. From now on it is also the easiest way to update the Worker.

1. Make an API token: <https://dash.cloudflare.com/profile/api-tokens> → **Create Token** → template **Edit Cloudflare Workers** → **Use template**. Under *Account Resources* pick your account, under *Zone Resources* pick **All zones**. **Continue to summary** → **Create Token**. Copy it (it is shown once).
2. Find your **Account ID**: <https://dash.cloudflare.com> → **Workers & Pages**; it is on the right side of the page.
3. In VS Code, open a terminal in the TechSparx folder and run:
   `powershell -ExecutionPolicy Bypass -File cloud\deploy.ps1`
   Paste the Account ID, then the token (the typing stays hidden). Nothing is saved.
4. It should end with `Done. The Worker now has: ... DATABASE_URL ... ROOMS ...`. Your secrets are kept.

To update the Worker later, run the same script again. The token can be deleted afterwards and made again when needed.

How it works: **Share → Work Together → Start sharing** turns the project on screen into a shared room and gives an invite link. Friends open the link and sign in. Everyone's shapes, moves, colours and deletions appear for the others within a second, faces show in the top bar, and there is a chat. Undo only takes back your own changes. Free plan limits apply (about 100,000 live messages a day across everyone).

## Friends, direct chat and roles (admin, beta testers)

Signed-in students get a **Friends** button in the top bar: a list of friends (online or not), friend requests, and a search to add people by username. **Chat** next to a friend opens the usual chat panel on a direct chat with them. It is a `Room` like a shared project's, named `dm_<id>_<id>` after the two friends, so it uses the same live connection and keeps the last 100 messages. Friends can chat whenever they like, without building together.

Roles: every account starts as `user`. An admin can make an account a `beta_tester` (or a `user` again) in the **Admin** panel, which only admins see (in the Friends drawer). Admins are set on the server, not in the database:

1. In the Worker's **Settings → Variables and Secrets**, add a **Secret** named `ADMIN_USERNAME` whose value is your TechSparx username (several: separate them with commas). Accounts have usernames, not email addresses, so this is a username.
2. Run `cloud\deploy.ps1` again so the Worker has the new code. The new tables (`friend_requests`, `friendships`) and columns (`users.role`, `users.uid`, `users.last_seen`) are added automatically.
3. Sign out and in again (or reload). Your name gets an **ADMIN** badge.

To keep a feature for beta testers only: in the page, add `data-beta` to its button (or `data-admin` for admins only); in the Worker, start its route with `allow(env, user, 'beta')`. The page check only hides things; the server check is the one that counts.

**Unread messages** are kept in a `dm_unread` table: the `Room` adds to it for each friend message, `ping` (every 15 seconds) returns the counts, and `dmread` clears them. Run `cloud\deploy.ps1` after updating.

**Computer vision** (Scan and Hands) is beta-only, checked in the page because it runs entirely in the browser. **Scapes** are open to everyone: the `scapecode` route needs no sign-in.

**Profiles and badges** need the Worker updated too (run `cloud\deploy.ps1`). New `users` columns are added by themselves: `bio`, `banner`, `build_seconds`, `build_reported`, `messages`, `shares`. Routes: `profile` (anyone signed in can look at anyone's card), `profileedit`, `buildtime`, `profileimage` and `adminclearimages`. Photos and banner pictures are kept in the `user_images` table (checked to be real PNG, JPG, WebP or GIF; 1 MB and 3 MB at most) and served as plain pictures at `/img/<uid>/avatar` and `/img/<uid>/banner`; `users.avatar_v` and `banner_v` change the link when a picture changes, so browsers keep them for good. `users.effect` is the chosen profile effect, and `avatar_crop` / `banner_crop` say which part of an animated GIF to show (still pictures are cropped in the browser before upload). Until the Worker is updated, the profile card says so and does not pretend to save photos, banners or effects. Building time is sent by the page every 5 minutes; the server never adds more than the time since the last report, or more than 10 minutes at once. Chat messages and shared projects are counted by the `Room` itself (each person once per shared project, once someone else is in it), so the page cannot inflate them.

Online means TechSparx was open in the last minute and a half (the page checks in every 45 seconds). Messages sent while a friend is away wait in the chat; they see them the next time they open it.

## Notes

- Allowed websites: `https://sambhavtechs.github.io`, plus `localhost` and `127.0.0.1` for testing. To allow another site, add a plain variable `ALLOWED_ORIGINS` (comma separated) in the Worker settings.
- Limits: 50 saved projects per student, about 6 MB each. Six wrong passwords in a row lock that account for one minute.
- Sign-ins last 30 days. Changing a password signs the account out everywhere else.
- Forgot the recovery code and the password? There is no email reset by design; the account cannot be recovered.
- If the database password ever leaks, reset it in Neon and update the `DATABASE_URL` secret. Nothing else needs to change.
**Game Pack sync codes** need the Worker updated (run `cloud\deploy.ps1`). `packput` (signed in) keeps one build for each person for 30 minutes in the `packs` table, 4 MB at most, and `GET /pack/TX-XXXX` hands it to anyone with the code. An internet address gets 40 tries every ten minutes (`pack_reads`). Until the Worker is updated, the window says so and the `.glb` still works.
