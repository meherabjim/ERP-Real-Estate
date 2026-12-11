/** Types and small helpers shared by the parts of a project's construction page. */
import { lazy } from 'react';
import { Undo2 } from 'lucide-react';
import { BackendError } from '../../backend/types';
import { Badge, IconButton } from '../../components/ui';
import { useApp, useData } from '../../context/App';
import type { BuildItem, BuildPlan, BuildStage, Duty, GateSign, Period, Supplier } from '../../lib/build';
import { parseNumber, today } from '../../lib/format';
import type { Estimate, FileRow, Profile, Project } from '../../lib/models';

export const MonthChart = lazy(() => import('../../components/MonthChart'));

export interface Data {
  project: Project; plan: BuildPlan; stages: BuildStage[]; gates: GateSign[]; items: BuildItem[]; suppliers: Supplier[];
  team: { user_id: string; duty: Duty }[]; staff: Profile[]; estimates: Estimate[];
}

export type Dialog =
  | { kind: 'cost' | 'usage' | 'diary' | 'payment'; key: string }
  | { kind: 'supplier'; supplier: Supplier | null }
  | { kind: 'reverse'; entry: 'cost' | 'usage' | 'payment' | 'diary'; id: string; name: string }
  | { kind: 'test'; key: string }
  | { kind: 'cancel_test'; id: string; name: string }
  | { kind: 'gate'; gate: string }
  | { kind: 'stage'; stage: BuildStage | null }
  | { kind: 'plan' | 'planned' | 'team' | 'limit' | 'close' };

/** A quantity with up to three decimal places. */
export const amount = (value: unknown, code: string) => {
  const n = parseNumber(value);
  if (n === null) throw new BackendError(code);
  return n;
};

export const lastDayOfLastMonth = () => new Date(Date.UTC(Number(today().slice(0, 4)), Number(today().slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);

/** The choice that adds a new construction item from the cost form. */
export const NEW_ITEM = '__new_item__';

export interface TabProps { data: Data; admin: boolean; canEdit: boolean; period: Period; open: (d: Dialog) => void }

/** A button that corrects an entry, or a label if it has already been corrected. */
export function Correct({ entry, kind, name, admin, canEdit, open }: {
  entry: { id: string; reverses: string | null; reversed: boolean }; kind: 'cost' | 'usage' | 'payment'; name: string;
} & Pick<TabProps, 'admin' | 'canEdit' | 'open'>) {
  const { tr } = useApp();
  if (entry.reverses) return <Badge tone="warn">{tr('সংশোধন', 'Correction')}</Badge>;
  if (entry.reversed) return <Badge>{tr('বাতিল', 'Reversed')}</Badge>;
  return admin && canEdit ? <IconButton icon={Undo2} label={tr(`${name}: ভুল সংশোধন করুন`, `${name}: correct this`)} onClick={() => open({ kind: 'reverse', entry: kind, id: entry.id, name })} /> : null;
}

/** The files attached to the entries on screen, such as receipts. */
export function useFiles(kind: string) {
  return useData(`files-${kind}`, (b) => b.select<FileRow>('files', { eq: { kind }, order: 'created_at' })).data ?? [];
}
