# ME Network 使用證據（ME Hub 測試網）

網路：ME Hub 測試網 EVM，chainId 400，RPC `https://beta-hub-8545.explorer-testnet.me`。
區塊鏈瀏覽器：<https://www.explorer-testnet.me/zh-TW/home>，可直接搜尋下列地址或交易雜湊。
示範網站：<https://ticket.serelix.xyz>（後端狀態：`/health`，含鏈／KYC／relayer 檢查：`/health/deep`）。

## 現行合約（2026-12-06 於區塊 5690132 查證）

所有活動合約都已登記在 Registry（`isEvent = true`）。以下數字直接讀自鏈上。

| 合約 | 地址 | 對應功能 |
|---|---|---|
| `MeTicketRegistry` | `0x3D658BA01c168e896832b7b0785D14a43FCf1250` | 依範圍（主辦方／單場／系列／全站）計算的忠誠權重與出席次數、活動白名單、forwarder |
| `MeRelay` | `0xeCE74E9b73d6AC9D0Eb6f4128Da8099718106135` | ERC-2771 轉送合約，粉絲不需 EVM 錢包、不付 gas |

每場活動各有一組 `TicketNFT`＋`SeatMap`＋`BlindSale`：

| 活動 | TicketNFT | 選位／特色 | 鏈上狀態 |
|---|---|---|---|
| ME Live 2026 | `0xF9C2eC90f7479B4f2A31B4760348F0923C198f53` | A 先搶先贏（SeatMap `0xf8893D5d3aBf823B86E01fA79cb9D5aCd96AeE02`，BlindSale `0xE5C91C57c1D9f199fC6D21607D35105488051387`） | 20 張、登記 20 人、未開獎 |
| 夏至音樂祭 | `0x007eD7EfB9B0C78582f150787b5b2E8d2c0288c7` | B 依抽籤順位分批選位 | 20 張、登記 19 人、未開獎 |
| 北岸春日 | `0xFFE6fc965Bd9F3BFebCBebf2c8324C3094f6B006` | C 系統依順位自動配位 | 20 張、登記 19 人、未開獎 |
| 潮汐回聲 | `0x4c9c064Db942bBe2E8237714864e95c954f9e285` | 已開獎、領票 15 張後開放盲盒清倉 5 張 | 20 張、鑄造 15 張、已開獎 |
| Crimson Pulse | `0x726a8bd616F7e43D361091Ded4B243539Bb4D99f` | 實名粉絲走完登記、抽籤、轉送領票、入場，票券為收藏版 | 鑄造 1、已入場 |
| Blue Hour | `0x864aD78be1A4E52f225d1B0867e5A26D9C784d3d` | 同上 | 鑄造 1、已入場 |
| Neon Kite | `0x930054e49015a4F9eE129185346b94997D31aF45` | 同上，持票待入場 | 鑄造 1 |

示範場的假粉絲各用獨立錢包（由部署金鑰衍生），主辦方錢包不持有他們的票。

### 早期版本（已歸檔，交易仍可在鏈上查詢）

| 合約 | 地址 |
|---|---|
| `MeTicketRegistry` v1 | `0xDBaA9ec3764F40304497a5F2b0309Fbcd0E29abD` |
| `MeRelay` v1 | `0x7cdb23E58B6EAF7Bc03bA1D92035D6Fc93f9565a` |
| `TicketNFT` v1 示範場 | `0x9b12C806bC57ba640d5052Dd569F8c31595C65e3` |
| `TicketNFT` v1 完整流程測試場 | `0x7ff26697e51FA4DFb716cd9F7f7283110c6c17a2` |

以下各節的交易紀錄是在 v1 合約上產生，作為整套流程可在 ME 測試網執行的證據。

## 真實 ME ID 透過後端轉送報名

| 動作 | 交易雜湊 | 證明了什麼 |
|---|---|---|
| 轉送 `register` | `0xe746d385b4860749e8a4455081e1dc36e0b69c8aab3cda67a9aa28a31be26f23` | 後端驗證簽章，KYC API 回傳 `KYC_LEVEL_TWO`，再經 `MeRelay` 上鏈；票券登記在粉絲自己的地址 |

## 粉絲從網頁經後端上鏈的完整流程（2026-12-03）

另開一個小測試場 `0x0e9e64f03c661E0a0a19B7B04E4375Ea07A87593`（2 張票、0.01 MEC），示範場留到 demo day 再開獎。粉絲全程只簽 ADR-036 訊息、用 bank send 付 MEC，沒有送任何 EVM 交易。腳本：`scripts/live-relay-flow.js`。

