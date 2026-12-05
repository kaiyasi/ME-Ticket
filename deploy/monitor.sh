#!/bin/sh
# Uptime check for ME Ticket. Exit 1 and print the failing flags when the
# deep health check fails (chain RPC, relayer balance >= 5x floor, KYC API).
# Hook the output to any notifier, e.g. cron + ntfy / Telegram / mail:
#   */5 * * * * ~/apps/me-ticket-preview/monitor.sh || curl -d "ME Ticket down" ntfy.sh/<topic>
URL=${ME_TICKET_URL:-https://ticket.serelix.xyz}
out=$(curl -fsS --max-time 20 "$URL/health/deep") && exit 0
echo "$(date -Is) ME Ticket health failed: ${out:-unreachable}"
exit 1
