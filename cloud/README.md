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

## Notes

- Allowed websites: `https://sambhavtechs.github.io`, plus `localhost` and `127.0.0.1` for testing. To allow another site, add a plain variable `ALLOWED_ORIGINS` (comma separated) in the Worker settings.
- Limits: 50 saved projects per student, about 6 MB each. Six wrong passwords in a row lock that account for one minute.
- Sign-ins last 30 days. Changing a password signs the account out everywhere else.
- Forgot the recovery code and the password? There is no email reset by design; the account cannot be recovered.
- If the database password ever leaks, reset it in Neon and update the `DATABASE_URL` secret. Nothing else needs to change.