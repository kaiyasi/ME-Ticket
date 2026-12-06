# ME Ticket API（平臺方導入文件）

- 版本：api-v1（2026-12-06）
- 基底網址：部署網域下的 `/api`，例如 `https://ticket.serelix.xyz/api`。
- 格式：JSON，UTF-8。
- 錯誤格式：`{ "error": "<code>", "message": "<說明>" }`。

## 1. 安全模型

| 項目 | 規則 |
|---|---|
| 登入 | 使用者以 ME Pass 簽 ADR-036 訊息，或使用 passkey。後端驗簽並向 ME KYC 確認 DID 後，發出 `me_session` Cookie（HttpOnly、Secure、SameSite=Lax，12 小時）。 |
| 寫入請求 | 需同時符合：Origin 等於 `ME_ALLOWED_ORIGIN`，以及帶標頭 `x-me-ticket: 1`（CSRF 防護）。 |
| 跨網域 | 不開放 CORS。若平臺方要從自己的網域呼叫，請用反向代理掛在同網域下，或部署白牌版本。 |
| 頻率限制 | 每 IP 每分鐘：登入／whoami 10、relay／deposit 20、其他寫入 60、讀取 240。超過回 `429 rate_limited`，並帶 `Retry-After` 標頭。 |
| 代付上限 | 每個 ME ID 每天 30 筆代送交易（`ME_RELAY_DAILY_CAP`）。relayer 餘額低於 `ME_RELAYER_FLOOR` 時回 `relayer_paused`。 |
| 私鑰 | 後端不保存使用者私鑰。鏈上交易由 relayer 經 MeRelay（ERC-2771）代送，代付手續費。 |

## 2. 身分與登入

| 方法 | 路徑 | 說明 |
|---|---|---|
| POST | `/api/login` | body 為已簽章請求（見第 5 節）。成功回 `{did, meId, wallet, kycLevel, signer}` 並設 Cookie |
| POST | `/api/logout` | 清除 session |
| GET | `/api/session` | 目前登入者，或 `401 session_expired` |
| POST | `/api/whoami` | 已簽章請求，只解析身分，不建立 session |
| POST | `/api/passkey/login/options` | 取得 WebAuthn 登入 challenge |
| POST | `/api/passkey/login/verify` | 驗證後設 Cookie |
| POST | `/api/passkey/register/options` | 需 session，綁定新 passkey |
| POST | `/api/passkey/register/verify` | 需 session，完成綁定 |
| POST | `/api/passkey/list` | 需 session，列出已綁定的 passkey |
| POST | `/api/passkey/delete` | 需 session，刪除一個 passkey |

ME ID 的算法：`meId = keccak256("me-did:" + DID)`。鏈上只存這個雜湊值。

## 3. 購票流程（粉絲）

所有動作都走 `POST /api/relay`，body 為 `{ contract, action, args }`（使用 session），或已簽章請求。

| action | args | 說明 |
|---|---|---|
| `register` | `{ bundle?, commitment? }` | 登記抽籤；`commitment` 為 bytes32，用於承諾制抽籤 |
| `registerGroup` | `{ members: meId[2..4] }` | 團體登記；成員都必須先登入過，且發起人在名單內 |
| `claim` | `{ seat?, paymentTx? }` | 中籤付款領票。不帶 `paymentTx` 時，從專屬付款地址扣款 |
| `seat` | `{ tokenId, seat }` | 選位模式 A／B 選座位；有加價時從付款地址扣 |
| `zone` | `{ tokenId, seat: {seatMap, zone} }` | 選位模式 C 選票區 |
| `blindBuy` | `{ blindSale }` | 購買盲盒清倉票 |
| `transfer` | `{ tokenId, paymentTx }` | 由**接收方**呼叫：付票面價（`paymentTx` 為付款交易），票券轉到接收方錢包；24 小時冷卻 |
| `return` | `{ tokenId }` | 退票，全額退款 |

成功回 `{ txHash, meId, wallet, ... }`。

**付款地址**
- `POST /api/deposit`，body `{ contract, action: "deposit", args }`：回 `{ address, me1, priceMec }`，是這位粉絲在這場活動的專屬地址。
- `POST /api/deposit/check`：回 `{ paid, balanceMec, priceMec }`。前端每 8 秒查一次，`paid` 為 true 時自動呼叫 `claim`。

## 4. 主辦方

| 方法 | 路徑 | 說明 |
|---|---|---|
| GET／POST | `/api/orgs` | 我的主辦單位列表／建立 |
| GET／PATCH／DELETE | `/api/orgs/:id` | 讀取／修改／刪除 |
| POST | `/api/orgs/:id/invites` | 邀請成員 |
| DELETE | `/api/orgs/:id/invites/:inviteId` | 撤銷邀請 |
| GET | `/api/invites/:token` | 預覽邀請（不需登入） |
| POST | `/api/invites/:token/accept` | 接受邀請 |
| PATCH／DELETE | `/api/orgs/:id/members/:memberId` | 改角色／移除成員 |
| POST | `/api/orgs/:id/checkin` | 驗票入場：`{ event, tokenId, meId }`，由 relayer 代送 `checkIn` |
| POST | `/api/door/identify` | 現場驗票：傳入掃到的內容（ME Pass 收款 QR 的 me1／0x 地址、ME ID 卡上的號碼，或動態入場碼），回傳 `{did, meId, kycLevel, status, address, region}`，版面對應 ME ID 卡，供工作人員對照。純數字必須在 KYC 名冊上，否則回 `not_me_id`（ME ID 卡上的條碼不是 ME ID） |
| GET | `/api/public/orgs/:id`、`/api/public/orgs?wallet=` | 主辦單位公開資料 |
| GET／PUT | `/api/me/profile` | 粉絲個人資料 |

抽籤、開放盲盒清倉、揭曉盲盒、自動配位、結算提領屬於合約擁有者的操作，由主辦方錢包直接呼叫合約，不經過 relayer。

## 5. 已簽章請求格式

粉絲用 ME Pass 對下面這段 JSON 文字做 ADR-036 簽章，欄位順序固定：

```json
{"app":"ME Ticket","chainId":400,"contract":"0x…","action":"register","args":{},"nonce":"<random>","expires":<unix 秒，120 秒內>}
```

送出格式為 `{ payload, signature, pubkey }`。nonce 只能用一次。

## 6. 鏈上合約（ME 測試網，chainId 400）

| 合約 | 用途 |
|---|---|
| MeTicketRegistry | 活動白名單、ME ID 忠誠度（scope 權重、出席次數）、forwarder |
| MeRelay | ERC-2771 forwarder，只接受白名單 relayer |
| TicketNFT（每場一個） | 登記、抽籤、領票、轉讓、退票、入場、盲盒鑄造 |
| SeatMap（每場一個） | 票區與座位、三種選位模式、盲盒配位 |
| BlindSale（每場一個） | 盲盒清倉、候補名單查詢 |

現行地址見 `frontend/src/events.js` 與 `README.md`。

## 7. 健康檢查

- `GET /health`：`{ ok, chainId }`。
- `GET /health/deep`：`{ ok, chain, relayerFunded, kyc }`，失敗時回 503，有 30 秒快取。
