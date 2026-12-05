# 選位模式與盲盒清倉 規格 v2

- spec_version: seating-blindsale-v2（final）
- source: seating-blindsale-v1（sha256 0ed998b1df80a0eb9785b158007694121d655397b7be16fe24b32bedebdafe68），審查一輪後修訂，修訂摘要見文末。
- 日期：2026-12-05
- 範圍：contracts（TicketNFT、SeatMap、新 BlindSale）、backend relay、frontend 活動頁／主辦方後台、測試網重新部署與示範資料。
- 使用者決議（2026-12-05）：
  1. 盲盒不再固定 5%。先賣一般票（一定要賣、正價），結束後主辦方自行決定要不要把剩餘座位拿出來「清倉」成盲盒（撿漏、多賺）。
  2. 選位方式由主辦方三選一：A 先搶先贏、B 依抽籤順位分批、C 系統自動配位。
  3. 示範：每場剛好剩一張一般票可買，方便實際操作。

## 1. 現況問題

- `blindBoxCount = 5% × totalTickets` 在建立時固定；抽籤時「中籤名單最後 blindBoxCount 位」拿盲盒。登記人數不足時（例：80 張、1 人登記），唯一中籤者就變盲盒。
- `revealBlindBox` 要求一般票售完，提早收場時永遠無法揭曉。
- 選位只有先搶先贏。
- TicketNFT 部署大小 24,540 bytes，EIP-170 上限 24,576，只剩 36 bytes。

## 2. 合約設計

### 2.1 TicketNFT（瘦身＋最小掛鉤）

移除：
- `BLIND_BOX_BPS`、`blindBoxCount`、`generalTickets`（改為 view `generalTickets()` 回傳 `totalTickets`，維持 ABI）、`blindBoxOf` mapping、抽籤時標記盲盒的迴圈、`expireClaim`／`returnTicket` 中的 `seatBlind` 繼承、`isBlindBoxWinner` 改為恆回 false 的 view（保 ABI）、`revealBlindBox` 的「一般票售完」條件。
- 建構子保留 `_blindBoxPrice` 參數位置（部署腳本不變），但只要求 `< ticketPrice`，作為盲盒價格上限參考。

新增：
- `mapping(bytes32 => uint32) public rankOf;`、`uint32 private nextRank;`：`_markWinners` 與 `_promoteNext` 依序給 1、2、3…（0 = 非中籤者）。遞補者拿到較後的順位。
- `uint64 public drawnAt;`：首次抽籤時間。
- `address public blindSeller;`、`bool public generalClosed;`、`uint256 public returnedCount;`
- `setBlindSeller(address)` onlyOwner，抽籤前或後皆可設，只能設一次。
- `closeGeneral()`：僅 `blindSeller` 可呼叫；設 `generalClosed = true`。之後 `claimTicket` 拒絕（"general sale closed"），`_promoteNext` 不再遞補。
- `mintBlind(address to, bytes32 meId) payable`：僅 `blindSeller`；要求 `generalClosed`、`!cancelled`、`!holdsTicket[meId]`。若 `meId` 未登記則以 `to` 建立 registrant（`exists=true`，不參與抽籤）。鑄造 token，`tokenIsBlindBox = true`、`tokenPricePaid = msg.value`、`blindBoxClaimed++`、隱藏 URI。款項留在 TicketNFT，退票／取消時照既有邏輯全額退回。
- `returnTicket` 中 `returnedCount++`。
- `revealBlindBox()` onlyOwner：條件改為 `generalClosed`（且未揭曉）。

若瘦身後仍超過上限，依序：縮短 revert 字串、把 `getWaitlist` 類 view 移到 BlindSale／前端計算。以 `hardhat compile` 的 deployedBytecode 長度驗證 ≤ 24,576。

### 2.2 BlindSale（新合約，每場一個）

- 建構：`(ticket, registry)`，ERC2771（同 forwarder），owner 即 `ticket.owner()`。
- `open(uint256 count, uint256 price, uint64 deadline, bool openToAll)` organizer only：
  - 條件：`ticket.drawn()`、`!ticket.cancelled()`、`block.timestamp > ticket.claimDeadline()`（一般票付款期限已過）或一般票已全數領取（`generalClaimed - returned ≥ totalTickets`，實務上等同售完）。
  - `price < ticket.ticketPrice()`、`count ≥ 1`、`count ≤ remaining()`、`deadline > now`。
  - 呼叫 `ticket.closeGeneral()`。只能開一次。
