// Blind-box clearance sale (BlindSale contract, one per event): opened by
// the organizer after the general sale, for the seats nobody holds.
import { ethers } from 'ethers';
import { testnetProvider } from './live';

export const BLIND_ABI = [
  'function opened() view returns (bool)',
  'function openToAll() view returns (bool)',
  'function deadline() view returns (uint64)',
  'function count() view returns (uint256)',
  'function price() view returns (uint256)',
  'function sold() view returns (uint256)',
  'function remaining() view returns (uint256)',
  'function generalDone() view returns (bool)',
  'function bought(bytes32) view returns (bool)',
  'function getWaitlist() view returns (bytes32[])',
  'function waitlistPositionOf(bytes32) view returns (uint256)',
  'function open(uint256 count, uint256 price, uint64 deadline, bool openToAll)',
];

export type Clearance = {
  opened: boolean; openToAll: boolean; deadline: number; count: number; sold: number;
  price: string; remaining: number; generalDone: boolean;
};

export function blindSaleContract(address: string, runner: ethers.ContractRunner = testnetProvider()) {
  return new ethers.Contract(address, BLIND_ABI, runner);
}

export async function readClearance(address: string): Promise<Clearance> {
  const c = blindSaleContract(address);
  const [opened, openToAll, deadline, count, sold, price, remaining, generalDone] = await Promise.all([
    c.opened(), c.openToAll(), c.deadline(), c.count(), c.sold(), c.price(), c.remaining(), c.generalDone(),
  ]);
  return { opened, openToAll, deadline: Number(deadline), count: Number(count), sold: Number(sold),
    price: ethers.formatEther(price), remaining: Number(remaining), generalDone };
}
