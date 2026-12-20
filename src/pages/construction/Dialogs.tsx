/** Every form on the construction page, and closing a month. */
import { BackendError } from '../../backend/types';
import { useNames } from '../../components/build';
import { FormDialog, Notice, type Field, type Values } from '../../components/ui';
import { useApp, useData } from '../../context/App';
import { calculateEstimate } from '../../estimator/calc';
import type { DefaultRow } from '../../estimator/inputs';
import { reopen, startValues } from '../../estimator/workOut';
import { loadWorkContext } from '../../estimator/workContext';
import { steelBySize } from '../../estimator/boq';
import {
  BUILD_STATUS, CATEGORIES, DUTIES, ESTIMATE_ITEMS, GATES, monthPeriod, PAID_BY, TEST_KINDS, TEST_UNITS, WORK_GATES, type BuildItem, type BuildPlan, type BuildReport,
  type Category,
} from '../../lib/build';
import { formatDate, formatMoney, formatNumber, parseNumber, today } from '../../lib/format';
import { type Data, type Dialog, NEW_ITEM, amount, lastDayOfLastMonth } from './shared';

/** What is in stock on the chosen day, and what the material being used is worth at its average price. */
function StockPreview({ project, start, day, item, quantity, unit }: { project: string; start: string; day: unknown; item: unknown; quantity: unknown; unit: string }) {
  const { tr } = useApp();
  const to = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
  const result = useData(to && to >= start ? `stock-${project}-${to}` : null, (b) => b.rpc<BuildReport>('build_report', { p_project: project, p_from: start, p_to: to }));
  if (!item || !result.data) return null;
  const row = result.data.items.find((x) => x.key === item);
  if (!row) return null;
  const qty = parseNumber(quantity) ?? 0;
  const average = row.bought_all > 0 ? row.cost_all / row.bought_all : null;
  return (
    <div className="grid gap-2 rounded-xl bg-sunken p-3 text-sm sm:grid-cols-3">
      <p><span className="block text-muted">{tr('এই তারিখে স্টকে আছে', 'In stock on this day')}</span><b className={qty > row.closing ? 'text-bad' : ''}>{formatNumber(row.closing)} {unit}</b></p>
      {result.data.money && average !== null && <p><span className="block text-muted">{tr('গড় কেনা দর', 'Average price paid')}</span><b>{formatMoney(average)}</b></p>}
      {result.data.money && average !== null && qty > 0 && <p><span className="block text-muted">{tr('এই মালের দাম', 'Value of this material')}</span><b>{formatMoney(Math.round(qty * average))}</b></p>}
      {qty > row.closing && <p className="text-bad sm:col-span-3">{tr('স্টকে এত মাল নেই। আগে কেনাকাটা যোগ করুন।', 'There is not this much in stock. Add the purchase first.')}</p>}
    </div>
  );
}

