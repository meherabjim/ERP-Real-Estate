/**
 * Loads what an estimate is worked out with besides its own values (workOut.ts): the pile design signed for its
 * project, and its soil report's readings and pile capacities. The same data the estimate page loads, so the list of
 * estimates shows the totals the estimates show when opened.
 */
import type { Backend } from '../backend/types';
import type { GateSign } from '../lib/build';
import { reportPileChoices } from '../soil/design';
import type { SoilDoc } from '../soil/model';
import { PILE_CHOICES } from './design';
import { loadCapacities } from './strict';
import type { WorkContext } from './workOut';

export async function loadWorkContext(b: Backend, project: string | null, soil: string | null): Promise<Omit<WorkContext, 'start'>> {
  const design = project ? (await b.select<GateSign>('build_gate_signs', { eq: { project_id: project, gate: 'structure' } }))[0]?.design ?? null : null;
  if (!soil) return { design, report: false, plan: null, doc: null };
  const doc = (await b.rpc<{ doc: SoilDoc } | null>('soil_report_data', { p_report: soil }))?.doc ?? null;
  // As on the estimate page: the report's own pile sizes when it has readings, else the usual sizes.
  const sizes = doc ? reportPileChoices(doc) : PILE_CHOICES;
  const capacities = await loadCapacities(b, soil, 'bored', sizes);
  return { design, report: true, plan: sizes.map((s, n) => ({ ...s, capacity: capacities[n] })), doc };
}
