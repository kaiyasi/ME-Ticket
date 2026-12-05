// Organizations: personal ME ID accounts create organizations or join them
// by invite, with a role. The organization's wallet owns its event contracts;
// control of it is proven once by a signature. Spec: docs/specs/organizations-v1.md
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { ethers } from "ethers";
import { AuthError } from "./identity.js";
import { openDb } from "./store.js";

export const ROLES = ["owner", "admin", "staff", "viewer"];
const RANK = { owner: 4, admin: 3, staff: 2, viewer: 1 };
const SIG_TTL = 5 * 60;
const INVITE_TTL = 7 * 24 * 3600 * 1000;
const hash = (t) => createHash("sha256").update(t).digest("hex");

export const walletMessage = (name, did, ts) => `ME Ticket organization wallet\n${name}\nDID ${did}\n${ts}`;

const IMG = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const URLRE = /^https:\/\/[^\s]{3,300}$/;
const PUBLIC_KEYS = ["logo", "cover", "website", "facebook", "instagram", "youtube", "threads", "publicEmail", "supportEmail", "supportPhone", "supportHours", "faqUrl"];
const PRIVATE_KEYS = ["entityType", "legalName", "taxId", "address", "representative", "invoiceMode", "refundPolicy", "buyNotice"];

/** Validate and trim the organization profile (spec organizations-v2 §2). */
export function cleanProfile(p = {}, prev = {}) {
  const out = { ...prev };
  const s = (v, n) => String(v ?? "").trim().slice(0, n);
  const bad = (m) => { throw new AuthError("bad_request", m); };
  for (const [k, max] of [["logo", 300], ["cover", 600]]) {
    if (!(k in p)) continue;
    const v = p[k] ?? "";
    if (v && (!IMG.test(v) || v.length * 0.75 > max * 1024)) bad(`${k} must be PNG/JPEG/WebP under ${max} KB`);
    out[k] = v;
  }
  for (const k of ["website", "facebook", "instagram", "youtube", "threads", "faqUrl"]) {
    if (!(k in p)) continue;
    const v = s(p[k], 300);
    if (v && !URLRE.test(v)) bad(`${k} must be an https:// link`);
    out[k] = v;
  }
  for (const k of ["publicEmail", "supportEmail"]) {
    if (!(k in p)) continue;
    const v = s(p[k], 120);
    if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) bad(`${k} is not an email`);
    out[k] = v;
  }
  if ("supportPhone" in p) out.supportPhone = s(p.supportPhone, 40);
  if ("supportHours" in p) out.supportHours = s(p.supportHours, 80);
  if ("entityType" in p) { const v = s(p.entityType, 20); if (v && !["person", "company", "group"].includes(v)) bad("bad entityType"); out.entityType = v; }
  if ("legalName" in p) out.legalName = s(p.legalName, 120);
  if ("taxId" in p) { const v = s(p.taxId, 8); if (v && !/^\d{8}$/.test(v)) bad("taxId must be 8 digits"); out.taxId = v; }
  if ("address" in p) out.address = s(p.address, 200);
  if ("representative" in p) out.representative = s(p.representative, 60);
  if ("invoiceMode" in p) { const v = s(p.invoiceMode, 20); if (v && !["self", "none"].includes(v)) bad("bad invoiceMode"); out.invoiceMode = v; }
  if ("refundPolicy" in p) out.refundPolicy = s(p.refundPolicy, 2000);
  if ("buyNotice" in p) out.buyNotice = s(p.buyNotice, 2000);
  return out;
}
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k]).map((k) => [k, o[k]]));

function clean(o) {
  const s = (v, n) => String(v ?? "").trim().slice(0, n);
  const out = { name: s(o.name, 60), intro: s(o.intro, 400), email: s(o.email, 120) };
  if (!out.name) throw new AuthError("bad_request", "name required");
  if (out.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.email)) throw new AuthError("bad_request", "bad email");
  return out;
}

