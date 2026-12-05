import type { Metadata } from 'next';
import { DocPage, Sec } from '@/components/legal/doc-page';
import { BRAND } from '@/brand';

export const metadata: Metadata = { title: '隱私權政策' };

export default function PrivacyPage() {
  return (
    <DocPage path="/privacy/" title="隱私權政策" lead="依個人資料保護法，說明我們蒐集哪些資料、為什麼、存多久，以及你的權利。">
      <Sec h="蒐集的資料與目的">
        <ul>
          <li><strong>ME 身分</strong>：DID、ME 帳號地址、KYC 等級。用於確認一人一票，不取得你的姓名、證件或照片（由 ME Network 保管）。</li>
          <li><strong>個人資料設定</strong>（選填）：顯示名稱、頭像、自我介紹、城市、Email、喜好類型、通知偏好。用於顯示於票面與寄送活動通知。</li>
          <li><strong>登入紀錄</strong>：登入憑證的雜湊值與到期時間（12 小時），以及通行密鑰的公鑰。</li>
          <li><strong>技術紀錄</strong>：IP 位址僅用於防止濫用的流量限制，存於記憶體、不寫入資料庫。</li>
        </ul>
      </Sec>
      <Sec h="鏈上資料">
        <p>登記、中籤、票券持有、轉讓與入場紀錄寫在公開區塊鏈上，以 ME ID 雜湊值與錢包地址表示，任何人都能查詢，且<strong>無法刪除</strong>。這是抽籤可驗證的必要條件。</p>
      </Sec>
      <Sec h="保存期限">
        <ul>
          <li>個人資料設定：保存至你刪除或停止使用服務後 1 年。</li>
          <li>登入憑證：到期後自動失效；備份保留 14 天。</li>
        </ul>
      </Sec>
      <Sec h="分享對象">
        <p>不出售個人資料。僅在下列情況提供：活動主辦方（入場驗證所需的票券與 ME ID 雜湊）、ME Network（驗證 KYC），或依法令要求。</p>
      </Sec>
      <Sec h="你的權利">
        <p>你可以查詢、更正、刪除個人資料設定，或要求停止蒐集。請在「個人資料」頁直接修改，或寄信至 <a href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</a>，我們會在 15 日內處理。</p>
      </Sec>
      <Sec h="Cookie">
        <p>只使用一個必要的登入 Cookie（HttpOnly、加密傳輸），不使用廣告追蹤。網站流量統計由 Cloudflare 提供，不設置追蹤 Cookie。</p>
      </Sec>
    </DocPage>
  );
}
