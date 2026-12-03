// Test helper: a fake ME Pass. Signs ADR-036 exactly as a Cosmos wallet's
// signArbitrary does, with a fresh secp256k1 key.
import { Secp256k1, sha256, keccak256, Random } from "@cosmjs/crypto";
import { serializeSignDoc, pubkeyToAddress, encodeSecp256k1Pubkey } from "@cosmjs/amino";
import { toBase64 } from "@cosmjs/encoding";
import { adr036SignDoc, ethStyleAddress } from "../src/adr036.js";

/** kind "eth": ME Network style (keccak address + digest); "cosmos": classic. */
export async function fakeMePass(kind = "eth") {
  const priv = Random.getBytes(32);
  const kp = await Secp256k1.makeKeypair(priv);
  const pub = Secp256k1.compressPubkey(kp.pubkey);
  const signer = kind === "eth" ? ethStyleAddress(pub) : pubkeyToAddress(encodeSecp256k1Pubkey(pub), "me");
  const hash = kind === "eth" ? keccak256 : sha256;
  return {
    signer,
    pubkey: toBase64(pub),
    async sign(payloadObj) {
      const payload = JSON.stringify(payloadObj);
      const digest = hash(serializeSignDoc(adr036SignDoc(signer, payload)));
      const sig = await Secp256k1.createSignature(digest, kp.privkey);
      const fixed = new Uint8Array([...sig.r(32), ...sig.s(32)]);
      return { signer, pubkey: toBase64(pub), signature: toBase64(fixed), payload };
    },
  };
}

export const kycFor = (passes) => async (address) => {
  const p = passes.find((x) => x.pass.signer === address);
  return p ? { did: p.did, address, pubkey: "DID-KEY", status: "DID_STATUS_ACTIVE", kycLevel: p.kycLevel ?? "KYC_LEVEL_TWO", level: p.kycLevel === "KYC_LEVEL_ONE" ? 1 : 2 } : null;
};

export const nonce = () => toBase64(Random.getBytes(16));
