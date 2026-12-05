'use client';
// Organization API (spec docs/specs/organizations-v1.md).
export type Role = 'owner' | 'admin' | 'staff' | 'viewer';
export const ROLE_LABEL: Record<Role, string> = { owner: '擁有者', admin: '管理者', staff: '驗票人員', viewer: '檢視者' };
export const ROLE_DESC: Record<Role, string> = {
  owner: '全部權限，含成員管理、組織資料與收款錢包',
  admin: '活動營運：開獎、售票、座位、獎勵、結算；可邀請驗票人員與檢視者',
  staff: '只能使用入場驗票',
  viewer: '只能查看活動數據與紀錄',
};
export const RANK: Record<Role, number> = { owner: 4, admin: 3, staff: 2, viewer: 1 };
export type OrgProfile = Partial<Record<'logo' | 'cover' | 'website' | 'facebook' | 'instagram' | 'youtube' | 'threads' | 'publicEmail' | 'supportEmail' | 'supportPhone' | 'supportHours' | 'faqUrl'
  | 'entityType' | 'legalName' | 'taxId' | 'address' | 'representative' | 'invoiceMode' | 'refundPolicy' | 'buyNotice', string>>;
export type Org = { id: string; name: string; intro: string; email: string; wallet: string; created: number; role?: Role; profile?: OrgProfile };
export type PublicOrg = { id: string; name: string; intro: string; wallet: string; profile: OrgProfile };
export type Member = { did: string; role: Role; joined: number };
export type Invite = { id: string; role: Role; uses: number; created_by: string; expires: number };
export type OrgDetail = { org: Org; role: Role; relayer: string; members?: Member[]; invites?: Invite[] };

const MSG: Record<string, string> = {
  session_expired: '登入已過期，請重新登入。', forbidden: '你的角色沒有這個權限。', not_found: '找不到這個組織或成員。',
  wallet_taken: '這個錢包已經綁定其他組織。', bad_signature: '錢包簽章驗證失敗，請確認私鑰是這個收款錢包的。',
  expired: '簽章已過期，請重試。', invite_invalid: '邀請連結已失效或已被使用。', already_member: '你已經是這個組織的成員。',
  last_owner: '組織至少要保留一位擁有者。', bad_request: '資料格式不正確。',
};
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method, credentials: 'same-origin',
    headers: { 'x-me-ticket': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(MSG[j.error] ?? j.message ?? `錯誤 ${r.status}`);
  return j as T;
}
export const walletMessage = (name: string, did: string, ts: number) => `ME Ticket organization wallet\n${name}\nDID ${did}\n${ts}`;
