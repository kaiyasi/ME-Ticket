// MEC payment check. Fans pay in ME Pass with an ordinary bank send to the
// platform treasury; the relayer then fronts the same amount to the
// contract. 1 MEC = 1e8 umec (Cosmos side) = 1e18 wei (EVM side).
import { AuthError } from "./identity.js";
import { restFetch } from "./net.js";

export const WEI_PER_UMEC = 10n ** 10n;

export async function verifyPayment({ txHash, from, minWei }, { config, payments, fetchImpl = fetch }) {
  if (!/^[0-9A-Fa-f]{64}$/.test(txHash ?? "")) throw new AuthError("bad_payment", "payment tx hash required");
  const key = txHash.toUpperCase();
  if (payments.has(key)) throw new AuthError("payment_used", "payment already used");
  const res = await restFetch(`${config.cosmosRest}/cosmos/tx/v1beta1/txs/${key}`,
    { headers: { accept: "application/json", "user-agent": "me-ticket-relayer" } }, fetchImpl);
  const body = await res.json();
  const txr = body?.tx_response;
  if (!txr || txr.code !== 0) throw new AuthError("bad_payment", "payment tx not found or failed");
  let paid = 0n;
  for (const m of body.tx?.body?.messages ?? []) {
    if (m["@type"] !== "/cosmos.bank.v1beta1.MsgSend") continue;
    if (m.from_address !== from || m.to_address !== config.treasuryAddress) continue;
    for (const c of m.amount ?? []) if (c.denom === "umec") paid += BigInt(c.amount);
  }
  if (paid * WEI_PER_UMEC < minWei) throw new AuthError("underpaid", "payment is less than the price");
  return { key, paidWei: paid * WEI_PER_UMEC };
}
