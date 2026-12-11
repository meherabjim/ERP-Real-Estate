/**
 * What a flat costs each month with a home loan: the usual equal monthly instalment (EMI) formula.
 * The rate and the share a bank lends are only starting values; the buyer checks them with the bank.
 */
import { useId, useState } from 'react';
import { useApp } from '../context/App';
import { formatMoney, parseNumber } from '../lib/format';
import { Card } from './ui';

/** The equal monthly payment for a loan, at a yearly rate in percent. */
export function monthlyInstalment(loan: number, yearlyRate: number, years: number) {
  const months = Math.round(years * 12);
  if (!(loan > 0) || !(months > 0)) return 0;
  const r = yearlyRate / 1200;
  if (r <= 0) return loan / months;
  return (loan * r * (1 + r) ** months) / ((1 + r) ** months - 1);
}

export function LoanCalculator({ prices }: { prices: number[] }) {
  const { tr } = useApp();
  const id = useId();
  const first = prices.length ? Math.min(...prices) : 0;
  const [form, setForm] = useState({ price: first ? String(first) : '', down: '30', rate: '12', years: '20' });
  const num = (k: keyof typeof form) => parseNumber(form[k]) ?? 0;
  const price = num('price');
  const down = Math.min(Math.max(num('down'), 0), 100);
  const loan = price * (1 - down / 100);
  const years = Math.min(Math.max(num('years'), 0), 30);
  const emi = monthlyInstalment(loan, Math.max(num('rate'), 0), years);
  const paid = emi * Math.round(years * 12);
  const field = (k: keyof typeof form, label: string, suffix: string) => (
    <label htmlFor={`${id}-${k}`} className="text-sm">
      <span className="text-muted">{label}</span>
      <span className="mt-1 flex items-center gap-2">
        <input id={`${id}-${k}`} className="input" inputMode="decimal" autoComplete="off" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
        <span className="shrink-0 text-muted">{suffix}</span>
      </span>
    </label>
  );
  return (
    <Card title={tr('কিস্তিতে কিনলে মাসে কত', 'Monthly cost with a home loan')} subtitle={tr('একটি আনুমানিক হিসাব; ব্যাংকের আসল হার ও শর্ত আলাদা হতে পারে', 'An estimate only; the bank’s real rate and terms may differ')}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {field('price', tr('ফ্ল্যাটের দাম', 'Flat price'), '৳')}
        {field('down', tr('নিজের টাকা (ডাউন পেমেন্ট)', 'Your own money (down payment)'), '%')}
        {field('rate', tr('ব্যাংকের সুদের হার (বছরে)', 'Bank interest rate (yearly)'), '%')}
        {field('years', tr('কত বছরে শোধ', 'Years to repay'), tr('বছর', 'years'))}
      </div>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <div><dt className="text-muted">{tr('ব্যাংক ঋণ', 'Bank loan')}</dt><dd className="text-lg font-bold">{formatMoney(Math.round(loan))}</dd></div>
        <div><dt className="text-muted">{tr('মাসিক কিস্তি', 'Monthly instalment')}</dt><dd className="text-lg font-bold">{formatMoney(Math.round(emi))}</dd></div>
        <div><dt className="text-muted">{tr('মোট সুদ', 'Total interest')}</dt><dd className="text-lg font-bold">{formatMoney(Math.round(Math.max(paid - loan, 0)))}</dd></div>
      </dl>
      <p className="mt-3 text-sm text-muted">{tr(
        'সাধারণত ব্যাংক দামের বড় অংশ ঋণ দেয়, বাকিটা নিজের টাকায় দিতে হয়। নিবন্ধন ফি, স্ট্যাম্প ও অন্যান্য সরকারি খরচ এই হিসাবের বাইরে; সরকারি হার দেখে নিন। কিস্তি সাধারণত মাসিক আয়ের এক-তৃতীয়াংশের মধ্যে রাখা নিরাপদ।',
        'Banks usually lend most of the price; the rest is your own money. Registration fees, stamp duty and other government costs are not included; check the current government rates. It is usually safer to keep the instalment within a third of your monthly income.')}</p>
    </Card>
  );
}