- `remaining()` view：`totalTickets - (generalClaimed + blindBoxClaimed - returnedCount)`（目前在場有效票以外的張數）。
- `buy(bytes32 meId) payable`：
  - `open`、`now ≤ deadline`、`sold < count`、`msg.value == price`。
  - 資格：`openToAll` 為 false 時，`meId` 必須是本場登記者且不是中籤者（候補／未中籤）。為 true 時任何人可買（meId 由 relayer 依 KYC 帶入）。
  - 先到先得；`sold++`；轉呼 `ticket.mintBlind{value: price}(sender, meId)`。
- 撿漏優先：`openToAll` 由主辦方決定；v1 不做第二次抽籤（數量不足時先到先得），列入未來工作。

### 2.3 SeatMap（選位模式）

- `uint8 public mode`（0 = A 先搶先贏，1 = B 分批，2 = C 自動）、`uint16 public batchSize`、`uint32 public batchSeconds`。
- `setSeatMode(uint8 mode, uint16 batchSize, uint32 batchSeconds)` organizer only，抽籤前。B 要求 `batchSize ≥ 1`、`batchSeconds ≥ 600`。
- `pickSeat`（A、B 用）：
  - B：`rank = ticket.rankOf(tokenMeId)`；`require(block.timestamp ≥ drawnAt + ((rank-1)/batchSize) × batchSeconds, "not your batch yet")`。輪到後不會過期，可一直選到 `settled`。
  - C：拒絕（"seats are assigned"）。
  - 盲盒 token 一律拒絕（既有）。
- `batchStart(tokenId)` view：回傳該票可開始選位的時間（A 為 drawnAt，C 為 0）。
- C 模式：
  - `pickZone(uint256 tokenId, uint256 zi) payable`：持票人選票區並付該區加價；`zoneWant[zi]` 不可超過該區座位數；記錄 `tokenZone`。
  - `assignAuto(uint256[] tokenIds)` organizer only：依 `rankOf` 由小到大處理（呼叫端排序，合約驗證遞增），每張票取該區「排數最小、列數最靠中間」的空位。
- `assignBlindSeats`：維持，從所有剩餘空位以 drawRandomness 隨機分配；三種模式通用。

## 3. 後端（relayer）

- `claim`：一般票流程不變；`generalClosed` 時回「一般票已結束」。
- 新 action `blindBuy`：用 session 的 meId，金額 = BlindSale.price；付款規則同 claim（存入地址或白名單 `ME_ASSUME_PAID_FOR` 代墊）。
- `seat`：B 模式在時間未到時回友善錯誤（含可選位時間）；C 模式改走 `pickZone`。
- 新合約 ABI 加入 relay 白名單 target 檢查。

## 4. 前端

活動頁／我的票券：
- 一般票階段只顯示一般票價；盲盒開賣時顯示「撿漏盲盒，剩 N 張，X MEC，截止 …」卡片與購買按鈕（候補者或全部人，依設定）。
- 選位：A 現況；B 顯示「你是第 k 批，HH:MM 開始選位」，時間到前座位圖唯讀；C 只選票區，顯示「座位將依抽籤順位自動分配」。
- 盲盒票：「座位待揭曉」直到配位；配位後顯示座位。

主辦方後台：
- 「座位圖」：選位方式三選一（抽籤前），B 填每批人數與每批時長；C 有「自動配位」按鈕。
- 「售票」：一般票結束後顯示剩餘張數，「開放盲盒清倉」表單（張數、價格、截止時間、是否開放給所有人）。「揭曉盲盒」在清倉開啟後可用。

## 5. 部署與示範資料

- 重新部署 Registry 不變（沿用），重新部署 MeRelay 不需要；每場重新部署 TicketNFT＋SeatMap＋BlindSale。舊三場歸檔（使用者已同意資料重設）。
- 示範規模（測試幣有限）：每場 20 張、一般票 0.01 MEC、盲盒上限價 0.005 MEC，座位圖 1 區 4×5。三場分別設 A、B（每批 5 人、10 分鐘）、C。
- 「剩一張」：腳本用部署錢包以假 meId 登記 19 人。使用者登記後，主辦方抽籤（20 張 ≥ 20 人，全員中籤）；腳本再讓 19 個假帳號付款領票（各 0.01 MEC），留最後一張給使用者。
  - 備註：讓使用者示範「盲盒撿漏」需要有候補者；示範腳本可另開一場 10 張、登記 12 人（含使用者）的場次，並提供「讓假帳號領完」與「開放清倉」兩個步驟腳本。
