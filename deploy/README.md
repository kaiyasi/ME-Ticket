# Deploy (Docker Compose)

Files here are the live config of the preview host, without secrets.

- `compose.yml`, `nginx.conf`, `security-headers.conf`: copy next to `web/` and `backend/`.
- `.env.example`: variable names; real values live only in the protected vault.
- `backup.sh`: online SQLite backup, 14-day retention. Schedule: `17 3 * * * <dir>/backup.sh >> <dir>/backup.log 2>&1`.
- `monitor.sh`: fails (exit 1) when `/health/deep` reports a problem; pipe to any notifier.

Web deploy: extract the static export into `web.next`, `cp -an web/_next/static/. web.next/_next/static/`,
swap the directories, then **`docker compose restart web`** (the bind mount keeps the old directory otherwise).
Backend deploy: copy `backend/src`, then `docker compose up -d --force-recreate relayer`.
