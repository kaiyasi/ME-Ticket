// ME Ticket — event listings. Open events have a live testnet contract;
// past events are shown as ended (no contract, no purchase).
export const EVENTS = [
  { slug: 'me-live-2026', category: 'concert', title: 'ME Live 2026', artist: 'ME Live 群星', date: '2027-01-23T19:30', venue: '臺北小巨蛋', city: '臺北', address: '0x30aba125e54b07ebBE8620DF91BEA531109485AF', seatMap: '0xD7a195EA0eb05713cd380e1bF7197F8bF0A98A3A', blindSale: '0x6adC9158C7025c88830b36c7859b7F7E2E11D914', featured: true },
  { slug: 'summer-solstice', category: 'concert', title: '夏至 演唱會', artist: '林初夏', date: '2027-02-20T19:30', venue: '臺中洲際棒球場', city: '臺中', address: '0x6D48dC27fE79878Aa0CBc614673AAd0D9cEfae44', seatMap: '0xFd76598236fd1c1b22C1F5BCa1a6A9837d479277', blindSale: '0x68696df07ad654324abEa1cc660dCf3A51C6005A', featured: true },
  { slug: 'beian-spring', category: 'campus', title: '北岸大學 春季音樂祭', artist: '北岸大學學生會', date: '2027-03-20T18:00', venue: '北岸大學 中央草坪', city: '新北', address: '0xC4fe6C02D59207dD54499c83ad9AB991d12EE8D2', seatMap: '0x0e3Cd20A519985A5f44040A30C8E8F3C36Da7D84', blindSale: '0x6745218E2B9766940017F2B42efBAB4794c0aB81', featured: true },
  { slug: 'tidal-echo', category: 'concert', title: '潮汐回聲 巡迴演唱會 加場', artist: '霧港樂團', date: '2027-04-17T19:30', venue: '高雄巨蛋', city: '高雄', address: '0xe26B9A4a08321c980503Db99bc3D168478191006', seatMap: '0xB5FD65031f020069B340f2110C2b5DC5b808010f', blindSale: '0x4655BEb9E32944B2206907dd0737DD9343046Ad4', featured: true },
  { slug: 'insomnia-daylight', category: 'concert', title: '白晝失眠 LIVE', artist: '白晝失眠', date: '2026-10-24T19:00', venue: 'Legacy Taipei', city: '臺北', price: '0.02' },
  { slug: 'neon-kite', category: 'concert', title: 'NEON KITE Asia Tour', artist: '霓虹風箏', date: '2026-09-26T20:00', venue: 'Zepp New Taipei', city: '新北', price: '0.03' },
  { slug: 'echo-park-10', category: 'concert', title: '回聲公園 十週年', artist: '回聲公園', date: '2026-08-29T19:00', venue: '臺南文化中心', city: '臺南', price: '0.02' },
  { slug: 'hoshino-night', category: 'concert', title: '星野電音之夜', artist: '星野計畫', date: '2026-07-18T21:00', venue: '新莊體育館', city: '新北', price: '0.025' },
  { slug: 'crimson-pulse', category: 'concert', title: '赤焰搖滾祭', artist: 'Crimson Pulse', date: '2026-06-13T17:00', venue: '衛武營戶外劇場', city: '高雄', price: '0.035' },
  { slug: 'blue-hour', category: 'concert', title: '藍調時光 爵士夜', artist: 'Blue Hour 四重奏', date: '2026-05-23T19:30', venue: '國家音樂廳', city: '臺北', price: '0.02' },
  { slug: 'moonlit-sea', category: 'concert', title: '月光與海 交響演唱會', artist: '月光與海', date: '2026-04-11T19:30', venue: '桃園國際棒球場', city: '桃園', price: '0.03' },
  { slug: 'nanling-grad', category: 'campus', title: '南嶺科大 畢業演唱會', artist: '南嶺科大畢聯會', date: '2026-06-06T18:30', venue: '南嶺科大 體育館', city: '臺南', price: '0.008' },
  { slug: 'qingshan-night', category: 'campus', title: '青山高中 校慶之夜', artist: '青山高中學生會', date: '2026-11-21T18:00', venue: '青山高中 操場', city: '臺中', price: '0.003' },
  { slug: 'dongwan-guitar', category: 'campus', title: '東灣大學 吉他社年度公演', artist: '東灣大學吉他社', date: '2026-05-16T19:00', venue: '東灣大學 演藝廳', city: '花蓮', price: '0.005' },
  { slug: 'xichuan-stars', category: 'campus', title: '西川藝大 星空草地音樂會', artist: '西川藝術大學', date: '2026-10-03T19:00', venue: '西川藝大 草地廣場', city: '臺北', price: '0.006' },
].map((e) => ({ ...e, image: `/images/events/${e.slug}.webp?v=2`, open: !!e.address }));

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
