// ADR-036 off-chain signature verification (the "sign arbitrary data"
// standard used by Cosmos wallets such as Keplr's signArbitrary). The fan
// signs a JSON request in ME Pass; we rebuild the exact amino sign doc and
// check the secp256k1 signature against the public key it was made with.
import { serializeSignDoc, pubkeyToAddress, encodeSecp256k1Pubkey } from "@cosmjs/amino";
import { Secp256k1, Secp256k1Signature, sha256, keccak256 } from "@cosmjs/crypto";
import { fromBase64, toBase64, toUtf8, toBech32 } from "@cosmjs/encoding";

export function adr036SignDoc(signer, data) {
  return {
    chain_id: "",
    account_number: "0",
    sequence: "0",
    fee: { gas: "0", amount: [] },
    msgs: [{ type: "sign/MsgSignData", value: { signer, data: toBase64(toUtf8(data)) } }],
    memo: "",
  };
}

/** Ethermint-style (eth_secp256k1) address: last 20 bytes of keccak256 of
 * the uncompressed key. ME Network addresses are of this kind: me1pvry...
 * is the bech32 form of the EVM address 0x0B06...2345 of the same key. */
export function ethStyleAddress(compressedPk, prefix = "me") {
  const full = Secp256k1.uncompressPubkey(compressedPk);
  return toBech32(prefix, keccak256(full.slice(1)).slice(-20));
}

/**
 * @param {{signer:string, pubkey:string, signature:string, data:string}} p
 *   pubkey: base64 compressed secp256k1 key; signature: base64 64-byte r||s.
 * @returns {boolean} true only if the signature is valid AND the pubkey
 *   hashes to the claimed signer address. Both key kinds are accepted:
 *   eth_secp256k1 (keccak address, keccak256 sign digest, as on Ethermint
 *   chains such as ME Network) and cosmos secp256k1 (ripemd address,
 *   sha256 digest).
 */
export async function verifyAdr036({ signer, pubkey, signature, data }, prefix = "me") {
  const pk = fromBase64(pubkey);
  const sig = fromBase64(signature);
  if (pk.length !== 33 || sig.length !== 64) return false;
  const doc = serializeSignDoc(adr036SignDoc(signer, data));
  let digest;
  if (ethStyleAddress(pk, prefix) === signer) digest = keccak256(doc);
  else if (pubkeyToAddress(encodeSecp256k1Pubkey(pk), prefix) === signer) digest = sha256(doc);
  else return false;
  return Secp256k1.verifySignature(Secp256k1Signature.fromFixedLength(sig), digest, pk);
}
