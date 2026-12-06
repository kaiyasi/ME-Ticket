import type { Metadata } from 'next';
import { DocPage, Sec } from '@/components/legal/doc-page';
import { BRAND } from '@/brand';

export const metadata: Metadata = { title: '常見問題與客服' };

const QA: [string, React.ReactNode][] = [
  ['為什麼要實名？', '每個 ME ID 都經過 KYC，一人只能登記一次、持有一張票。這樣機器人和黃牛沒辦法用大量帳號搶票。'],
  ['抽籤公平嗎？怎麼驗證？', '抽籤在鏈上執行，用的是開獎前就公開的種子加上開獎區塊的資料。任何人都能用活動頁顯示的種子和區塊重算一次，結果一定相同，主辦方和平臺都無法事後更改。'],
  ['我要怎麼登入？', '用 ME Pass 帳號登入，或使用已綁定的通行密鑰（passkey）。登入狀態保留 12 小時，到期後再登入一次即可。目前只支援 ME 主帳號，子錢包還無法登入。'],
  ['中籤之後怎麼付款？', '系統會給你一個專屬付款地址。用 ME Pass 掃 QR 碼或貼上地址轉帳，入帳後頁面會自動出票，不用一直按。請在付款期限內完成，逾期名額會遞補給候補者。'],
  ['沒中籤怎麼辦？', '你會自動進入候補名單。有人退票或逾期未付款時，依抽籤順位遞補。主辦方也可能在一般票結束後開放「盲盒清倉」，用較低價格購買隨機座位。'],
  ['可以轉讓給朋友嗎？', '可以，但只能以票面價轉讓給另一位已實名的 ME ID，且每張票轉讓後有 24 小時冷卻期。詳見「退票與轉讓」。'],
  ['入場要帶什麼？', '帶著已登入 ME Pass 的手機到場，打開錢包的「接收地址」QR 給工作人員掃描；工作人員會對照你的 ME ID 卡放行。入場後票券會升級成收藏版，之後在同一主辦方的抽籤可獲得權重加成。'],
  ['收藏票的抽籤加成是什麼？', '每參加一場同主辦方（或同系列）的活動並完成入場，下次抽籤權重 +1%。加成只影響機率，不保證中籤。'],
  ['付款後頁面卡住或沒出票？', <>款項在專屬地址不會遺失。請重新整理頁面再按一次「我已付款，完成領票」；若仍失敗，請寄信到 <a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>，附上活動名稱與付款交易序號。</>],
];

export default function HelpPage() {
  return (
    <DocPage path="/help/" title="常見問題與客服" lead={`使用 ${BRAND.name} 時最常遇到的問題。找不到答案的話，歡迎直接聯絡我們。`}>
      <div className="grid gap-2">
        {QA.map(([q, a]) => (
          <details key={q} className="card group px-5 py-4">
            <summary className="cursor-pointer list-none font-bold marker:hidden">
              <span className="mr-2 inline-block transition-transform group-open:rotate-90" aria-hidden="true">›</span>{q}
            </summary>
            <p className="mt-2.5 leading-relaxed text-muted">{a}</p>
          </details>
        ))}
      </div>
      <Sec h="聯絡客服">
        <p>Email：<a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>（週一至週五 10:00–18:00，一個工作天內回覆）。</p>
        <p>請附上：ME ID 或 DID 後四碼、活動名稱、發生時間，以及相關交易序號。我們不會向你索取助記詞或私鑰，任何人要求提供都是詐騙。</p>
      </Sec>
    </DocPage>
  );
}
