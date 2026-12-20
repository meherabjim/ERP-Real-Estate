/**
 * The bill of quantities as an Excel file (ExcelJS, MIT), with formulas: each amount is quantity × rate, each quantity
 * comes from its measurement sheet, and the subtotals and the grand total are sums. The cached values are the bill's
 * own, so the file shows the right numbers before Excel recalculates.
 */
import type ExcelJS from 'exceljs';
import type { Bill, BillItem, MeasureLine } from './bill';
import { unitName, type Text } from './fields';

type Lang = 'bn' | 'en';
const MONEY = '#,##0';
const QTY = '#,##0.00';
const SIZE = '0.000';

export async function billWorkbook(bill: Bill, o: { lang: Lang; title: string; date: string }): Promise<ExcelJS.Workbook> {
  const { default: Excel } = await import('exceljs');
  const tx = (x: Text) => x[o.lang];
  const tr = (bn: string, en: string) => (o.lang === 'bn' ? bn : en);
  const wb = new Excel.Workbook();
  wb.created = new Date();
  const boq = wb.addWorksheet(tr('পরিমাণের তালিকা', 'Bill of quantities'));
  const ms = wb.addWorksheet(tr('মাপের হিসাব', 'Measurement'));
  const msName = `'${ms.name}'`;

  // The measurement sheet first, so each item's quantity cell is known.
  ms.columns = [{ width: 8 }, { width: 52 }, { width: 10 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 14 }];
  ms.addRow([o.title, '', '', '', '', '', o.date]).font = { bold: true };
  const mh = ms.addRow([tr('ক্রম', 'Item'), tr('বিবরণ', 'Description'), tr('সংখ্যা', 'Nos'), tr('দৈর্ঘ্য', 'Length'), tr('প্রস্থ', 'Breadth'), tr('গভীরতা/উচ্চতা', 'Depth/height'), tr('পরিমাণ', 'Quantity')]);
  mh.font = { bold: true };
  const qtyCell = new Map<string, string>();
  const productOf = (x: MeasureLine) => [x.nos, x.l, x.b, x.d].reduce<number>((a, v) => a * (v ?? 1), 1);
  for (const s of bill.sections) {
    for (const item of s.items) {
      const head = ms.addRow([item.no, `${tx(item.description)} (${unitName(item.unit, o.lang)})`]);
      head.font = { bold: true };
      if (item.detail) ms.addRow(['', tx(item.detail)]).font = { italic: true };
      const first = ms.rowCount + 1;
      for (const x of item.measure.lines) {
        const row = ms.addRow(['', tx(x.text), x.nos, x.l, x.b, x.d, null]);
        const sized = [x.nos, x.l, x.b, x.d].some((v) => v !== null);
        const r = row.number;
        row.getCell(7).value = sized && Math.abs(productOf(x) - x.qty) <= 1e-9 * Math.max(1, Math.abs(x.qty))
          ? { formula: `PRODUCT(C${r}:F${r})`, result: x.qty } : x.qty;
      }
      const last = ms.rowCount;
      const whole = ms.addRow(['', tr('পুরো ভবনে', 'Whole building'), null, null, null, null, { formula: `SUM(G${first}:G${last})`, result: item.measure.building }]);
      let total = whole;
      if (item.measure.share !== 1) {
        const share = ms.addRow(['', item.measure.shareText ? tx(item.measure.shareText) : tr('ভাগ', 'Share'), item.measure.share]);
        share.getCell(3).numFmt = '0.0000';
        total = ms.addRow(['', tr('এই আইটেমে', 'This item'), null, null, null, null, { formula: `G${whole.number}*C${share.number}`, result: item.qty }]);
      }
      total.font = { bold: true };
      qtyCell.set(item.key, `${msName}!G${total.number}`);
      ms.addRow([]);
    }
  }
  ms.getColumn(4).numFmt = SIZE; ms.getColumn(5).numFmt = SIZE; ms.getColumn(6).numFmt = SIZE; ms.getColumn(7).numFmt = QTY;

  boq.columns = [{ width: 8 }, { width: 56 }, { width: 10 }, { width: 13 }, { width: 13 }, { width: 16 }, { width: 14 }, { width: 16 }, { width: 16 }, { width: 14 }];
  boq.addRow([o.title, '', '', '', '', '', '', '', '', o.date]).font = { bold: true, size: 13 };
  boq.addRow([tr('প্রাথমিক এস্টিমেট থেকে; দর এস্টিমেটের নিজের।', 'From the preliminary estimate; the rates are the estimate\'s own.')]).font = { italic: true };
  const head = boq.addRow([tr('ক্রম', 'Item'), tr('বিবরণ', 'Description'), tr('একক', 'Unit'), tr('পরিমাণ', 'Quantity'), tr('দর (৳)', 'Rate (৳)'),
    tr('টাকা (৳)', 'Amount (৳)'), tr('অপচয় ধরা (৳)', 'Waste included (৳)'), tr('উপকরণ (৳)', 'Materials (৳)'), tr('মজুরি (৳)', 'Labour (৳)'), tr('গণপূর্ত রেট শিডিউল কোড', 'PWD SoR code')]);
  head.font = { bold: true };
  boq.views = [{ state: 'frozen', ySplit: head.number }];
  const subtotals: number[] = [];
  const itemRow = (item: BillItem) => {
    const row = boq.addRow([item.no, tx(item.description), unitName(item.unit, o.lang), null, item.rate, null, item.wastage || null, item.material, item.labour, item.sor ?? '']);
    const r = row.number;
    const ref = qtyCell.get(item.key);
    row.getCell(4).value = ref ? { formula: ref, result: item.qty } : item.qty;
    row.getCell(6).value = { formula: `D${r}*E${r}`, result: item.amount };
  };
  for (const s of bill.sections) {
    boq.addRow(['', tx(s.name)]).font = { bold: true };
    const first = boq.rowCount + 1;
    s.items.forEach(itemRow);
    const last = boq.rowCount;
    const sum = (col: string, value: number) => ({ formula: `SUM(${col}${first}:${col}${last})`, result: value });
    const sub = boq.addRow(['', tr(`উপমোট: ${s.name.bn}`, `Subtotal: ${s.name.en}`), null, null, null, sum('F', s.subtotal),
      sum('G', s.items.reduce((a, x) => a + x.wastage, 0)), sum('H', s.items.reduce((a, x) => a + (x.material ?? 0), 0)), sum('I', s.items.reduce((a, x) => a + (x.labour ?? 0), 0))]);
    sub.font = { bold: true };
    subtotals.push(sub.number);
  }
  const grand = boq.addRow(['', tr('সর্বমোট', 'Grand total'), null, null, null, { formula: subtotals.map((n) => `F${n}`).join('+') || '0', result: bill.total }]);
  grand.font = { bold: true, size: 12 };
  boq.addRow([]);
  boq.addRow(['', tr('উপকরণ ও মজুরি ভাগ করা নেই যেখানে, সেগুলো পুরো কাজের দরে ধরা (অন্যান্য কাজ, পাইলিং ঠিকাদারের দর)।',
    'Where materials and labour are blank, the item is priced as finished work (other work, the piling contractor\'s rate).')]).font = { italic: true };
  boq.addRow(['', tr('গণপূর্ত রেট শিডিউল কোড খালি: মালিক বা প্রকৌশলী বর্তমান শিডিউল থেকে বসাবেন।', 'The PWD SoR codes are blank: to be filled in from the current schedule by the owner or the engineer.')]).font = { italic: true };
  boq.getColumn(4).numFmt = QTY; boq.getColumn(5).numFmt = QTY;
  for (const c of [6, 7, 8, 9]) boq.getColumn(c).numFmt = MONEY;
  return wb;
}

/** The workbook as file bytes. */
export async function billXlsx(bill: Bill, o: { lang: Lang; title: string; date: string }): Promise<ArrayBuffer> {
  const wb = await billWorkbook(bill, o);
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
