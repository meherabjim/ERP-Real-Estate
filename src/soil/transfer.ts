/** Saves a soil report to a file, and reads it back, for example to move it to the live site. */
import { BackendError } from '../backend/types';
import type { Question, SoilDoc } from './model';

const FORMAT = 'real-estate-erp/soil-report';

export interface SoilFile {
  format: string;
  version: 1;
  report: Omit<SoilDoc, 'project_id' | 'site_name'> & { title_en: string };
  questions: { question: string; question_en: string }[];
}

/**
 * The project and site address are left out, because they are chosen when the file is added. Answers, signatures
 * and load tests are also left out, because they must be checked and recorded again.
 */
export function toSoilFile(doc: SoilDoc, titleEn: string, questions: Question[]): SoilFile {
  const { project_id: _, site_name: __, ...report } = doc;
  return {
    format: FORMAT, version: 1, report: { ...report, title_en: titleEn },
    questions: questions.map((q) => ({ question: q.question, question_en: q.question_en })),
  };
}

/** Checks that this is a soil report file. The database checks every value when it is saved. */
export function readSoilFile(text: string): SoilFile {
  let file: SoilFile;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BackendError('soil_file_wrong');
  }
  if (file?.format !== FORMAT || file.version !== 1 || typeof file.report?.title !== 'string'
    || !Array.isArray(file.report.boreholes) || !Array.isArray(file.report.conclusions) || !Array.isArray(file.questions)) {
    throw new BackendError('soil_file_wrong');
  }
  return file;
}
