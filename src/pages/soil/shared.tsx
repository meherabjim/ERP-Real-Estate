/** Types and helpers shared by the parts of a soil report page. */
import type { HoleRow } from '../../components/SoilDetails';
import type { Capacity } from '../../estimator/strict';
import type { FileRow, Project } from '../../lib/models';
import type { Borehole, LoadTest, Question, SoilDoc, SoilReport } from '../../soil/model';

export const PCF_TO_KN = 0.157087;

export const round = (n: number, digits = 2) => Number(n.toFixed(digits));

export interface PileSize { pile_type: 'bored' | 'precast'; diameter_m: number; depth_m: number }

export type SizeResult = PileSize & { capacity: Capacity };

export interface Data {
  report: SoilReport; doc: SoilDoc; questions: Question[]; tests: LoadTest[]; files: FileRow[]; projects: Project[]; sizes: SizeResult[]; holes: HoleRow[];
}

export type Dialog =
  | { kind: 'details' | 'question' | 'accept' | 'archive' | 'conclusion' | 'loadTest' }
  | { kind: 'answer'; question: Question }
  | { kind: 'borehole'; hole: Borehole | null }
  | { kind: 'lab' | 'piles'; hole: Borehole }
  | { kind: 'remove'; name: string; change: (doc: SoilDoc) => SoilDoc };
