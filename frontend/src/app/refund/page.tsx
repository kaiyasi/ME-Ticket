import type { Metadata } from 'next';
import { DocPage, Sec } from '@/components/legal/doc-page';

export const metadata: Metadata = { title: '退票與轉讓' };

export default function RefundPage() {
  return (
    <DocPage path="/refund/" title="退票與轉讓" lead="票款與退款都由鏈上合約執行，規則對每個人都一樣，主辦方與平臺無法個別更改。">
      <Sec h="退票">
        <ul>
          <li>活動開始前，持票人可在「我的票券」申請退票，<strong>票款全額退回</strong>原付款帳戶（座位加價一併退回）。</li>
          <li>退出的名額會依抽籤順位自動遞補給候補者。</li>
          <li>退票後不能再購買同一場活動的盲盒清倉票。</li>
          <li>已入場的票券不能退票。</li>
        </ul>
      </Sec>
      <Sec h="活動取消">
        <p>主辦方取消活動時，所有持票人可領回全額票款，包含盲盒票與座位加價。</p>
      </Sec>
      <Sec h="轉讓">
        <ul>
          <li>只能轉讓給另一位已完成實名的 ME ID，每人每場仍以一張為限。</li>
          <li>只能以<strong>票面價</strong>轉讓，系統不支援加價。</li>
          <li>每張票轉讓後有 24 小時冷卻期，期間不能再次轉讓。</li>
        </ul>
      </Sec>
      <Sec h="付款期限與逾期">
        <p>中籤後請在活動頁顯示的期限內付款。逾期未付款視同放棄，名額遞補給候補者；已轉入專屬付款地址但未完成出票的款項，可聯絡客服退回。</p>
      </Sec>
      <Sec h="消費者權益">
        <p>本平臺依消費者保護法及文化部「藝文表演票券定型化契約應記載及不得記載事項」辦理；本頁未規定事項，以上述法規及主辦方公告為準。</p>
      </Sec>
    </DocPage>
  );
}