export function createOrgs({ dir, now = () => Date.now(), checkIn, ownerOf, relayerAddress }) {
  const db = openDb(dir);
  db.exec(`CREATE TABLE IF NOT EXISTS orgs (id TEXT PRIMARY KEY, name TEXT NOT NULL, intro TEXT, email TEXT, wallet TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS org_members (org_id TEXT NOT NULL, did TEXT NOT NULL, me_id TEXT NOT NULL, role TEXT NOT NULL, joined INTEGER NOT NULL, PRIMARY KEY (org_id, did));
    CREATE TABLE IF NOT EXISTS org_invites (id TEXT PRIMARY KEY, org_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, role TEXT NOT NULL, uses INTEGER NOT NULL, created_by TEXT NOT NULL, expires INTEGER NOT NULL)`);
  if (!db.prepare("PRAGMA table_info(orgs)").all().some((c) => c.name === "profile")) db.exec("ALTER TABLE orgs ADD COLUMN profile TEXT");
  const q = {
    updProfile: db.prepare("UPDATE orgs SET profile = ? WHERE id = ?"),
    delOrg: db.prepare("DELETE FROM orgs WHERE id = ?"),
    delMembers: db.prepare("DELETE FROM org_members WHERE org_id = ?"),
    delInvites: db.prepare("DELETE FROM org_invites WHERE org_id = ?"),
    org: db.prepare("SELECT * FROM orgs WHERE id = ?"),
    byWallet: db.prepare("SELECT id FROM orgs WHERE wallet = ?"),
    insOrg: db.prepare("INSERT INTO orgs (id, name, intro, email, wallet, created_by, created) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    updOrg: db.prepare("UPDATE orgs SET name = ?, intro = ?, email = ?, wallet = ? WHERE id = ?"),
    mine: db.prepare("SELECT o.*, m.role FROM org_members m JOIN orgs o ON o.id = m.org_id WHERE m.did = ? ORDER BY o.created"),
    member: db.prepare("SELECT * FROM org_members WHERE org_id = ? AND did = ?"),
    members: db.prepare("SELECT did, role, joined FROM org_members WHERE org_id = ? ORDER BY joined"),
    owners: db.prepare("SELECT COUNT(*) AS n FROM org_members WHERE org_id = ? AND role = 'owner'"),
    insMember: db.prepare("INSERT INTO org_members (org_id, did, me_id, role, joined) VALUES (?, ?, ?, ?, ?)"),
    setRole: db.prepare("UPDATE org_members SET role = ? WHERE org_id = ? AND did = ?"),
    delMember: db.prepare("DELETE FROM org_members WHERE org_id = ? AND did = ?"),
    insInvite: db.prepare("INSERT INTO org_invites (id, org_id, token_hash, role, uses, created_by, expires) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    invites: db.prepare("SELECT id, role, uses, created_by, expires FROM org_invites WHERE org_id = ? AND expires > ? AND uses > 0 ORDER BY expires DESC"),
    invite: db.prepare("SELECT * FROM org_invites WHERE token_hash = ?"),
    useInvite: db.prepare("UPDATE org_invites SET uses = uses - 1 WHERE id = ? AND uses > 0"),
    delInvite: db.prepare("DELETE FROM org_invites WHERE id = ? AND org_id = ?"),
  };
  const prof = (o) => { try { return JSON.parse(o.profile || "{}"); } catch { return {}; } };
  const view = (o) => ({ id: o.id, name: o.name, intro: o.intro, email: o.email, wallet: o.wallet, created: o.created, profile: prof(o) });
  const publicView = (o) => ({ id: o.id, name: o.name, intro: o.intro, wallet: o.wallet, profile: pick(prof(o), PUBLIC_KEYS) });

  function need(orgId, s, min) {
    const org = q.org.get(orgId);
    if (!org) throw new AuthError("not_found", "organization not found");
    const m = q.member.get(orgId, s.did);
    if (!m || RANK[m.role] < RANK[min]) throw new AuthError("forbidden", "role not allowed");
    return { org, me: m };
  }
  function proveWallet({ name, wallet, ts, signature }, s) {
    if (!ethers.isAddress(wallet)) throw new AuthError("bad_request", "bad wallet");
    if (Math.abs(now() / 1000 - Number(ts)) > SIG_TTL) throw new AuthError("expired", "signature expired");
    let who;
    try { who = ethers.verifyMessage(walletMessage(name, s.did, ts), signature); } catch { throw new AuthError("bad_signature", "bad signature"); }
    if (who.toLowerCase() !== wallet.toLowerCase()) throw new AuthError("bad_signature", "signature is not from this wallet");
    const taken = q.byWallet.get(wallet.toLowerCase());
    return taken?.id ?? null;
  }

  return {
    walletMessage,
    list(s) { return q.mine.all(s.did).map((o) => { const v = view(o); delete v.profile.cover; return { ...v, role: o.role }; }); },
    publicById(id) {
      const o = q.org.get(id);
      if (!o) throw new AuthError("not_found", "organization not found");
      return publicView(o);
    },
    publicByWallet(wallet) {
      const r = ethers.isAddress(wallet) ? q.byWallet.get(wallet.toLowerCase()) : null;
      if (!r) throw new AuthError("not_found", "organization not found");
      return publicView(q.org.get(r.id));
    },
    destroy(orgId, { confirm }, s) {
      const { org } = need(orgId, s, "owner");
      if (String(confirm ?? "").trim() !== org.name) throw new AuthError("bad_request", "type the organization name to confirm");
      db.exec("BEGIN");
      try { q.delInvites.run(orgId); q.delMembers.run(orgId); q.delOrg.run(orgId); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; }
      return { ok: true };
    },
    create(body, s) {
      const c = clean(body);
      if (proveWallet({ ...body, name: c.name }, s)) throw new AuthError("wallet_taken", "wallet already belongs to an organization");
      const id = randomUUID();
      db.exec("BEGIN");
      try {
        q.insOrg.run(id, c.name, c.intro, c.email, body.wallet.toLowerCase(), s.did, now());
        q.insMember.run(id, s.did, s.meId, "owner", now());
        db.exec("COMMIT");
      } catch (e) { db.exec("ROLLBACK"); throw e; }
      return { ...view(q.org.get(id)), role: "owner" };
    },
    get(orgId, s) {
      const { org, me } = need(orgId, s, "viewer");
      const manage = RANK[me.role] >= RANK.admin;
      return {
        org: view(org), role: me.role, relayer: typeof relayerAddress === "function" ? relayerAddress() : relayerAddress,
        members: manage ? q.members.all(orgId) : undefined,
        invites: manage ? q.invites.all(orgId, now()) : undefined,
      };
    },
    update(orgId, body, s) {
      const { org } = need(orgId, s, "owner");
      const c = clean({ ...org, ...body });
      let wallet = org.wallet;
      if (body.wallet && body.wallet.toLowerCase() !== org.wallet) {
        const taken = proveWallet({ ...body, name: c.name }, s);
        if (taken && taken !== orgId) throw new AuthError("wallet_taken", "wallet already belongs to an organization");
        wallet = body.wallet.toLowerCase();
      }
      q.updOrg.run(c.name, c.intro, c.email, wallet, orgId);
      if (body.profile && typeof body.profile === "object") q.updProfile.run(JSON.stringify(cleanProfile(body.profile, prof(org))), orgId);
      return view(q.org.get(orgId));
    },
    invite(orgId, { role, uses = 1 }, s) {
      const { me } = need(orgId, s, "admin");
      if (!ROLES.includes(role)) throw new AuthError("bad_request", "bad role");
      if (me.role !== "owner" && RANK[role] >= RANK.admin) throw new AuthError("forbidden", "admins invite staff and viewers only");
      const token = randomBytes(24).toString("base64url");
      const id = randomUUID();
      q.insInvite.run(id, orgId, hash(token), role, Math.min(Math.max(1, Number(uses) || 1), 50), s.did, now() + INVITE_TTL);
      return { id, token, role, expires: now() + INVITE_TTL };
    },
    revokeInvite(orgId, inviteId, s) { need(orgId, s, "admin"); return { ok: q.delInvite.run(inviteId, orgId).changes > 0 }; },
    preview(token) {
      const inv = q.invite.get(hash(token));
      if (!inv || inv.expires < now() || inv.uses < 1) throw new AuthError("invite_invalid", "invite expired or used");
      const org = q.org.get(inv.org_id);
      return { org: { id: org.id, name: org.name, intro: org.intro }, role: inv.role };
    },
    accept(token, s) {
      const inv = q.invite.get(hash(token));
      if (!inv || inv.expires < now() || inv.uses < 1) throw new AuthError("invite_invalid", "invite expired or used");
      if (q.member.get(inv.org_id, s.did)) throw new AuthError("already_member", "already a member");
      if (q.useInvite.run(inv.id).changes !== 1) throw new AuthError("invite_invalid", "invite used");
      q.insMember.run(inv.org_id, s.did, s.meId, inv.role, now());
      return { orgId: inv.org_id, role: inv.role };
    },
    setRole(orgId, did, role, s) {
      need(orgId, s, "owner");
      if (!ROLES.includes(role)) throw new AuthError("bad_request", "bad role");
      const m = q.member.get(orgId, did);
      if (!m) throw new AuthError("not_found", "member not found");
      if (m.role === "owner" && role !== "owner" && q.owners.get(orgId).n <= 1) throw new AuthError("last_owner", "keep at least one owner");
      q.setRole.run(role, orgId, did);
      return { ok: true };
    },
    remove(orgId, did, s) {
      const self = did === s.did;
      const { me } = need(orgId, s, self ? "viewer" : "admin");
      const m = q.member.get(orgId, did);
      if (!m) throw new AuthError("not_found", "member not found");
      if (!self && me.role !== "owner" && RANK[m.role] >= RANK.admin) throw new AuthError("forbidden", "admins remove staff and viewers only");
      if (m.role === "owner" && q.owners.get(orgId).n <= 1) throw new AuthError("last_owner", "keep at least one owner");
      q.delMember.run(orgId, did);
      return { ok: true };
    },
    async checkin(orgId, { event, tokenId, meId }, s) {
      const { org } = need(orgId, s, "staff");
      if (!ethers.isAddress(event) || !/^\d+$/.test(String(tokenId)) || !/^0x[0-9a-fA-F]{64}$/.test(String(meId))) throw new AuthError("bad_request", "bad check-in");
      if ((await ownerOf(event)).toLowerCase() !== org.wallet) throw new AuthError("forbidden", "event does not belong to this organization");
      return { txHash: await checkIn(event, tokenId, meId) };
    },
  };
}
