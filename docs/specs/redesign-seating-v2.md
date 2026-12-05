# ME Ticket 商業版面改版＋選位 規格 v2（2026-12-05，承 v1 sha256 8c554b97…72cb，新增 Passkey 登入）

## 目標
1. 前台從 demo 感改為商業售票平台：KKTIX（活動列表、票種表、主辦方頁）＋拓元（主視覺輪播、票區價格表、座位區塊圖）＋Ticketmaster／DICE（大圖、乾淨的購票步驟）。
2. 新增「抽中後自己在座位圖選位」。
3. 新增 Passkey 快速登入（手機／平板／電腦皆可，不用擴充套件）。ME Pass 擴充套件方案取消。

## 視覺方向
- 適度融合 GIVEN：標題保留 Cormorant（只用在大標與活動名），內文與 UI 改 Noto Sans TC／Space Grotesk；紅藍金只當強調色。
- 移除粗黑框＋位移陰影的「海報感」，改細邊框、圓角 8–12px、柔和陰影、白底（淺色）／深藍黑底（深色），深淺模式都要完整。
- 版面：全寬頁首（Logo、分類、搜尋、登入／會員）、首頁主視覺輪播、分類標籤、活動卡片 grid（大圖＋日期＋場館＋售票狀態徽章）、頁尾資訊欄。
- 活動頁：大主視覺＋右側固定「購票資訊」卡（日期、場館、票價區間、狀態、主按鈕）；下方分頁：活動介紹／票區與價格／座位圖／注意事項／主辦方。
- 購票流程改成上方步驟條：1 登記抽籤 → 2 開獎 → 3 選位 → 4 付款 → 5 取票（QR）。
- 會員頁：我的票券（票券卡、座位、QR）、抽籤紀錄、獎勵權重；主辦方後台沿用 KKTIX 式並統一新樣式。

## 選位（合約）
- TicketNFT 新增座位表：票區 zones（名稱、價格、排數、每排座位數）；由主辦方在開獎前設定（`setSeatMap`），開獎後鎖定。
- 中籤者在領票期間呼叫 `claimSeat(meId, zone, row, col)`（或帶付款路徑同既有 claim），付該票區價格；同一座位鏈上唯一（`seatOwner`），已被選走則 revert。
- 先到先選（中籤者之間），不做排隊；前端顯示即時已售座位（讀鏈上事件／mapping，輪詢）。
- 座位寫入票券：`tokenSeat(tokenId)` → zone／row／col，票券卡與 QR 顯示。
- 盲盒票：維持不選位，開演前由主辦方 `assignBlindSeats` 隨機配剩餘座位（以 drawRandomness 推導）。
- 退票：釋出座位，候補遞補者自行選位。
- 沒有座位表的活動（如草地音樂祭）維持原本無座位流程（相容）。
- 後端 relayer：claim 路徑加入 seat 參數與票區價格驗證。

## Passkey 登入
- 第一次以助記詞／私鑰 ADR-036 登入（現有流程）後，提示綁定本裝置 Passkey（WebAuthn，platform authenticator，userVerification=required）。
- 後端：`POST /api/passkey/register/options|verify`（需 session）、`POST /api/passkey/login/options|verify`（discoverable credential），通過後發同樣的 `me_session`；SQLite `passkeys`（credentialId、publicKey、counter、did、meId、wallet、建立時間）；challenge 5 分鐘一次性；rpID 由 `ME_RP_ID`（線上 ticket.serelix.xyz）設定。使用 @simplewebauthn/server。
- 登入時重新查 KYC 狀態（同 ADR-036 路徑）；會員頁可列出、刪除已綁定 Passkey。
- 前端：登入對話框首選「用 Passkey 登入」，其次助記詞／私鑰。

## 範圍／限制
- 只改 frontend/、contracts/TicketNFT.sol、backend 轉發 claim 的部分、部署腳本；Registry／MeRelay 不改。
- 合約改動需重新部署三場測試活動（已取得使用者「reset 狀態」同意，選位上線時再重設一次）。
- 6735aec 展示頁不部署。

## 驗收
- 合約：既有 42 測試＋新增選位測試（重複選位 revert、價格依票區、退票釋位、盲盒配位、無座位表相容）全過。
- Passkey：註冊／登入／錯誤 challenge／counter 測試；瀏覽器以虛擬 authenticator 實測。
- 後端測試全過；前端 tsc／next build 通過。
- Playwright 截圖：首頁、活動頁、座位圖、會員頁、主辦方後台，淺色＋深色、桌機＋手機寬度。
- 測試網實跑：設定座位表 → 登記 → 開獎 → 選位 → 付款 → 票券顯示座位。

## 階段
A. 設計系統與共用版型（頁首、頁尾、卡片、按鈕、色票）→ B. 首頁／活動頁／會員頁 → C. 合約選位＋測試 → D. 座位圖 UI＋後端 → E. 主辦方座位表設定 → F. Passkey → G. 部署與實測。
