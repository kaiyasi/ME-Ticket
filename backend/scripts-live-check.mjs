// Live check on the ME testnet: the real ME ID (KYC API, no mock) signs an
// ADR-036 request with its wallet key, the relayer verifies it and relays
// a registration through MeRelay. Keys are read from ~/.config/me-ticket.
//   node backend/scripts-live-check.mjs <ticketAddress> <registry> <relay>
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { ethers } from "ethers";
import { meProvider } from "./src/provider.js";
import { Secp256k1, keccak256, Random } from "@cosmjs/crypto";
import { serializeSignDoc } from "@cosmjs/amino";
import { toBase64, fromHex } from "@cosmjs/encoding";
import { adr036SignDoc, ethStyleAddress } from "./src/adr036.js";
import { createService } from "./src/service.js";
import { config as base } from "./src/config.js";

const [ticket, registry, relayAddr] = process.argv.slice(2);
const dir = `${homedir()}/.config/me-ticket`;
const fanKey = fromHex(readFileSync(`${dir}/deployer.key`, "utf8").trim().replace(/^0x/, ""));
const kp = await Secp256k1.makeKeypair(fanKey);
const pub = Secp256k1.compressPubkey(kp.pubkey);
const signer = ethStyleAddress(pub);
const payload = JSON.stringify({ app: "ME Ticket", chainId: 400, contract: ticket, action: "register", args: {},
  nonce: toBase64(Random.getBytes(16)), expires: Math.floor(Date.now() / 1000) + 120 });
const sig = await Secp256k1.createSignature(keccak256(serializeSignDoc(adr036SignDoc(signer, payload))), kp.privkey);
const req = { signer, pubkey: toBase64(pub), signature: toBase64(new Uint8Array([...sig.r(32), ...sig.s(32)])), payload };

const provider = meProvider(base.evmRpc, 400);
const relayer = new ethers.Wallet(readFileSync(`${dir}/relayer.key`, "utf8").trim(), provider);
const service = createService({ ...base, dataDir: null, registryAddress: registry, relayAddress: relayAddr,
  treasuryAddress: "unused-for-register" }, { signer: relayer });
console.log("whoami:", await service.whoami({ ...req }).catch((e) => e.message));
const out = await service.handle(await (async () => {
  // whoami consumed that nonce: sign a fresh request
  const p2 = JSON.stringify({ ...JSON.parse(payload), nonce: toBase64(Random.getBytes(16)) });
  const s2 = await Secp256k1.createSignature(keccak256(serializeSignDoc(adr036SignDoc(signer, p2))), kp.privkey);
  return { ...req, payload: p2, signature: toBase64(new Uint8Array([...s2.r(32), ...s2.s(32)])) };
})());
console.log("relayed:", out);
