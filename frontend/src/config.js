// ME Ticket — config.
// Testnet RPC and Chain ID were confirmed by the ME tech team (2026-12-03);
// contract addresses are real deployments (scripts/deploy.js --network
// meTestnet). Never guess RPC or Chain ID.

export const CONFIG = {
  // Demo parameters (ME Live 2026 demo scenario).
  eventName: 'ME Live 2026',
  totalTickets: 100,
  demoRegistrants: 1000,
  ticketPriceMec: '1',
  blindBoxPriceMec: '0.5',
  blindBoxShare: '5%',
  registrationWindowHours: 48,
  claimWindowHours: 24,
  claimRemindersHours: [12, 23],
  qrRefreshSeconds: 15,
  drawSeconds: 30,
  // Published draw seed (demo value; the real seed is published before the draw).
  publishedSeed: 'ME Live 2026 seed',

  // Ticket bundles — organizer selector ON for the ME Live 2026 demo.
  // Bundle add-on in MEC, on top of the ticket face value (1 MEC general,
  // 0.5 MEC blind-box). Total claim price = ticket + add-on.
  bundleEnabled: true,
  bundles: [
    { id: 0, name: '只有票', addonMec: '0', totalMec: '1', note: '單張票，不含其他' },
    { id: 1, name: '票 + 交通', addonMec: '0.3', totalMec: '1.3', note: '含來回交通' },
    { id: 2, name: '票 + 住宿', addonMec: '0.8', totalMec: '1.8', note: '含一晚住宿' },
    { id: 3, name: '票 + 交通 + 住宿', addonMec: '1.1', totalMec: '2.1', note: '交通 + 一晚住宿' },
    { id: 4, name: '票 + 交通 + 住宿 + 餐飲 / 旅遊', addonMec: '1.6', totalMec: '2.6', note: '交通 + 住宿 + 餐飲 / 旅遊' },
  ],

  // Local Hardhat node.
  localRpcUrl: 'http://127.0.0.1:8545',
  localContractAddress: '0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9', // local deploy default (registry 0x5FbDB…0aa3, MeRelay 0xe7f17…0512 deploy first); change after `npx hardhat run scripts/deploy.js`

  // ME Hub beta testnet (official, confirmed 2026-12-03).
  testnet: {
    rpcUrl: 'https://beta-hub-8545.explorer-testnet.me',
    chainId: 400,
    contractAddress: '0x9b12C806bC57ba640d5052Dd569F8c31595C65e3', // ME Live 2026 demo event (default; event.html?e=0x… overrides)
    // Event contracts listed on the home page: real testnet deployments only.
    events: [
      { address: '0x9b12C806bC57ba640d5052Dd569F8c31595C65e3', title: 'ME Live 2026', image: '/images/hero-live-v1.webp', featured: true },
      { address: '0x0e9e64f03c661E0a0a19B7B04E4375Ea07A87593', title: '網頁流程測試場', image: '/images/edition-general-v1.webp' },
      { address: '0x7ff26697e51FA4DFb716cd9F7f7283110c6c17a2', title: '完整流程測試場', image: '/images/edition-collectible-v1.webp' },
    ],
    registryAddress: '0xDBaA9ec3764F40304497a5F2b0309Fbcd0E29abD', // shared weights + door staff
    relayAddress: '0x7cdb23E58B6EAF7Bc03bA1D92035D6Fc93f9565a', // MeRelay (ERC-2771)
    relayerUrl: globalThis.location?.origin ?? '', // same-origin: the preview host proxies /api to backend/
    treasuryAddress: 'me1z66jr3jr53k74umptd8ywfcqyrqrm48nn8ltcv', // relayer's account: fans pay MEC here
    kycApi: 'https://beta-hub-1317.explorer-testnet.me/metaearth/kyc/DID',
    explorerUrl: 'https://www.explorer-testnet.me',
  },

  // Test deployer / test address (public only, faucet-funded with 2 MEC on
  // ME Hub testnet). Not a key, never used as one.
  testAddress: 'me1dvlwggzc8kgm5ltttq68pxjdu23sju6upj2g57',
};

// The event page follows ?e=<contract>; everything else reads CONFIG.testnet.contractAddress.
{
  const e = new URLSearchParams(globalThis.location?.search ?? '').get('e');
  if (e && /^0x[0-9a-fA-F]{40}$/.test(e)) {
    CONFIG.testnet.contractAddress = e;
    const known = CONFIG.testnet.events.find((x) => x.address.toLowerCase() === e.toLowerCase());
    CONFIG.eventName = known?.title ?? '活動';
  }
}
