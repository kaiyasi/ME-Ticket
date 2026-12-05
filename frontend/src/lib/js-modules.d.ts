// Ambient types for the shared JS modules in src/ (kept as JS for node tests/scripts).
declare module '@/config.js' {
  export const CONFIG: {
    eventName: string; totalTickets: number; demoRegistrants: number; ticketPriceMec: string; blindBoxPriceMec: string;
    registrationWindowHours: number; claimWindowHours: number; qrRefreshSeconds: number; drawSeconds: number; publishedSeed: string;
    bundleEnabled: boolean; bundles: { id: number; name: string; addonMec: string; totalMec: string; note: string }[];
    localRpcUrl: string; localContractAddress: string;
    testnet: { rpcUrl: string; chainId: number; contractAddress: string; registryAddress: string; relayAddress: string; relayerUrl: string; treasuryAddress: string; kycApi: string; explorerUrl: string };
    testAddress: string;
  };
  export function contractFor(event?: { address?: string }): string;
}
declare module '@/events.js' {
  export const EVENTS: unknown[];
  export function dateLabel(iso: string): string;
  export function dateParts(iso: string): { year: number; md: string; wd: string; time: string };
}
declare module '@/abi.js' { export const TICKET_ABI: import('ethers').InterfaceAbi; }
declare module '@/relayer.js' {
  type Out = { txHash: string; block: number; did?: string; meId?: string; kycLevel?: string; tokenId?: string | null; seatTx?: string; seatError?: string };
  type SeatArg = { seatMap: string; zone: number; row: number; col: number };
  type Deposit = { address: string; me1: string; priceWei: string; priceMec: string };
  type DepositCheck = Deposit & { balanceWei: string; balanceMec: string; paid: boolean };
  export function createRelayerClient(o: { signer: string; signArbitrary: unknown; baseUrl?: string; contract?: string }): {
    readonly hasSession: boolean;
    login(): Promise<{ did: string; meId: string; wallet: string; kycLevel: string; signer: string }>;
    session(): Promise<{ did: string; meId: string; wallet: string; kycLevel: string; signer: string } | null>;
    logout(): Promise<unknown>;
    whoami(): Promise<{ did: string; meId: string; kycLevel: string }>;
    deposit(args?: { seat?: SeatArg; blindSale?: string; zoneOnly?: boolean }): Promise<Deposit>;
    checkDeposit(args?: { seat?: SeatArg; blindSale?: string; zoneOnly?: boolean }): Promise<DepositCheck>;
    register(bundle?: number): Promise<Out>;
    registerGroup(members: string[], bundle?: number): Promise<Out>;
    claim(paymentTx?: string, seat?: SeatArg): Promise<Out>;
    pickSeat(tokenId: string | number | bigint, seat: SeatArg): Promise<Out>;
    pickZone(tokenId: string | number | bigint, seat: SeatArg): Promise<Out>;
    blindBuy(blindSale: string): Promise<Out>;
    transfer(tokenId: string | number | bigint, paymentTx: string): Promise<Out>;
    returnTicket(tokenId: string | number | bigint): Promise<Out>;
  };
}
declare module '@/browserWallet.js' {
  export type BrowserWallet = { address: string; evmAddress: string; signArbitrary: unknown };
  export function walletFromPhrase(phrase: string): BrowserWallet;
  export function walletFromKey(key: string): BrowserWallet;
  export function toBech32(prefix: string, bytes: Uint8Array): string;
}
declare module '@/verify.js' {
  export const DEMO_VERIFICATION: { seedText: string; blockHash: string; tickets: number; registrantsText: string; onchainText: string };
  export function verifyDraw(o: { seedInput: string; blockHash: string; tickets: string | number; registrantsText: string; onchainText: string }): {
    refused?: boolean; enabled: string[]; seed: string; drawRandomness: string;
    groups: { groupId: string }[];
    result: { order: number[]; winners: string[]; waitlist: string[] };
    comparison: { ok: boolean; expectedCount: number; computedCount: number } | null;
  };
}
