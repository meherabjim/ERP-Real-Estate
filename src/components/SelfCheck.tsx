/** The estimate's own check: each figure against its usual range, with the reason to look again when it is outside. */
import { AlertTriangle, Check, X } from 'lucide-react';
import { useApp } from '../context/App';
import type { Inputs, Result } from '../estimator/calc';
import { selfChecks, type CheckState } from '../estimator/selfCheck';

const STATE: Record<CheckState, [string, string]> = { ok: ['ঠিক আছে', 'Usual'], low: ['কম', 'Low'], high: ['বেশি', 'High'] };

export function SelfCheckTable({ inputs, result, print = false }: { inputs: Inputs; result: Result; print?: boolean }) {
  const { tr } = useApp();
  const checks = selfChecks(inputs, result);
  if (!checks.length) return null;
  const off = checks.filter((c) => c.state !== 'ok').length;
  return (
    <div data-testid="self-check">
      <p className={print ? 'mb-1' : 'mb-2 text-sm'}>{off
        ? tr(`${checks.length}টি হিসাবের মধ্যে ${off}টি সাধারণ সীমার বাইরে। এগুলো ভুল নাও হতে পারে, তবে আরেকবার দেখে নিন।`, `${off} of ${checks.length} figures are outside the usual range. They may not be wrong, but look at them again.`)
        : tr(`${checks.length}টি হিসাবই সাধারণ সীমার মধ্যে।`, `All ${checks.length} figures are in the usual range.`)}</p>
      {/* Fixed column shares (combined round, phase 2): long values wrap inside their column instead of pushing the
          table wider than its card; the result word stays on one line. */}
      <div className="overflow-x-auto">
      <table className="table table-fixed min-w-[32rem]">
        <colgroup><col className="w-[34%]" /><col className="w-[20%]" /><col className="w-[24%]" /><col className="w-[22%]" /></colgroup>
        <thead><tr><th>{tr('যা দেখা হলো', 'Checked')}</th><th className="text-end">{tr('এই এস্টিমেটে', 'This estimate')}</th><th className="text-end">{tr('সাধারণত', 'Usually')}</th><th className="whitespace-nowrap">{tr('ফল', 'Result')}</th></tr></thead>
        <tbody>
          {checks.map((c) => (
            <tr key={c.id}>
              <td>{tr(...c.name)}{c.why && <span className="block text-xs text-muted">{tr(...c.why)}</span>}</td>
              <td className="text-end tabular-nums">{tr(...c.value)}</td>
              <td className="text-end tabular-nums">{tr(...c.usual)}</td>
              {/* One status palette with an icon, so a black-and-white print still reads (combined round, phase 5):
                  green usual, amber look again, red only for a missing foundation. */}
              <td className={`whitespace-nowrap font-semibold ${c.id === 'foundation' ? 'text-bad' : c.state === 'ok' ? 'text-good' : 'text-warn'}`} data-state={c.id === 'foundation' ? 'error' : c.state === 'ok' ? 'ok' : 'check'}>
                <span className="inline-flex items-center gap-1">
                  {c.id === 'foundation' ? <X size={12} aria-hidden /> : c.state === 'ok' ? <Check size={12} aria-hidden /> : <AlertTriangle size={12} aria-hidden />}
                  {c.id === 'foundation' ? tr('নেই', 'Missing') : tr(...STATE[c.state])}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className={print ? 'mt-1 text-xs text-muted' : 'mt-2 text-xs text-muted'}>{tr(
        'সীমাগুলো বাংলাদেশে প্রচলিত হিসাবের নিয়ম থেকে নেওয়া, নির্মিত এলাকার প্রতি বর্গফুটে। পরিমাণ জরিপকারী বা প্রকৌশলীর সাথে মিলিয়ে নিন।',
        'The ranges are common rules of thumb in Bangladesh, per sq ft of built-up area. Check them with a quantity surveyor or the engineer.',
      )}</p>
    </div>
  );
}
