// ME Ticket — event listings. Open events have a live testnet contract;
// past events are shown as ended (no contract, no purchase).
export const EVENTS = [
  { slug: 'me-live-2026', category: 'concert', title: 'ME Live 2026', artist: 'ME Live 群星', date: '2027-01-23T19:30', venue: '臺北小巨蛋', city: '臺北', address: '0xF9C2eC90f7479B4f2A31B4760348F0923C198f53', seatMap: '0xf8893D5d3aBf823B86E01fA79cb9D5aCd96AeE02', blindSale: '0xE5C91C57c1D9f199fC6D21607D35105488051387', featured: true },
  { slug: 'summer-solstice', category: 'concert', title: '夏至 演唱會', artist: '林初夏', date: '2027-02-20T19:30', venue: '臺中洲際棒球場', city: '臺中', address: '0x007eD7EfB9B0C78582f150787b5b2E8d2c0288c7', seatMap: '0xd6086D08f3B6938877502F90c29FE4f063789EF5', blindSale: '0x4e505eC07d49DDA6E31e048106A101A78778241d', featured: true },
  { slug: 'beian-spring', category: 'campus', title: '北岸大學 春季音樂祭', artist: '北岸大學學生會', date: '2027-03-20T18:00', venue: '北岸大學 中央草坪', city: '新北', address: '0xFFE6fc965Bd9F3BFebCBebf2c8324C3094f6B006', seatMap: '0xa76f3E61Ce8831330eED82782A90Ddb6d34F7Bc4', blindSale: '0x823b92BdF60936fc7FA5E277a17D6DCc97e3535a', featured: true },
  { slug: 'tidal-echo', category: 'concert', title: '潮汐回聲 巡迴演唱會 加場', artist: '霧港樂團', date: '2027-04-17T19:30', venue: '高雄巨蛋', city: '高雄', address: '0x4c9c064Db942bBe2E8237714864e95c954f9e285', seatMap: '0xe8DD09fcc3edbE316EAd728DFB7059B14FD0aD6a', blindSale: '0xE2523aFfC56bF7Ccfe24C49924a8fda4E5c76339', featured: true },
  { slug: 'insomnia-daylight', category: 'concert', title: '白晝失眠 LIVE', artist: '白晝失眠', date: '2026-10-24T19:00', venue: 'Legacy Taipei', city: '臺北', price: '0.02' },
  { slug: 'neon-kite', category: 'concert', title: 'NEON KITE Asia Tour', artist: '霓虹風箏', date: '2027-05-08T20:00', venue: 'Zepp New Taipei', city: '新北', price: '0.03', address: '0x930054e49015a4F9eE129185346b94997D31aF45' },
  { slug: 'echo-park-10', category: 'concert', title: '回聲公園 十週年', artist: '回聲公園', date: '2026-08-29T19:00', venue: '臺南文化中心', city: '臺南', price: '0.02' },
  { slug: 'hoshino-night', category: 'concert', title: '星野電音之夜', artist: '星野計畫', date: '2026-07-18T21:00', venue: '新莊體育館', city: '新北', price: '0.025' },
  { slug: 'crimson-pulse', category: 'concert', title: '赤焰搖滾祭', artist: 'Crimson Pulse', date: '2026-06-13T17:00', venue: '衛武營戶外劇場', city: '高雄', price: '0.035', ledger: '0x726a8bd616F7e43D361091Ded4B243539Bb4D99f' },
  { slug: 'blue-hour', category: 'concert', title: '藍調時光 爵士夜', artist: 'Blue Hour 四重奏', date: '2026-05-23T19:30', venue: '國家音樂廳', city: '臺北', price: '0.02', ledger: '0x864aD78be1A4E52f225d1B0867e5A26D9C784d3d' },
  { slug: 'moonlit-sea', category: 'concert', title: '月光與海 交響演唱會', artist: '月光與海', date: '2026-04-11T19:30', venue: '桃園國際棒球場', city: '桃園', price: '0.03' },
  { slug: 'nanling-grad', category: 'campus', title: '南嶺科大 畢業演唱會', artist: '南嶺科大畢聯會', date: '2026-06-06T18:30', venue: '南嶺科大 體育館', city: '臺南', price: '0.008' },
  { slug: 'qingshan-night', category: 'campus', title: '青山高中 校慶之夜', artist: '青山高中學生會', date: '2026-11-21T18:00', venue: '青山高中 操場', city: '臺中', price: '0.003' },
  { slug: 'dongwan-guitar', category: 'campus', title: '東灣大學 吉他社年度公演', artist: '東灣大學吉他社', date: '2026-05-16T19:00', venue: '東灣大學 演藝廳', city: '花蓮', price: '0.005' },
  { slug: 'xichuan-stars', category: 'campus', title: '西川藝大 星空草地音樂會', artist: '西川藝術大學', date: '2026-10-03T19:00', venue: '西川藝大 草地廣場', city: '臺北', price: '0.006' },
].map((e) => ({ ...e, image: `/images/events/${e.slug}.webp?v=2`, open: !!e.address }));
// `ledger`: the contract of a past event, read only for tickets held (profile).

export const bySlug = (s) => EVENTS.find((e) => e.slug === s);
const WD = ['日', '一', '二', '三', '四', '五', '六'];
export function dateLabel(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}（${WD[d.getDay()]}）${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// Printed-stub parts: big "01.23", weekday + time underneath.
export function dateParts(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return { year: d.getFullYear(), md: `${p(d.getMonth() + 1)}.${p(d.getDate())}`, wd: `週${WD[d.getDay()]}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` };
}
