// Optional notifications, configured by the deploying platform. Nothing is
// sent unless the env vars are set; the core flow never depends on them.
//   Telegram: ME_NOTIFY_TG_TOKEN, ME_NOTIFY_TG_CHAT
//   Email:    ME_SMTP_URL (smtps://user:pass@host:465), ME_MAIL_FROM, ME_NOTIFY_EMAIL (ops inbox)
export function createNotifier(env = process.env, { fetchImpl = fetch, mailer } = {}) {
  const tg = env.ME_NOTIFY_TG_TOKEN && env.ME_NOTIFY_TG_CHAT ? { token: env.ME_NOTIFY_TG_TOKEN, chat: env.ME_NOTIFY_TG_CHAT } : null;
  const smtp = env.ME_SMTP_URL && env.ME_MAIL_FROM ? env.ME_SMTP_URL : null;
  let transport = mailer ?? null;
  const mail = async (to, subject, text) => {
    if (!smtp && !mailer) return false;
    if (!transport) transport = (await import("nodemailer")).default.createTransport(smtp);
    await transport.sendMail({ from: env.ME_MAIL_FROM, to, subject, text });
    return true;
  };
  return {
    channels: [tg && "telegram", (smtp || mailer) && "email"].filter(Boolean),
    /** Ops alert to every configured channel. Never throws. */
    async alert(subject, text) {
      const jobs = [];
      if (tg) jobs.push(fetchImpl(`https://api.telegram.org/bot${tg.token}/sendMessage`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: tg.chat, text: `${subject}\n${text}` }),
      }));
      if (env.ME_NOTIFY_EMAIL) jobs.push(mail(env.ME_NOTIFY_EMAIL, subject, text));
      const r = await Promise.allSettled(jobs);
      for (const x of r) if (x.status === "rejected") console.error("notify failed:", x.reason?.message ?? x.reason);
      return r.filter((x) => x.status === "fulfilled").length;
    },
    /** Fan email (e.g. draw result); false when email is not configured. */
    async email(to, subject, text) {
      try { return await mail(to, subject, text); } catch (e) { console.error("mail failed:", e.message); return false; }
    },
  };
}

/** Alert only when health flips, not on every failing check. */
export function healthWatch(notifier, name = "ME Ticket") {
  let last = true;
  return async (result) => {
    if (result.ok === last) return false;
    last = result.ok;
    const bad = Object.entries(result).filter(([k, v]) => k !== "ok" && v === false).map(([k]) => k).join(", ");
    await notifier.alert(result.ok ? `✅ ${name} 已恢復` : `⚠️ ${name} 異常`, result.ok ? "所有檢查正常。" : `失敗項目：${bad}`);
    return true;
  };
}