export function Dialogs({ data, dialog, onClose }: { data: Data; dialog: Dialog; onClose: () => void }) {
  const { backend, tr, pair, lang, typed } = useApp();
  const { project, plan, stages, items, suppliers } = data;
  const names = useNames(data);
  const id = project.id;
  const codes = { ...Object.fromEntries(Object.keys(GATES).map((g) => [g, pair(GATES[g])])), ...Object.fromEntries(items.map((i) => [i.key, names.item(i.key)])) };
  const call = (name: string, args: Record<string, unknown>) => backend.rpc(name, args);
  const need = (v: Values, ...keys: string[]) => { if (keys.some((k) => v[k] === undefined || v[k] === null || String(v[k]).trim() === '')) throw new BackendError('fill_required'); };
  const itemOptions = (list: BuildItem[]) => list.map((i) => ({ value: i.key, label: `${names.item(i.key)} (${names.unit(i.key)})` }));
  const isWork = (v: Values) => ['labour', 'equipment'].includes(items.find((i) => i.key === v.item)?.category ?? '');
  const day: Field = { name: 'day', label: tr('তারিখ', 'Date'), type: 'date', required: true };
  const stageField: Field = { name: 'stage', label: tr('কাজের পর্যায়', 'Stage of work'), type: 'select', options: stages.map((s) => ({ value: s.id, label: names.stage(s.id) })) };
  const supplierField: Field = { name: 'supplier', label: tr('সাপ্লায়ার', 'Supplier'), type: 'select', options: suppliers.filter((s) => s.active).map((s) => ({ value: s.id, label: names.supplier(s.id) })) };
  const paidBy: Field = { name: 'paid_by', label: tr('কীভাবে দেওয়া হয়েছে', 'Paid by'), type: 'select', options: Object.keys(PAID_BY).map((value) => ({ value, label: pair(PAID_BY[value]) })) };
  const note: Field = { name: 'note', label: tr('নোট', 'Note'), full: true };

  switch (dialog.kind) {
    case 'cost':
      return (
        <FormDialog
          names={codes}
          title={tr('কেনাকাটা বা খরচ', 'Add a cost')} initial={{ day: today(), paid_by: 'cash' }} onClose={onClose}
          fields={[
            day,
            { name: 'category', label: tr('খাত', 'Category'), type: 'select', required: true, options: (Object.keys(CATEGORIES) as Category[]).map((value) => ({ value, label: pair(CATEGORIES[value]) })) },
            // Each category has its own list, so the item always matches the category that is shown.
            ...(Object.keys(CATEGORIES) as Category[]).map((c): Field => ({
              name: `item_${c}`, label: tr('কী কিনেছেন বা কী বাবদ খরচ', 'What it was for'), type: 'select', required: true, full: true,
              options: [...itemOptions(items.filter((i) => i.active && i.category === c)), { value: NEW_ITEM, label: tr('+ তালিকায় নেই, নতুন খাত যোগ করুন', '+ Not in the list: add a new item') }],
              show: (v) => v.category === c,
            })),
            { name: 'new_name', label: tr('নতুন খাতের নাম (বাংলায়)', 'New item name (Bangla)'), required: true, show: (v) => v[`item_${v.category}`] === NEW_ITEM },
            { name: 'new_name_en', label: tr('নতুন খাতের নাম (ইংরেজিতে)', 'New item name (English)'), show: (v) => v[`item_${v.category}`] === NEW_ITEM },
            { name: 'new_unit', label: tr('একক, যেমন ব্যাগ, কেজি, দিন', 'Unit, such as bag, kg or day'), required: true, show: (v) => v[`item_${v.category}`] === NEW_ITEM },
            { name: 'quantity', label: tr('পরিমাণ', 'Quantity'), type: 'number', required: true },
            { name: 'price', label: tr('প্রতি এককের দর (৳)', 'Price for each unit (৳)'), type: 'number', required: true },
            { ...stageField, hint: tr('শ্রমিক ও মেশিনের খরচে লাগবে', 'Needed for labour and equipment') },
            { ...supplierField, hint: tr('ফাঁকা রাখলে তখনই পুরো টাকা দেওয়া ধরা হবে', 'If empty, it counts as paid in full at once') },
            { name: 'paid_now', label: tr('এখন কত দিয়েছেন (৳)', 'Paid now (৳)'), type: 'number', show: (v) => Boolean(v.supplier), hint: tr('বাকি টাকা পাওনা থাকবে', 'The rest is still owed') },
            { ...paidBy, show: (v) => Boolean(v.supplier) && Boolean(v.paid_now) },
            { name: 'invoice', label: tr('চালান নম্বর', 'Invoice number') }, note,
          ]}
          onSave={async (v) => {
            let item = v[`item_${v.category}`];
            need({ ...v, item }, 'day', 'item', 'quantity', 'price');
            if (item === NEW_ITEM) {
              need(v, 'new_name', 'new_unit');
              const name = String(v.new_name).trim();
              const unit = String(v.new_unit).trim();
              item = `item_${Date.now().toString(36)}`;
              await backend.insert('build_items', {
                key: item, category: v.category, label_bn: name, label_en: String(v.new_name_en ?? '').trim() || name, unit_bn: unit, unit_en: unit, sort: 900, active: true,
              });
            }
            if (isWork({ item }) && !v.stage) throw new BackendError('stage_required');
            return call('add_build_cost', {
              p_project: id, p_day: v.day, p_item: item, p_quantity: amount(v.quantity, 'invalid_quantity'), p_unit_price: amount(v.price, 'invalid_amount'),
              p_stage: v.stage || null, p_supplier: v.supplier || null, p_invoice: v.invoice ?? '', p_note: v.note ?? '',
              p_paid_now: v.supplier && v.paid_now ? amount(v.paid_now, 'invalid_amount') : 0, p_paid_by: v.paid_by || 'cash', p_request_key: dialog.key,
            });
          }}
        />
      );
    case 'usage':
      return (
        <FormDialog
          names={codes}
          title={tr('মাল ব্যবহার', 'Use material')} initial={{ day: today() }} onClose={onClose}
          fields={[
            day, { name: 'item', label: tr('কোন মাল', 'Material'), type: 'select', required: true, options: itemOptions(items.filter((i) => i.category === 'material')) },
            { name: 'quantity', label: tr('পরিমাণ', 'Quantity'), type: 'number', required: true }, { ...stageField, required: true }, note,
          ]}
          preview={(v) => <StockPreview project={id} start={plan.starts_on} day={v.day} item={v.item} quantity={v.quantity} unit={v.item ? names.unit(v.item) : ''} />}
          onSave={(v) => {
            need(v, 'day', 'item', 'quantity', 'stage');
            return call('add_build_usage', { p_project: id, p_day: v.day, p_item: v.item, p_quantity: amount(v.quantity, 'invalid_quantity'), p_stage: v.stage, p_note: v.note ?? '', p_request_key: dialog.key });
          }}
        />
      );
    case 'diary':
      return (
        <FormDialog
          names={codes}
          title={tr('কাজ লিখুন', 'Record work')} initial={{ day: today() }} onClose={onClose}
          fields={[
            day, stageField,
            { name: 'progress', label: tr('এই পর্যায় এখন পর্যন্ত কতটা শেষ', 'How much of this stage is done'), type: 'number', suffix: '%', show: (v) => Boolean(v.stage) },
            { name: 'workers', label: tr('কতজন কাজ করেছেন', 'Number of workers'), type: 'number' },
            { name: 'body', label: tr('কী কাজ হয়েছে', 'What was done'), type: 'textarea', required: true, full: true },
            { name: 'body_en', label: tr('কী কাজ হয়েছে (ইংরেজিতে)', 'What was done, in English'), type: 'textarea', full: true },
          ]}
          onSave={(v) => {
            need(v, 'day', 'body');
            const workers = v.workers ? amount(v.workers, 'invalid_number') : null;
            if (workers !== null && !Number.isInteger(workers)) throw new BackendError('invalid_number');
            return call('add_build_diary', {
              p_project: id, p_day: v.day, p_stage: v.stage || null, p_body: v.body, p_body_en: v.body_en ?? '', p_workers: workers,
              p_progress: v.stage && v.progress !== undefined && v.progress !== '' ? amount(v.progress, 'invalid_number') : null, p_request_key: dialog.key,
            });
          }}
        />
      );
    case 'payment':
      return (
        <FormDialog
          names={codes}
          title={tr('সাপ্লায়ারকে টাকা', 'Pay a supplier')} initial={{ day: today(), paid_by: 'cash' }} onClose={onClose}
          fields={[
            day, { ...supplierField, required: true, hint: suppliers.length ? undefined : tr('আগে "সাপ্লায়ার" অংশে নাম যোগ করুন', 'Add a supplier under "Suppliers" first') },
            { name: 'amount', label: tr('কত টাকা (৳)', 'Amount (৳)'), type: 'number', required: true }, paidBy,
            { name: 'reference', label: tr('লেনদেন বা চেক নম্বর', 'Transaction or cheque number'), hint: tr('কার্ড বা ওয়ালেট নম্বর লিখবেন না', 'Never enter a card or wallet number') }, note,
          ]}
          onSave={(v) => {
            need(v, 'day', 'supplier', 'amount', 'paid_by');
            return call('add_supplier_payment', {
              p_project: id, p_supplier: v.supplier, p_day: v.day, p_amount: amount(v.amount, 'invalid_amount'), p_paid_by: v.paid_by,
              p_reference: v.reference ?? '', p_note: v.note ?? '', p_request_key: dialog.key,
            });
          }}
        />
      );
    case 'supplier':
      return (
        <FormDialog
          names={codes}
          title={dialog.supplier ? tr('সাপ্লায়ারের নাম বদলান', 'Rename supplier') : tr('নতুন সাপ্লায়ার', 'New supplier')} onClose={onClose}
          initial={{ name: dialog.supplier?.name ?? '', name_en: dialog.supplier?.name_en ?? '' }}
          fields={[
            { name: 'name', label: tr('নাম (বাংলায়)', 'Name in Bangla'), required: true, full: true },
            { name: 'name_en', label: tr('নাম (ইংরেজিতে)', 'Name in English'), full: true },
          ]}
          onSave={(v) => call('save_supplier', { p_id: dialog.supplier?.id ?? null, p_name: v.name ?? '', p_name_en: v.name_en ?? '' })}
        />
      );
    case 'reverse':
      return (
        <FormDialog
          names={codes}
          title={dialog.entry === 'diary' ? tr('ডায়েরির এন্ট্রি বাতিল', 'Cancel this diary entry') : tr('ভুল সংশোধন', 'Correct a mistake')} danger onClose={onClose}
          saveLabel={dialog.entry === 'diary' ? tr('বাতিল করুন', 'Cancel entry') : tr('সংশোধন করুন', 'Correct it')}
          fields={[{ name: 'reason', label: tr('কারণ', 'Reason'), type: 'textarea', required: true, full: true }]}
          onSave={(v) => call('reverse_build_entry', { p_kind: dialog.entry, p_id: dialog.id, p_reason: v.reason ?? '' })}
        >
          <p className="text-sm"><b className="font-semibold">{dialog.name}</b></p>
          <p className="text-sm text-muted">{dialog.entry === 'diary'
            ? tr('এন্ট্রিটি রিপোর্টে আর ধরা হবে না, তবে রেকর্ডে থাকবে।', 'It will no longer count in reports, but it stays on record.')
            : tr('আগের এন্ট্রি মুছবে না। এর বিপরীতে একটি উল্টো এন্ট্রি যোগ হবে। তারপর সঠিক এন্ট্রিটি নতুন করে দিন। এন্ট্রির মাস বন্ধ থাকলে উল্টো এন্ট্রিতে আজকের তারিখ থাকবে।', 'The entry is kept, and an opposite entry is added. Then add the correct entry again. If its month is closed, the opposite entry gets today’s date.')}</p>
        </FormDialog>
      );
    case 'test':
      return (
        <FormDialog
          names={codes}
          title={tr('মান পরীক্ষার ফলাফল', 'Quality test result')} initial={{ day: today(), kind: 'concrete', age: '28' }} onClose={onClose}
          fields={[
            { ...day, label: tr('ফলাফলের তারিখ', 'Date of the result') },
            { name: 'kind', label: tr('পরীক্ষা', 'Test'), type: 'select', required: true, options: Object.keys(TEST_KINDS).map((value) => ({ value, label: pair(TEST_KINDS[value]) })) },
            { name: 'part', label: tr('নমুনা কোথা থেকে', 'Sample taken from'), required: true, full: true, hint: tr('যেমন ৩য় তলার ছাদ, কলাম C4, ১২ মিমি রডের চালান', 'For example 3rd floor slab, column C4, 12 mm bar delivery') },
            { name: 'age', label: tr('নমুনার বয়স (দিন)', 'Sample age (days)'), type: 'number', required: true, show: (v) => v.kind === 'concrete', hint: tr('সাধারণত ৭ বা ২৮', 'Usually 7 or 28') },
            { name: 'result', label: tr('ফলাফল', 'Result'), type: 'number', required: true },
            { name: 'lowest', label: tr('সর্বনিম্ন সীমা', 'Lowest allowed'), type: 'number', show: (v) => v.kind !== 'pile_load',
              hint: tr('প্রকৌশলীর দেওয়া মান, যেমন কংক্রিটে নকশার শক্তি, স্লাম্পে ৭৫', 'From the engineer, such as the design strength, or 75 for slump') },
            { name: 'highest', label: tr('সর্বোচ্চ সীমা', 'Highest allowed'), type: 'number', show: (v) => ['slump', 'pile_load'].includes(String(v.kind)),
              hint: tr('যেমন স্লাম্পে ১০০, পাইলে কতটা বসে যাওয়া চলবে', 'Such as 100 for slump, or the settlement allowed for a pile') },
            { name: 'lab', label: tr('ল্যাবের নাম', 'Laboratory') }, note,
          ]}
          preview={(v) => v.kind ? <p className="text-sm text-muted">{tr('ফলাফলের একক', 'Unit of the result')}: {pair(TEST_UNITS[String(v.kind)])}</p> : null}
          onSave={(v) => {
            need(v, 'day', 'kind', 'part', 'result');
            const num = (x: unknown) => (x === undefined || x === null || String(x).trim() === '' ? null : amount(x, 'invalid_number'));
            const concrete = v.kind === 'concrete';
            const age = concrete ? num(v.age) : null;
            if (concrete && (age === null || !Number.isInteger(age))) throw new BackendError('test_age_required');
            return call('add_build_test', {
              p_project: id, p_day: v.day, p_kind: v.kind, p_part: v.part, p_age: age,
              p_lowest: v.kind === 'pile_load' ? null : num(v.lowest), p_highest: ['slump', 'pile_load'].includes(String(v.kind)) ? num(v.highest) : null,
              p_result: amount(v.result, 'invalid_number'), p_lab: v.lab ?? '', p_note: v.note ?? '', p_request_key: dialog.key,
            });
          }}
        />
      );
    case 'cancel_test':
      return (
        <FormDialog
          names={codes}
          title={tr('পরীক্ষার ফলাফল বাতিল', 'Cancel this test result')} danger onClose={onClose} saveLabel={tr('বাতিল করুন', 'Cancel entry')}
          fields={[{ name: 'reason', label: tr('কারণ', 'Reason'), type: 'textarea', required: true, full: true }]}
          onSave={(v) => call('cancel_build_test', { p_id: dialog.id, p_reason: v.reason ?? '' })}
        >
          <p className="text-sm"><b className="font-semibold">{dialog.name}</b></p>
          <p className="text-sm text-muted">{tr('ফলাফলটি আর গোনা হবে না, তবে রেকর্ডে থাকবে।', 'It will no longer count, but it stays on record.')}</p>
        </FormDialog>
      );
    case 'gate':
      return (
        <FormDialog
          names={codes}
          title={pair(GATES[dialog.gate])} initial={{ day: today() }} onClose={onClose}
          fields={[
            { ...day, label: tr('সইয়ের তারিখ', 'Date signed') },
            { name: 'by', label: tr('কে সই করেছেন', 'Signed by'), required: true },
            { name: 'role', label: tr('স্বাক্ষরকারীর পদবি', 'Signer’s role'), required: true, hint: tr('যেমন কাঠামো প্রকৌশলী', 'For example, structural engineer') },
            { name: 'license', label: tr('লাইসেন্স, নথি বা অনুমোদন নম্বর', 'Licence, file or approval number'), required: true, full: true },
            { name: 'note', label: tr('কী যাচাই হয়েছে', 'What was checked'), type: 'textarea', full: true },
            // Step 6 records the pile design itself, so estimates and checks can use it.
            ...(dialog.gate === 'structure' ? [
              { name: 'floors', label: tr('নকশাটি কত তলার জন্য', 'Floors the design is for'), type: 'number', required: true, hint: tr('পাইল যত তলার ভার নেবে, নিচতলাসহ', 'How many floors the piles carry, with the ground floor') },
              { name: 'pile_count', label: tr('পাইলের সংখ্যা', 'Number of piles'), type: 'number', required: true },
              { name: 'pile_type', label: tr('পাইলের ধরন', 'Pile type'), type: 'select', required: true, options: [{ value: 'bored', label: tr('বোরড', 'Bored') }, { value: 'precast', label: tr('প্রিকাস্ট', 'Precast') }] },
              { name: 'diameter_m', label: tr('ব্যাস বা প্রস্থ (মিটার)', 'Diameter or width (m)'), type: 'number', required: true, hint: tr('যেমন 0.508 (20 ইঞ্চি)', 'For example 0.508 (20 inches)') },
              { name: 'length_m', label: tr('দৈর্ঘ্য (মিটার)', 'Length (m)'), type: 'number', required: true, hint: tr('যেমন 19.812 (65 ফুট)', 'For example 19.812 (65 ft)') },
              { name: 'load_test', label: tr('পাইল লোড টেস্ট', 'Pile load test'), type: 'select', required: true, options: [{ value: 'required', label: tr('লাগবে', 'Needed') }, { value: 'not_required', label: tr('লাগবে না', 'Not needed') }] },
              { name: 'load_test_reason', label: tr('লোড টেস্ট না লাগার কারণ', 'Why no load test is needed'), type: 'textarea', full: true, show: (x: Values) => x.load_test === 'not_required' },
            ] as Field[] : []),
          ]}
          onSave={(v) => call('sign_build_gate', {
            p_project: id, p_gate: dialog.gate, p_day: v.day || null, p_signed_by: v.by ?? '', p_role: v.role ?? '', p_license: v.license ?? '', p_note: v.note ?? '',
            p_design: dialog.gate === 'structure' ? {
              pile_count: parseNumber(v.pile_count), pile_type: v.pile_type, diameter_m: parseNumber(v.diameter_m), length_m: parseNumber(v.length_m),
              load_test: v.load_test, load_test_reason: v.load_test_reason ?? '', floors: parseNumber(v.floors),
            } : null,
          })}
        >
          <Notice tone="warn">{tr('সই করা আসল কাগজ হাতে নিয়ে মিলিয়ে দেখার পরেই রেকর্ড দিন। এই রেকর্ড পরে বদলানো বা মোছা যাবে না। এটি আসল সই বা অনুমোদনের বিকল্প নয়।', 'Record this only after checking the signed original. It cannot be changed or deleted, and it does not replace the real signature or approval.')}</Notice>
        </FormDialog>
      );
    case 'stage': {
      const s = dialog.stage;
      return (
        <FormDialog
          names={codes}
          title={s ? (lang === 'bn' ? s.name_bn : s.name_en) : tr('নতুন পর্যায়', 'New stage')} onClose={onClose}
          initial={s ? { ...s } : { needs_gate: 'ground_floor', weight: 5, starts_on: plan.starts_on, ends_on: plan.ends_on, sort: (stages.at(-1)?.sort ?? 0) + 10 }}
          fields={[
            { name: 'name_bn', label: tr('নাম (বাংলায়)', 'Name in Bangla'), required: true }, { name: 'name_en', label: tr('নাম (ইংরেজিতে)', 'Name in English'), required: true },
            { name: 'starts_on', label: tr('শুরু', 'Start'), type: 'date', required: true }, { name: 'ends_on', label: tr('শেষ', 'End'), type: 'date', required: true },
            {
              name: 'needs_gate', label: tr('আগে যে ধাপে সই লাগবে', 'Step needed first'), type: 'select', required: true, full: true,
              options: WORK_GATES.map((value) => ({ value, label: pair(GATES[value]) })), hint: tr('এই ধাপে সই হওয়ার আগে পর্যায়টির কাজ লেখা যাবে না', 'No work can be recorded on this stage before that step is signed'),
            },
            { name: 'weight', label: tr('পুরো কাজে এর ভাগ', 'Share of all the work'), type: 'number', required: true }, { name: 'sort', label: tr('তালিকায় ক্রম', 'Position in the list'), type: 'number' },
          ]}
          onSave={(v) => {
            need(v, 'name_bn', 'name_en', 'starts_on', 'ends_on', 'needs_gate', 'weight');
            return call('save_build_stage', {
              p_id: s?.id ?? null, p_project: id, p_name_bn: v.name_bn, p_name_en: v.name_en, p_gate: v.needs_gate, p_weight: amount(v.weight, 'invalid_number'),
              p_starts: v.starts_on, p_ends: v.ends_on, p_sort: Math.round(parseNumber(v.sort) ?? 100),
            });
          }}
        />
      );
    }
    case 'plan':
      return (
        <FormDialog
          names={codes}
          title={tr('সময়, অবস্থা ও বাজেট', 'Dates, status and budget')} onClose={onClose}
          initial={{ starts: plan.starts_on, ends: plan.ends_on, status: plan.status, ...plan.budget }}
          fields={[
            { name: 'starts', label: tr('শুরু', 'Start'), type: 'date', required: true }, { name: 'ends', label: tr('শেষ হওয়ার কথা', 'Planned end'), type: 'date', required: true },
            { name: 'status', label: tr('অবস্থা', 'Status'), type: 'select', full: true, options: Object.keys(BUILD_STATUS).map((value) => ({ value, label: pair(BUILD_STATUS[value]) })), hint: tr('সব পর্যায় 100% হলে তবেই প্রকল্প শেষ করা যায়', 'A project can finish only when every stage is at 100%') },
            ...(Object.keys(CATEGORIES) as Category[]).map((c, n): Field => ({ name: c, label: `${pair(CATEGORIES[c])} (৳)`, type: 'number', heading: n === 0 ? tr('বাজেট', 'Budget') : undefined })),
          ]}
          onSave={(v) => call('save_build_plan', {
            p_project: id, p_revision: plan.revision, p_starts: v.starts || null, p_ends: v.ends || null, p_status: v.status, p_planned: plan.planned,
            p_budget: Object.fromEntries((Object.keys(CATEGORIES) as Category[]).filter((c) => v[c] !== undefined && v[c] !== '').map((c) => [c, amount(v[c], 'invalid_amount')])),
          })}
        />
      );
    case 'planned': {
      const materials = items.filter((i) => i.category === 'material');
      return (
        <FormDialog
          names={codes}
          title={tr('কত মাল লাগার কথা', 'Planned materials')} onClose={onClose} initial={{ ...plan.planned }}
          fields={[
            {
              name: 'estimate', label: tr('এস্টিমেট থেকে আনুন', 'Copy from an estimate'), type: 'select', full: true,
              options: data.estimates.map((e) => ({ value: e.id, label: `${e.ref_no} · ${e.name}` })),
              hint: tr('সিমেন্ট, সিলেট ও লোকাল বালি, পাথর, খোয়া, রড, ইট ও টাইলস অপচয়সহ আসবে। রড আসবে মাপ অনুযায়ী (8–25 মিমি)। এস্টিমেট পরে বদলালে এখানে নিজে থেকে বদলাবে না।', 'Copies cement, Sylhet and local sand, stone, brick chips, steel, bricks and tiles, including waste. Steel comes by bar size (8–25 mm). Later changes to the estimate are not copied.'),
            },
            ...materials.map((i): Field => ({
              name: i.key, label: names.item(i.key), type: 'number', suffix: names.unit(i.key),
              show: (v) => !v.estimate || !((ESTIMATE_ITEMS as readonly string[]).includes(i.key) || i.key.startsWith('steel_')),
            })),
          ]}
          onSave={async (v) => {
            const planned: Record<string, number> = {};
            for (const i of materials) if (v[i.key] !== undefined && v[i.key] !== null && v[i.key] !== '') planned[i.key] = amount(v[i.key], 'invalid_quantity');
            const estimate = data.estimates.find((e) => e.id === v.estimate);
            if (estimate) {
              // As the estimate's own page works it out (workOut.ts reopen): the rooms that fit and the foundation, with the
              // project's signed design and the soil report's piles (20 Dec 2026: the working values are no longer saved).
              const defaults = await backend.rpc<DefaultRow[]>('estimate_defaults');
              const start = startValues(Object.fromEntries(defaults.map((d) => [d.key, d])));
              const inputs = reopen(estimate.inputs, await loadWorkContext(backend, estimate.project_id, estimate.soil_report_id), start).choice.inputs;
              const result = calculateEstimate(inputs);
              for (const k of ESTIMATE_ITEMS) planned[k] = Math.round(result.quantities.total[k] * 1000) / 1000;
              // Steel by bar size, as it is bought. Steel with no size in the estimate stays under "steel".
              for (const k of Object.keys(planned)) if (k.startsWith('steel')) delete planned[k];
              for (const [k, kg] of Object.entries(steelBySize(inputs, result))) {
                if (materials.some((m) => m.key === k)) planned[k] = Math.round(kg * 1000) / 1000;
                else planned.steel = Math.round(((planned.steel ?? 0) + kg) * 1000) / 1000;
              }
            }
            return call('save_build_plan', {
              p_project: id, p_revision: plan.revision, p_starts: plan.starts_on, p_ends: plan.ends_on, p_status: plan.status, p_budget: plan.budget, p_planned: planned,
            });
          }}
        />
      );
    }
    case 'team':
      return (
        <FormDialog
          names={codes}
          title={tr('এই প্রকল্পের স্টাফ', 'Staff on this project')} initial={Object.fromEntries(data.team.map((t) => [t.user_id, t.duty]))} onClose={onClose}
          fields={data.staff.filter((u) => u.active).map((u): Field => ({
            name: u.id, label: typed(u.full_name) || '—', type: 'select', full: true, options: [{ value: '', label: tr('এই প্রকল্পে নেই', 'Not on this project') }, ...Object.entries(DUTIES).map(([value, name]) => ({ value, label: pair(name) }))],
          }))}
          onSave={(v) => call('set_build_duties', { p_project: id, p_team: Object.fromEntries(data.staff.filter((u) => u.active && v[u.id]).map((u) => [u.id, v[u.id]])) })}
        >
          {data.staff.length === 0
            ? <Notice>{tr('এখনো কোনো স্টাফ নেই। "ব্যবহারকারী ও অনুমতি" থেকে স্টাফ ঠিক করুন।', 'There are no staff yet. Set a user as staff under "Users & permissions".')}</Notice>
            : <p className="text-sm text-muted">{tr('প্রত্যেকের দায়িত্ব বেছে নিন। যাঁদের দায়িত্ব দেওয়া হবে, শুধু তাঁরাই এই প্রকল্প দেখবেন। তাঁদের "নির্মাণ ও এস্টিমেট" অংশের অনুমতিও থাকতে হবে।', 'Choose each person’s duty. Only people with a duty can see this project. They also need access to "Construction and estimates".')}</p>}
        </FormDialog>
      );
    case 'limit':
      return (
        <FormDialog
          title={tr('অনুমোদন ছাড়া কেনার সীমা', 'Limit for buying without approval')} initial={{ limit: plan.approval_limit ?? '' }} onClose={onClose}
          fields={[{ name: 'limit', label: tr('এক জিনিসে 7 দিনে সর্বোচ্চ (৳)', 'Most for one item within 7 days (৳)'), type: 'number', full: true, hint: tr('0 দিলে সব কেনায় অনুমোদন লাগবে। ফাঁকা রাখলে কোনো সীমা থাকবে না।', 'Use 0 to require approval for everything. Leave it empty for no limit.') }]}
          onSave={(v) => call('set_build_limit', { p_project: id, p_limit: v.limit === undefined || v.limit === null || v.limit === '' ? null : amount(v.limit, 'invalid_amount') })}
        />
      );
    case 'close':
      return <CloseMonth project={id} plan={plan} onClose={onClose} />;
  }
}