| 步驟 | 交易雜湊 | 對應功能 |
|---|---|---|
| 轉送 `register` | `0x90085fea1484093ec069f980b3c37290988462ccbfc41519bcb82fd14523eb42` | 網頁錢包簽章 → `ticket.serelix.xyz` 後端驗 ME ID → 上鏈 |
| 主辦方開獎 | `0xdb2dff098c069c775d296ba0be8422b6a01642cde5f8f976d98d17aebf893c59` | 加權抽籤 |
| 粉絲付 MEC（Cosmos `MsgSend`） | `AC06B60C8760CBF2178EE637ED41B03D8F08E18C9D04CF9F6E6A1CA8358F388A` | 0.01 MEC 付到平台金庫 |
| 轉送 `claim` | `0xa634f7f563a122fc8e6394daf41be96b4540eaef8d1d187037309990ac71ba37` | 後端確認付款（只能用一次）→ 票券 #1 鑄造到粉絲自己的地址 |
| 轉送 `return` | `0xfaf038353fc4c6e93f3a1da81edef6b053d0a76e8fe395d8b964071085337c82` | 退票，0.01 MEC 退回粉絲地址 |

## 完整票務流程（測試場 `0x7ff2…17a2`，25 人報名、20 張票）

| 步驟 | 區塊 | 交易雜湊 | 對應功能 |
|---|---|---|---|
| 部署活動 | 5646802 | `0xcbd3f67ff4b9d9e8c15d258b3507a6601add40a21e84c7b7526c36269a757c42` | 主辦方建立場次 |
| 團體報名（4 人） | 5646804 | `0x0a3ffcfbc163f278b88aaeda7d615a0bafff469846a5ef330ba9ef003983ebb0` | 一個 ME ID 一筆報名，團體一起抽 |
| 抽籤 `drawWinners` | 5646825 | `0x17e51f94b865cf6fce673d2c2de7c7ea0ea3d9fa6caf81e438ea6e870db665c1` | 加權單次抽籤；用 `verification/` 工具重算結果一致（MATCH） |
| 付 MEC 領票（第一筆） | 5646826 | `0xffc0696c516bea70b0b13d494e73acc9ecd2546597930a9dfea047d6dde41e5b` | 用 MEC 付款，鑄造 ERC-721 票券 |
| 轉讓 `transferTicket` | 5646846 | `0x6e9a22e9f9f4d82f59e878b272387dd8c66225e805b41efcd6ea1fdbfe8c2cad` | 只能以面額轉讓，5% 給主辦方，防黃牛 |
| 退票 `returnTicket` | 5646847 | `0x1f443b9028449432815f2a3384983889c60da53da522498e015eaf4b5ed8ce06` | 依面額退款 |
| 候補第 1 位領票 | 5646848 | `0x695c28ba0d12de198918aadbe9c32311a33b38ae2a8383af3ebb50cc2e92152b` | 退回的票自動遞補給候補 |
| 揭曉盲盒 `revealBlindBox` | 5646849 | `0x6cdd0f958c851b5b189ecb2c326cfd5495c8cd53b4be3b594464af44e0f1f818` | 盲盒座位在一般票售完後才揭曉 |
| 入場驗票 `checkIn` | 5646850 | `0x2507455db7ad1cebcb40e345767cfa34055ac093c49109564748d3b070383d14` | 票券轉為紀念版 NFT，出席者下次權重 +1% |
| 結算缺席 `settleNoShows` | 5646851 | `0x82c544c20bd167d73a13d134c97d8154b73e4041e48d39010788289072febad4` | 缺席者權重 −5%（10000 → 9500） |
| 取消活動 `cancelEvent` | 5646852 | `0x75a2a552e1ff96a6d858eb18613882dbde92b202d54d89335b3d903b5a241211` | 全部票券自動以 MEC 退款，合約餘額歸 0 |

完整的逐步紀錄（每筆領票交易、gas 用量）在 `verification/testnet-run.json`。

## 評審如何核驗

1. 在瀏覽器搜尋上面的合約地址或交易雜湊，確認它們在 chainId 400 上。
2. 抽籤結果：執行 `node verification/verify-draw.js --weights`，或打開 `verification/index.html`。輸入公開種子和抽籤區塊雜湊，算出的順序和鏈上 `getDrawOrder` 一致。
3. 自己跑一次完整流程：`ME_DEPLOYER_KEY=… npx hardhat run scripts/testnet-e2e.js --network meTestnet`。
