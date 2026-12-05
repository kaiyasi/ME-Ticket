// Waitlist views moved from TicketNFT to BlindSale (size limit). Tests
// read them through a BlindSale bound to the same ticket. Cached per
// network: separate in-memory chains reuse the same contract addresses.
const caches = new WeakMap();
export async function views(ethers, ticket) {
  if (!caches.has(ethers)) caches.set(ethers, new Map());
  const cache = caches.get(ethers);
  const key = await ticket.getAddress();
  if (!cache.has(key)) {
    const f = await ethers.getContractFactory("BlindSale");
    cache.set(key, await f.deploy(key, await ticket.registry()));
  }
  return cache.get(key);
}
