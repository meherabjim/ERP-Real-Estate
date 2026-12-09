/** Every form on the soil report page. */
import { useNavigate } from 'react-router-dom';
import { BackendError } from '../../backend/types';
import { useApp } from '../../context/App';
import {
  LAB_FIELDS, LAB_TYPES, PILE_NAMES, PSI_TO_KPA, SOIL_NAMES, SOURCE_NAMES, UNIT_NAMES, type Borehole, type ForceUnit, type Lab, type LabType,
  type PileRow, type PileValue, type SoilDoc,
} from '../../soil/model';
import { layerLines, mergePiles, parseLayers, parsePiles, parseSpt, sptLines, toMetres, type LengthUnit } from '../../soil/parse';
import { FormDialog, Notice, type Field, type Values } from '../../components/ui';
import { detailValues, readDetails, readNumber, useReportFields } from '../SoilReports';
import { type Data, type Dialog, PCF_TO_KN, round } from './shared';

export const sameLab = (a: Lab, b: Lab) => a.test_type === b.test_type && a.source === b.source && a.depth_m === b.depth_m;

export function Dialogs({ dialog, data, onClose }: { dialog: Dialog; data: Data; onClose: () => void }) {
  const { me, backend, tr, pair, lang } = useApp();
  const navigate = useNavigate();
  const reportFields = useReportFields();
  const { report, doc, projects } = data;
  const saveDoc = (next: SoilDoc) => backend.rpc('save_soil_report_both', { p_id: report.id, p_revision: report.revision, p_doc: { title_en: report.title_en, ...next } });
  const updateHole = (code: string, change: (h: Borehole) => Borehole) =>
    saveDoc({ ...doc, boreholes: doc.boreholes.map((h) => (h.code === code ? change(h) : h)) });

  // Units have no default, so nobody saves feet as metres, or one kind of ton as another, by accident.
  const lengthUnit: Field = {
    name: 'length', label: tr('মাপের একক', 'Length unit'), type: 'select', required: true,
    options: [{ value: 'metric', label: tr('মিটার', 'Metres') }, { value: 'imperial', label: tr('ফুট (পাইলের ব্যাস ইঞ্চিতে)', 'Feet (inches for pile diameter)') }],
  };
  const forceUnit: Field = {
    name: 'unit', label: tr('ক্ষমতার একক', 'Force unit'), type: 'select', required: true, full: true,
    options: (Object.keys(UNIT_NAMES) as ForceUnit[]).map((u) => ({ value: u, label: pair(UNIT_NAMES[u]) })),
    hint: tr('শুধু "টন" লেখা থাকলে মাটি পরীক্ষার প্রতিষ্ঠানকে জিজ্ঞেস করুন', 'If the report only says "ton", ask the soil consultant'),
  };
  const pileType: Field = {
    name: 'pile_type', label: tr('পাইলের ধরন', 'Pile type'), type: 'select', required: true,
    options: (['bored', 'precast'] as const).map((p) => ({ value: p, label: pair(PILE_NAMES[p]) })),
  };
  const need = (v: Values, ...names: string[]) => { if (names.some((n) => !v[n])) throw new BackendError('fill_required'); };

  switch (dialog.kind) {
    case 'details':
      return (
        <FormDialog
          title={tr('রিপোর্টের তথ্য বদলান', 'Edit report details')} fields={reportFields(projects, me!.role === 'super_admin' || me!.role === 'staff')} initial={{ ...detailValues(doc), title_en: report.title_en }} onClose={onClose}
          onSave={(v) => saveDoc({ ...doc, ...readDetails(v) })}
        />
      );
    case 'question':
      return (
        <FormDialog
          title={tr('প্রকৌশলীর কাছে প্রশ্ন', 'Question for the engineer')} onClose={onClose}
          fields={[
            { name: 'question', label: tr('প্রশ্ন (বাংলায়)', 'Question in Bangla'), type: 'textarea', required: true },
            { name: 'question_en', label: tr('প্রশ্ন (ইংরেজিতে)', 'Question in English'), type: 'textarea' },
          ]}
          onSave={(v) => backend.rpc('add_soil_question', { p_report: report.id, p_question: v.question ?? '', p_question_en: v.question_en ?? '' })}
        />
      );
    case 'answer':
      return (
        <FormDialog
          title={tr('প্রকৌশলীর উত্তর লিখুন', 'Record the engineer’s answer')} onClose={onClose}
          fields={[{ name: 'answer', label: tr('উত্তর (বাংলায়)', 'Answer in Bangla'), type: 'textarea', required: true, hint: tr('কে উত্তর দিয়েছেন তা-ও লিখুন। সেভ করার পরে বদলানো যায় না।', 'Also say who answered. It cannot be changed after saving.') },
            { name: 'answer_en', label: tr('উত্তর (ইংরেজিতে)', 'Answer in English'), type: 'textarea' }]}
          onSave={(v) => backend.rpc('answer_soil_question', { p_id: dialog.question.id, p_answer: v.answer ?? '', p_answer_en: v.answer_en ?? '' })}
        >
          <p className="text-sm">{lang === 'en' ? dialog.question.question_en || dialog.question.question : dialog.question.question}</p>
        </FormDialog>
      );
    case 'accept':
      return (
        <FormDialog
          title={tr('সই করা রিপোর্ট গ্রহণ করুন', 'Accept the signed report')} saveLabel={tr('গ্রহণ করুন', 'Accept')} onClose={onClose}
          fields={[{ name: 'note', label: tr('কী যাচাই করেছেন', 'What you checked'), type: 'textarea', required: true, hint: tr('যেমন: সই, সিল ও লাইসেন্স নম্বর কীভাবে মিলিয়েছেন', 'For example: how you checked the signature, seal and licence number') }]}
          onSave={(v) => backend.rpc('accept_soil_report', { p_id: report.id, p_revision: report.revision, p_note: v.note ?? '' })}
        >
          <Notice tone="warn">{tr('গ্রহণ করার পরে রিপোর্টের তথ্য আর বদলানো যাবে না। আপলোড করা ফাইলে প্রকৌশলীর আসল সই ও লাইসেন্স নম্বর নিজে দেখে নিন। এটি প্রকৌশলীর সইয়ের বিকল্প নয়।', 'The report data cannot be changed after this. Check the engineer’s real signature and licence number in the uploaded file yourself. This does not replace the engineer’s signature.')}</Notice>
        </FormDialog>
      );
    case 'archive':
      return (
        <FormDialog
          title={report.title} danger saveLabel={tr('তালিকা থেকে সরান', 'Remove from list')} success={tr('তালিকা থেকে সরানো হয়েছে।', 'Removed from the list.')} fields={[]} onClose={onClose}
          onSave={async () => { await backend.rpc('archive_soil_report', { p_id: report.id }); navigate('/soil'); }}
        >
          <p className="text-sm">{tr('রিপোর্টটি আর তালিকায় দেখা যাবে না। এর রেকর্ড থেকে যাবে।', 'The report will no longer be in the list. Its record is kept.')}</p>
        </FormDialog>
      );
    case 'remove':
      return (
        <FormDialog
          title={dialog.name} danger saveLabel={tr('মুছুন', 'Remove')} success={tr('মুছে ফেলা হয়েছে।', 'Removed.')} fields={[]} onClose={onClose}
          onSave={() => saveDoc(dialog.change(doc))}
        >
          <p className="text-sm">{tr('রিপোর্ট থেকে এই তথ্য মুছে যাবে। পরিবর্তনটি অডিট লগে থাকবে।', 'This will be removed from the report. The audit log keeps a record of the change.')}</p>
        </FormDialog>
      );
    case 'borehole': {
      const h = dialog.hole;
      return (
        <FormDialog
          title={h ? h.code : tr('নতুন বোরহোল', 'New borehole')} onClose={onClose}
          initial={h ? {
            code: h.code, length: 'metric', depth: h.total_depth_m, water: h.groundwater_m, layers: layerLines(h.layers), spt: sptLines(h.spt, (s) => pair(SOIL_NAMES[s])),
          } : {}}
          fields={[
            { name: 'code', label: tr('বোরহোলের নম্বর', 'Borehole number'), required: true, disabled: Boolean(h), hint: tr('যেমন BH-1', 'For example BH-1') },
            { ...lengthUnit, hint: tr('নিচের সব গভীরতা ও পুরুত্ব এই এককে দিন', 'Use this unit for every depth and thickness below') },
            { name: 'depth', label: tr('বোরিংয়ের মোট গভীরতা', 'Total boring depth'), type: 'number', required: true },
            { name: 'water', label: tr('পানির স্তরের গভীরতা', 'Depth to water'), type: 'number' },
            { name: 'layers', label: tr('মাটির স্তর', 'Soil layers'), type: 'textarea', hint: tr('প্রতি লাইনে: পুরুত্ব, বাংলা বর্ণনা | ইংরেজি বর্ণনা। ইংরেজি না দিলেও চলবে।', 'One per line: thickness, Bangla description | English description. The English part is optional.') },
            { name: 'spt', label: tr('SPT মান', 'SPT values'), type: 'textarea', hint: tr('প্রতি লাইনে: গভীরতা, মাটি (কাদা, পলি বা বালি), মাঠের মান, শক্তি সংশোধিত মান, পুরো সংশোধিত মান। শেষের দুটি না থাকলে বাদ দিন। যেমন: 5, কাদা, 4, 4, 4', 'One per line: depth, soil (clay, silt or sand), field value, energy-corrected value, fully corrected value. Leave out the last two if missing. For example: 5, clay, 4, 4, 4') },
          ]}
          onSave={(v) => {
            need(v, 'code', 'length');
            const unit = v.length as LengthUnit;
            const water = readNumber(v.water);
            const fields = {
              total_depth_m: toMetres(readNumber(v.depth, true)!, unit), groundwater_m: water === null ? null : toMetres(water, unit),
              layers: parseLayers(v.layers ?? '', unit), spt: parseSpt(v.spt ?? '', unit),
            };
            if (h) return updateHole(h.code, (x) => ({ ...x, ...fields }));
            return saveDoc({ ...doc, boreholes: [...doc.boreholes, { code: String(v.code).trim(), ...fields, labs: [], capacities: [] }] });
          }}
        />
      );
    }
    case 'lab': {
      const types = Object.keys(LAB_TYPES) as LabType[];
      return (
        <FormDialog
          title={`${dialog.hole.code}: ${tr('ল্যাব পরীক্ষা', 'lab test')}`} onClose={onClose}
          fields={[
            { name: 'test_type', label: tr('পরীক্ষার ধরন', 'Test type'), type: 'select', required: true, options: types.map((t) => ({ value: t, label: pair(LAB_TYPES[t].name) })) },
            { name: 'source', label: tr('রিপোর্টের কোন পাতা', 'Page in the report'), type: 'select', required: true, options: (['sheet', 'summary'] as const).map((s) => ({ value: s, label: pair(SOURCE_NAMES[s]) })), hint: tr('দুই জায়গার ফল আলাদা করে দিলে গরমিল ধরা পড়বে', 'Enter both pages separately so mismatches can be found') },
            { ...lengthUnit, hint: undefined },
            { name: 'depth', label: tr('নমুনার গভীরতা', 'Sample depth'), type: 'number', required: true, hint: tr('একটি সীমা দেওয়া থাকলে ওপরের গভীরতা দিন', 'For a range, enter the upper depth') },
            { name: 'sample_no', label: tr('নমুনার নম্বর', 'Sample number') },
            {
              name: 'units', label: tr('চাপ ও একক ওজনের একক', 'Pressure and unit weight units'), type: 'select', required: true,
              show: (v) => ['ucs', 'direct_shear'].includes(v.test_type),
              options: [{ value: 'si', label: tr('কিলোপ্যাসকেল এবং কিলোনিউটন/ঘনমিটার', 'kPa and kN/m³') }, { value: 'us', label: tr('পিএসআই এবং পাউন্ড/ঘনফুট', 'psi and lb/ft³ (pcf)') }],
            },
            ...Object.entries(LAB_FIELDS).map(([key, f]): Field => ({
              name: key, label: pair(f.name), type: 'number', suffix: ['qu_kpa', 'cohesion_kpa', 'dry_unit_weight'].includes(key) ? undefined : pair(f.unit),
              show: (v) => Boolean(v.test_type) && LAB_TYPES[v.test_type as LabType].fields.includes(key),
            })),
          ]}
          onSave={(v) => {
            need(v, 'test_type', 'source', 'length');
            const type = v.test_type as LabType;
            if (['ucs', 'direct_shear'].includes(type)) need(v, 'units');
            const results: Record<string, number> = {};
            for (const key of LAB_TYPES[type].fields) {
              const n = readNumber(v[key]);
              if (n === null) continue;
              const us = v.units === 'us' && ['ucs', 'direct_shear'].includes(type);
              const factor = us && key.endsWith('_kpa') ? PSI_TO_KPA : us && key === 'dry_unit_weight' ? PCF_TO_KN : 1;
              results[key] = factor === 1 ? n : round(n * factor);
            }
            const lab: Lab = {
              test_type: type, source: v.source, sample_no: v.sample_no ?? '', results,
              depth_m: toMetres(readNumber(v.depth, true)!, v.length),
            };
            return updateHole(dialog.hole.code, (h) => ({ ...h, labs: [...h.labs.filter((x) => !sameLab(x, lab)), lab] }));
          }}
        />
      );
    }
    case 'piles':
      return (
        <FormDialog
          title={`${dialog.hole.code}: ${tr('পাইলের ক্ষমতা', 'pile capacity')}`} onClose={onClose}
          fields={[
            pileType, lengthUnit, forceUnit,
            { name: 'rows', label: tr('ক্ষমতার টেবিল', 'Capacity table'), type: 'textarea', required: true, hint: tr('প্রতি লাইনে: ব্যাস, গভীরতা, অনুমোদিত ক্ষমতা, গায়ের মোট ক্ষমতা, তলার ক্ষমতা, পাইলের ওজন। শেষের তিনটি একসাথে দিন, বা বাদ দিন। একই পাইল আবার দিলে আগের মান বদলে যাবে।', 'One per line: diameter, depth, allowable capacity, total skin friction, end bearing, pile weight. Give all of the last three or none. Entering the same pile again replaces its values.') },
          ]}
          onSave={(v) => {
            need(v, 'pile_type', 'length', 'rows');
            if (!v.unit) throw new BackendError('unit_unclear');
            const rows: PileRow[] = parsePiles(v.rows, v.length, v.unit, v.pile_type);
            return updateHole(dialog.hole.code, (h) => ({ ...h, capacities: mergePiles(h.capacities, rows) }));
          }}
        />
      );
    case 'conclusion':
      return (
        <FormDialog
          title={tr('রিপোর্টের সিদ্ধান্তে পাইলের ক্ষমতা', 'Pile capacity in the conclusion')} onClose={onClose}
          fields={[
            pileType, lengthUnit, forceUnit,
            { name: 'rows', label: tr('সিদ্ধান্তের মান', 'Conclusion values'), type: 'textarea', required: true, hint: tr('প্রতি লাইনে: ব্যাস, গভীরতা, ক্ষমতা। যেমন: 20, 60, 70', 'One per line: diameter, depth, capacity. For example: 20, 60, 70') },
          ]}
          onSave={(v) => {
            need(v, 'pile_type', 'length', 'rows');
            if (!v.unit) throw new BackendError('unit_unclear');
            const rows = parsePiles(v.rows, v.length, v.unit, v.pile_type)
              .map(({ pile_type, diameter_m, depth_m, value, unit }): PileValue => ({ pile_type, diameter_m, depth_m, value, unit }));
            return saveDoc({ ...doc, conclusions: mergePiles(doc.conclusions, rows) });
          }}
        />
      );
    case 'loadTest':
      return (
        <FormDialog
          title={tr('পাইল লোড টেস্ট', 'Pile load test')} onClose={onClose}
          fields={[
            pileType,
            { name: 'date', label: tr('টেস্টের তারিখ', 'Test date'), type: 'date', required: true },
            { name: 'diameter', label: tr('পাইলের ব্যাস', 'Pile diameter'), type: 'number', required: true, suffix: tr('মিটার', 'm') },
            { name: 'length_m', label: tr('পাইলের দৈর্ঘ্য', 'Pile length'), type: 'number', required: true, suffix: tr('মিটার', 'm') },
            { name: 'load', label: tr('সর্বোচ্চ টেস্ট লোড', 'Highest test load'), type: 'number', required: true, suffix: pair(UNIT_NAMES.kN) },
            { name: 'result', label: tr('ফল', 'Result'), type: 'select', required: true, options: [{ value: 'pass', label: tr('পাস', 'Passed') }, { value: 'fail', label: tr('ফেল', 'Failed') }] },
            { name: 'engineer', label: tr('প্রকৌশলীর নাম', 'Engineer’s name'), required: true },
            { name: 'license', label: tr('লাইসেন্স নম্বর', 'Licence number'), required: true },
          ]}
          onSave={async (v) => {
            need(v, 'pile_type', 'date', 'result');
            return backend.rpc('add_load_test', {
              p_report: report.id, p_pile_type: v.pile_type, p_diameter: readNumber(v.diameter, true), p_length: readNumber(v.length_m, true),
              p_load_kn: readNumber(v.load, true), p_passed: v.result === 'pass', p_date: v.date, p_engineer: v.engineer ?? '', p_license: v.license ?? '',
            });
          }}
        >
          <Notice tone="warn">{tr('সই করা টেস্ট রিপোর্ট দেখে তথ্য দিন। সেভ করার পরে বদলানো বা মোছা যায় না।', 'Copy the details from the signed test report. They cannot be changed or deleted after saving.')}</Notice>
        </FormDialog>
      );
  }
}
