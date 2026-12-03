import { ethers } from "ethers";

// The ME testnet RPC answers 403 to requests without a User-Agent header.
export function meProvider(url, chainId) {
  const req = new ethers.FetchRequest(url);
  req.setHeader("user-agent", "me-ticket-relayer");
  return new ethers.JsonRpcProvider(req, chainId, { staticNetwork: true });
}