- 測試幣預算：每場約 0.19 MEC＋gas，三場約 0.6 MEC；部署錢包現 0.54、relayer 1.55，必要時從 relayer 調回或請使用者補。

## 6. 測試

- 合約：既有 42 測試調整（移除 5% 盲盒假設）；新增：登記不足時無盲盒；清倉開啟條件／數量上限／資格／重複購買；closeGeneral 後 claim 與遞補停止；退票／取消退回盲盒款；B 模式批次時間；C 模式 pickZone＋assignAuto 順位；TicketNFT 大小 ≤ 24,576。
- 後端：blindBuy、白名單代墊。
- 前端：建置＋本機 Hardhat 流程截圖。

## 7. 未來工作

- 清倉名額不足時以公開亂數二次抽籤。
- 盲盒購買時可選套票加購。

## 8. v2 修訂（處置審查意見 1–15）

以下條文優先於前文。

1. 【採納】盲盒只賣給已登記者：`buy` 要求 `registrants[meId].exists` 且 `wallet == _msgSender()`。移除「未登記者建立 registrant」路徑；`openToAll` 改為「所有登記者」（含候補與未中籤），不再開放未登記者。
2. 【採納，改法】`open()` 不再看 `claimDeadline`。條件改為：目前中籤名單（`getWinners()`）中每一位都已領票，即 `getWinners().length == generalClaimed - generalReturned`。逾期未領者必須先經 `expireClaim` 處理（會遞補候補者）。後台「開放清倉」前會自動列出並處理逾期者。示範時假帳號與使用者都領完，就能立即開清倉。
3. 【採納】`BlindSale` 用 `bought[meId]`，每個 meId 限購一次。盲盒票不可 `returnTicket`（"blind box not returnable"），只在 `cancelEvent` 時退款。`sold` 因此不需遞減。
4. 【採納】非 openToAll 的資格：`rankOf[meId] == 0`（從未中籤）且 `!dropped`。openToAll 也要求 `!dropped` 且未持票。
5. 【採納】rank 0（受讓人）在 B 模式視為最後一批：開始時間為 `drawnAt + ceil(nextRank/batchSize) × batchSeconds`。C 模式 rank 0 排在最後。rank 跟著 meId，轉讓不繼承。
6. 【採納】`mintBlind` 在 `blindBoxRevealed` 時直接用公開 URI。
7. 【採納】併入第 2 點：清倉前遞補必須跑完。
8. 【採納】C 模式的 `pickZone` 記錄 `payer`／`paid`／`tokenZone`，並接入 `release`（退加價，`zoneWant--`）。順序固定為 `assignAuto` 先、`assignBlindSeats` 後；盲盒只配剩下的空位，不收加價（清倉優惠）。
9. 【採納】`setSeatMode` 增加 `seatDeadline`。`assignBlindSeats` 要求 `block.timestamp > seatDeadline`。過了 `seatDeadline` 後，`pickSeat`／`pickZone` 拒絕。
10. 【採納】先改再量；新增狀態合併成單一 slot（`blindSeller` address＋`generalClosed` bool＋`drawnAt` uint64）。`returnedCount` 只計一般票（`generalReturned`）。若仍超限，就移除 `getWaitlist`／`waitlistPositionOf` 以外的冗餘 view，並縮短 revert 字串。
11. 【接受風險】rankOf 每位中籤者一次 SSTORE。示範規模很小，大場次的 gas 列入未來工作（可改由 drawOrder 推導）。
12. 【採納】同團體成員共用同一個 rank（_markWinners 以團體為單位遞增）。
13. 【採納】`mintBlind` 用 `_mint`；`onlyBlindSeller` 用 `msg.sender`；`setBlindSeller` 只能設一次，由部署腳本在同一流程設定並驗證。
14. 【採納】relay 的 `blindBuy`：meId 只取自 session，target 固定為該場登記的 BlindSale、fn 只能是 `buy`；白名單代墊同樣受「每 meId 一次」限制。`withdrawOrganizer` 與取消退款的既有缺口列入未來工作。
15. 【採納，改法】示範假帳號全部用部署錢包登記（合約以 registrant.wallet 綁定，同一錢包可代多個 meId），不需資助 19 個錢包；gas 由部署錢包支付。§5 改為：A／B／C 三場各 20 張，加一場撿漏示範（10 張、假帳號登記 11 人＋使用者）。測試項目依本條補齊。
