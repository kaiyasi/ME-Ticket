# Deploy (Docker Compose)

Files here are the live config of the preview host, without secrets.

- `compose.yml`, `nginx.conf`, `security-headers.conf`: copy next to `web/` and `backend/`.
- `.env.example`: variable names; real values live only in the protected vault.
- `backup.sh`: online SQLite backup, 14-day retention. Schedule: `17 3 * * * <dir>/backup.sh >> <dir>/backup.log 2>&1`.
- `monitor.sh`: fails (exit 1) when `/health/deep` reports a problem; pipe to any notifier.

Web deploy: extract the static export into `web.next`, `cp -an web/_next/static/. web.next/_next/static/`,
swap the directories, then **`docker compose restart web`** (the bind mount keeps the old directory otherwise).
Backend deploy: copy `backend/src`, then `docker compose up -d --force-recreate relayer`.

## 正式部署必做（平臺方）

1. **金鑰各自獨立**：示範站為了比賽提交方便，合約 owner 與 relayer 共用一把測試金鑰。正式部署時：
   - 合約 owner 用平臺方的多簽或冷錢包；
   - `ME_RELAYER_KEY` 用專用熱錢包，只放手續費；
   - `ME_DEPOSIT_SEED`、`ME_ENTRY_SECRET` 各自隨機產生，放在 vault。
2. **通知（選用）**：
   - Telegram：`ME_NOTIFY_TG_TOKEN`、`ME_NOTIFY_TG_CHAT`。
   - Email：`ME_SMTP_URL`、`ME_MAIL_FROM`、`ME_NOTIFY_EMAIL`。
   - 沒設定就不會寄送。
3. **品牌（選用）**：建置前端時設 `NEXT_PUBLIC_BRAND_*`，見 `frontend/src/brand.ts`。
4. **備份排程**：用 cron 執行 `backup.sh`。