/** Chooses the month here, so a report that changes behind the form can never close the wrong one. */
function CloseMonth({ project, plan, onClose }: { project: string; plan: BuildPlan; onClose: () => void }) {
  const { backend, tr } = useApp();
  return (
    <FormDialog
      title={tr('মাসের হিসাব বন্ধ করুন', 'Close a month')} danger saveLabel={tr('বন্ধ করুন', 'Close it')} onClose={onClose}
      fields={[
        { name: 'month', label: tr('কোন তারিখ পর্যন্ত বন্ধ হবে (মাসের শেষ দিন)', 'Close everything up to (last day of a month)'), type: 'date', required: true, full: true },
        { name: 'sure', label: tr('সব কেনা, ব্যবহার, কাজ ও পরিশোধ মিলিয়ে দেখেছি', 'I have checked every cost, use, diary entry and payment'), type: 'checkbox', required: true },
      ]}
      initial={{ month: lastDayOfLastMonth() }}
      onSave={(v) => {
        if (!v.month || v.sure !== true) throw new BackendError('fill_required');
        const { to } = monthPeriod(String(v.month).slice(0, 7));
        if (v.month !== to) throw new BackendError('month_end_needed');
        return backend.rpc('close_build_month', { p_project: project, p_month: v.month });
      }}
    >
      <Notice tone="warn">{tr('এই তারিখ ও এর আগের সব হিসাব চিরদিনের জন্য বন্ধ হবে। পরে আর খোলা যাবে না, নতুন পর্যায়ও যোগ করা যাবে না। ভুল পেলে সংশোধন যোগ হবে খোলা মাসে।', 'Everything up to this date is closed for good. It cannot be reopened, and no new stages can be added. Later corrections go into an open month.')}</Notice>
      {plan.closed_through && <p className="text-sm text-muted">{tr(`এখন ${formatDate(plan.closed_through)} পর্যন্ত বন্ধ আছে।`, `It is now closed up to ${formatDate(plan.closed_through)}.`)}</p>}
    </FormDialog>
  );
}
