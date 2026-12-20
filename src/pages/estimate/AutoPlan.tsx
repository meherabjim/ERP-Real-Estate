/** The plan the app works out from the land, and the choices it makes itself, with a button to use an option. */
import { Sparkles } from 'lucide-react';
import { useApp } from '../../context/App';
import { autoPlan, usesOption } from '../../estimator/autoplan';
import type { Inputs } from '../../estimator/calc';
import type { FoundationSource } from '../../estimator/design';
import { USUAL_COVERAGE, USUAL_FAR } from '../../estimator/inputs';
import { forcedNote, hasFire, hasLift, hasSubstation, LIFT_FLOORS, SERVICES_FLOORS } from '../../estimator/works';
import { Badge } from '../../components/ui';

const n = (x: number) => Math.round(x).toLocaleString('en-IN');

export function AutoPlan({ inputs, source, onUse }: { inputs: Inputs; source: FoundationSource; onUse?: (values: Inputs) => void }) {
  const { tr } = useApp();
  const plan = autoPlan(inputs);
  if (!plan) return null;
  const floors = inputs.buildingFloors ?? inputs.floors;
  const yes = (on: boolean, what: [string, string], why: [string, string]) => tr(
    `${what[0]}: ${on ? 'ধরা হয়েছে' : 'ধরা হয়নি'}, ${why[0]}`,
    `${what[1]}: ${on ? 'counted' : 'not counted'}, ${why[1]}`,
  );
  const ruleWhy = (key: string): [string, string] => (inputs[key] ?? 'auto') === 'auto'
    ? [`কারণ ভবন ${floors} তলা (৬ তলা থেকে ধরা হয়)।`, `as the building has ${floors} ${floors === 1 ? 'floor' : 'floors'} (counted from 6).`]
    : ['আপনার বেছে নেওয়া মতো।', 'as you chose.'];
  const rooms = tr(`${inputs.bedrooms}টি শোবার ঘর, ${inputs.washrooms}টি বাথরুম ও ${inputs.kitchens}টি রান্নাঘর`, `${inputs.bedrooms} bedrooms, ${inputs.washrooms} washrooms and ${inputs.kitchens} kitchen(s)`);
  return (
    <div className="mt-4 space-y-3 rounded-lg border border-line bg-sunken p-3 text-sm" id="auto-plan">
      <p className="flex items-center gap-2 font-semibold"><Sparkles size={16} className="text-accent" aria-hidden />{tr('জমি দেখে নিজে থেকে পরামর্শ', 'Suggested from the land')}</p>
      <p>{tr(
        `জমি ${n(plan.land)} বর্গফুট। সাধারণ নিয়মে জমির প্রায় ${USUAL_COVERAGE}% ঢাকা যায়, তাই প্রতি তলায় প্রায় ${n(plan.buildable)} বর্গফুট। ${rooms} রাখতে প্রতিটি ফ্ল্যাট কমপক্ষে প্রায় ${n(plan.smallest)} বর্গফুট হতে হবে। সাধারণ নিয়মে মোট মেঝে জমির প্রায় ${USUAL_FAR} গুণ, তাই এই মাপের প্রায় ${plan.floors}টি তলা (নিচের পার্কিং গোনা হয় না)।`,
        `The land is ${n(plan.land)} sq ft. Usually about ${USUAL_COVERAGE}% of it can be covered, so about ${n(plan.buildable)} sq ft a floor. To hold ${rooms}, each flat must be at least about ${n(plan.smallest)} sq ft. With the usual floor area ratio of about ${USUAL_FAR}, that is about ${plan.floors} ${plan.floors === 1 ? 'floor' : 'floors'} of this size (a parking ground floor is not counted).`,
      )}</p>
      {plan.options.length === 0 ? (
        <p className="font-medium text-bad">{tr('এই জমিতে এই ঘরগুলো নিয়ে একটি ফ্ল্যাটও ধরে না। ঘর কমান বা আরও জমি নিন।', 'Not even one flat with these rooms fits on this land. Use fewer rooms or more land.')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {plan.options.map((o) => {
            const used = usesOption(inputs, o);
            return (
              <li key={o.units} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  {tr(`প্রতি তলায় ${o.units}টি ফ্ল্যাট × ${n(o.unitArea)} বর্গফুট`, `${o.units} ${o.units === 1 ? 'flat' : 'flats'} a floor × ${n(o.unitArea)} sq ft`)}
                  {!o.roomy && <span className="block text-xs text-muted">{tr('ঘর ধরে, তবে বেশ ছোট', 'The rooms fit, but they are small')}</span>}
                </span>
                {o.best && <Badge tone="good">{tr('পরামর্শ', 'Suggested')}</Badge>}
                {used ? <span className="text-xs text-muted">{tr('এটি ব্যবহার হচ্ছে', 'In use')}</span>
                  : onUse && <button type="button" className="btn" onClick={() => onUse({ units: o.units, unitArea: o.unitArea, ...(inputs.groundUnits == null ? {} : { groundUnits: o.units }) })}
                    aria-label={tr(`প্রতি তলায় ${o.units}টি ফ্ল্যাট বসান`, `Use ${o.units} ${o.units === 1 ? 'flat' : 'flats'} a floor`)}>{tr('বসান', 'Use')}</button>}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted">{tr(
        'পরামর্শ: যত বেশি ফ্ল্যাট ধরে, তবে প্রতিটিতে ঘরগুলো আরামে আঁটে (সবচেয়ে ছোট মাপের চেয়ে অন্তত ১৫% বড়)। আসল নকশা জমির আকার, রাস্তা ও রাজউকের নিয়মে স্থপতি ঠিক করবেন।',
        'Suggested: the most flats whose rooms still fit comfortably (at least 15% above the smallest size). The architect sets the real plan from the shape of the land, the road and RAJUK rules.',
      )}</p>
      <div>
        <p className="font-medium">{tr('নিজে থেকে নেওয়া সিদ্ধান্ত', 'Choices made automatically')}</p>
        <ul className="mt-1 list-disc space-y-0.5 ps-5">
          <li>{(inputs.withLift ?? 'auto') === 'auto' ? yes(hasLift(inputs), ['লিফট', 'Lift'], ruleWhy('withLift'))
            : hasLift(inputs) ? tr('লিফট: ধরা হয়েছে, আপনার বেছে নেওয়া মতো।', 'Lift: counted, as you chose.')
              : (floors ?? 0) >= LIFT_FLOORS
                ? <strong className="text-bad">{tr(`লিফট: ধরা হয়নি, কিন্তু ${floors} তলা ভবনে লিফট লাগে। পরামর্শ: "লিফট" ঘরে "হ্যাঁ" দিন।`, `Lift: not counted, but a ${floors}-floor building needs one. Suggested: set "Lift" to "Yes".`)}</strong>
                : tr('লিফট: ধরা হয়নি। চাইলে "লিফট" ঘরে "হ্যাঁ" দিন।', 'Lift: not counted. Set "Lift" to "Yes" to add one.')}</li>
          <li>{(inputs.withSubstation ?? 'no') === 'no' && floors >= SERVICES_FLOORS
            ? tr(`সাবস্টেশন: ধরা হয়নি। পরামর্শ: ${floors} তলা ভবনে সাধারণত বিদ্যুৎ সাবস্টেশন লাগে (${SERVICES_FLOORS} তলা থেকে); বিদ্যুৎ বিভাগের সাথে মিলিয়ে নিন।`,
              `Substation: not counted. Suggested: a ${floors}-floor building usually needs an electric substation (from ${SERVICES_FLOORS} floors); check with the power company.`)
            : yes(hasSubstation(inputs), ['সাবস্টেশন', 'Substation'], ruleWhy('withSubstation'))}</li>
          <li>{forcedNote('fire', inputs)
            ? tr(`অগ্নিনির্বাপণ ব্যবস্থা: ধরা হয়েছে, উঁচু ভবন বলে যোগ করা হয়েছে (৩৩ মিটারের বেশি); "না" দেওয়া থাকলেও বাদ দেওয়া যায় না।`,
              'Fire fighting system: counted, added because the building is a high-rise (over 33 m); it cannot be left out even when set to "No".')
            : (inputs.withFire ?? 'no') === 'no' && floors >= SERVICES_FLOORS
              ? tr(`অগ্নিনির্বাপণ ব্যবস্থা: ধরা হয়নি। পরামর্শ: ${floors} তলা ভবনে ফায়ার সার্ভিসের ছাড়পত্রের জন্য সাধারণত এটি লাগে (${SERVICES_FLOORS} তলা থেকে)।`,
                `Fire fighting system: not counted. Suggested: a ${floors}-floor building usually needs one for the fire service's approval (from ${SERVICES_FLOORS} floors).`)
              : yes(hasFire(inputs), ['অগ্নিনির্বাপণ ব্যবস্থা', 'Fire fighting system'], ruleWhy('withFire'))}</li>
          <li>{source === 'design'
            ? tr('ভিত: প্রকল্পের সই করা কাঠামোর নকশা থেকে পাইল।', 'Foundation: piles from the project’s signed structural design.')
            : source === 'report'
            ? tr('ভিত: মাটির রিপোর্ট থেকে পাইলের সংখ্যা, ব্যাস ও দৈর্ঘ্য।', 'Foundation: the number, width and length of the piles come from the soil report.')
            : source === 'assumedPiles'
              ? tr('ভিত: ধরে নেওয়া মাটিতে পাইল; আনুমানিক, মাটির রিপোর্ট লাগবে।', 'Foundation: piles on an assumed soil; approximate, soil report needed.')
              : source === 'footing'
              ? tr(`ভিত: ${floors} তলা ভবনের জন্য ফুটিং।`, `Foundation: footings for a building of ${floors} ${floors === 1 ? 'floor' : 'floors'}.`)
              : source === 'strip'
              ? tr('ভিত: ভারবাহী ইটের দেয়ালের নিচে ইটের ধাপ ফুটিং; কলাম, বিম ও পাইল নেই।', 'Foundation: a stepped brick footing under load-bearing brick walls; no columns, beams or piles.')
              : source === 'raft'
              ? tr(`ভিত: ${floors} তলা ভবনের জন্য র‍্যাফট।`, `Foundation: a raft for a building of ${floors} ${floors === 1 ? 'floor' : 'floors'}.`)
              : tr('ভিত: ধরা যায়নি; ধরে নেওয়া পাইলও ভবনের নিচে ধরে না। মাটির রিপোর্ট লাগবে।', 'Foundation: none counted; even assumed piles do not fit under the building. A soil report is needed.')}</li>
        </ul>
      </div>
    </div>
  );
}
