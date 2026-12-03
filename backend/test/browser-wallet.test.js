// The browser wallet (frontend fallback until ME Pass has a dapp signing
// API) must produce signatures the relayer accepts, for the same me1…
// address ME Pass shows for that key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromBase64 } from "@cosmjs/encoding";
import { walletFromKey, walletFromPhrase, toBech32 } from "../../frontend/src/browserWallet.js";
import { verifyAdr036, ethStyleAddress } from "../src/adr036.js";

test("bech32 of the EVM address matches the ME Network address", () => {
  assert.equal(toBech32("me", Buffer.from("16B521C643A46DEAF3615b4e47270020c03dd4F3", "hex")),
    "me1z66jr3jr53k74umptd8ywfcqyrqrm48nn8ltcv");
});

test("browser wallet ADR-036 signature verifies in the relayer", async () => {
  const w = walletFromKey("0x" + "7a".repeat(32));
  const text = JSON.stringify({ app: "ME Ticket", note: "a&b <c>", n: 1 });
  const { pubkey, signature } = await w.signArbitrary(w.address, text);
  assert.equal(ethStyleAddress(fromBase64(pubkey)), w.address);
  assert.equal(await verifyAdr036({ signer: w.address, pubkey, signature, data: text }), true);
  assert.equal(await verifyAdr036({ signer: w.address, pubkey, signature, data: text + " " }), false);
});

test("recovery phrase derives the eth-path key", () => {
  const phrase = "test test test test test test test test test test test junk";
  assert.equal(walletFromPhrase(phrase).evmAddress, "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266");
});
