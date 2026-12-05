import type { Metadata } from 'next';
import { DocPage, Sec } from '@/components/legal/doc-page';
import { BRAND } from '@/brand';

export const metadata: Metadata = { title: '服務條款' };

export default function TermsPage() {
  return (
    <DocPage path="/terms/" title="服務條款" lead={`使用 ${BRAND.name}（以下稱「本平臺」）即表示你同意以下條款。`}>
      <Sec h="1. 服務內容">
        <p>本平臺提供實名抽籤售票、票券發行、轉讓、退票與入場驗證服務。票券以 NFT 形式發行於 {BRAND.network}，活動內容與演出由各主辦方負責。</p>
      </Sec>
      <Sec h="2. 帳號與實名">
        <ul>
          <li>使用者須以通過 KYC 的 ME ID 登入，一個 ME ID 代表一位自然人。</li>
          <li>你應自行保管 ME Pass 帳號、助記詞與通行密鑰。本平臺不會保存或索取你的私鑰。</li>
          <li>以他人身分、多重帳號或自動化程式參與抽籤者，本平臺得取消其登記與票券，並依退票規則退款。</li>
        </ul>
      </Sec>
      <Sec h="3. 抽籤與購票">
        <ul>
          <li>抽籤結果由鏈上合約產生，任何人可驗證；中籤不代表已購票，須於期限內付款。</li>
          <li>票價、選位方式、盲盒清倉與入場規則由主辦方於活動頁公告。</li>
          <li>付款以 {BRAND.network} 上的 MEC 進行。鏈上交易一經確認即無法撤回，請確認金額與地址。</li>
        </ul>
      </Sec>
      <Sec h="4. 轉讓與退票">
        <p>依「退票與轉讓」頁面規定辦理。禁止於本平臺以外加價轉售；經查證者，本平臺得協助主辦方拒絕該票入場。</p>
      </Sec>
      <Sec h="5. 平臺與主辦方責任">
        <ul>
          <li>演出內容、場地與活動變更由主辦方負責；活動取消時依合約全額退款。</li>
          <li>區塊鏈網路、ME KYC 服務或第三方錢包故障，可能造成暫時無法登入或交易；本平臺將盡力維持服務並公告狀況。</li>
        </ul>
      </Sec>
      <Sec h="6. 條款修改">
        <p>本平臺得修改本條款並於網站公告，修改後繼續使用視為同意。重大變更將於生效前 7 日公告。</p>
      </Sec>
      <Sec h="7. 準據法">
        <p>本條款以中華民國法律為準據法，並以臺灣臺北地方法院為第一審管轄法院。</p>
      </Sec>
    </DocPage>
  );
}
