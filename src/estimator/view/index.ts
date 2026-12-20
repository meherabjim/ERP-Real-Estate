/**
 * The building view (design round, 2026-12-20): every drawing of the estimate from one call, for the panel, the PDF
 * and the DXF: the plot, the plan options (with the parking floor), the section, and the summary line.
 */
import type { Inputs, Result } from '../calc';
import type { BuildingModel } from '../buildingModel';
import { planOptions, type PlanOption } from './plan';
import { sectionView } from './section';
import { siteView, type Site } from './site';
import { DEFAULT_RULES, type DesignRules } from './rules';
import { num, type Lang, type View } from './scene';

export interface BuildingViews {
  site: Site;
  options: PlanOption[];
  section: View;
  summary: string;
}

export interface ViewSources {
  inputs: Inputs;
  result: Result;
  model: BuildingModel;
  rules?: DesignRules;
  lang: Lang;
  /** The shallowest water table among the soil report's boreholes, in metres, or null. */
  waterTableM?: number | null;
}

export function buildingViews(s: ViewSources): BuildingViews {
  const rules = s.rules ?? DEFAULT_RULES;
  const site = siteView(s.inputs, s.model, rules, s.lang);
  const options = planOptions({ i: s.inputs, r: s.result, rules, lang: s.lang });
  const section = sectionView(s.inputs, s.lang, s.waterTableM ?? null);
  return { site, options, section, summary: summaryLine(s.inputs, site, s.model, s.lang) };
}

/** e.g. "১০ কাঠা জমি, ৯০ × ৮০ ফুট, ২,৪০০ বর্গফুট ভবন (৩৩%), ২০ তলা, ৯৮টি পাইল". */
export function summaryLine(i: Inputs, site: Site, model: BuildingModel, lang: Lang): string {
  const bn = lang === 'bn';
  const parts: string[] = [];
  const drawn = site.drawnKatha !== null ? (bn ? ` (নকশায় ${num(lang, site.drawnKatha, 1)})` : ` (${num(lang, site.drawnKatha, 1)} in the sketch)`) : '';
  if (site.katha !== null) parts.push(bn ? `${num(lang, site.katha, 1)} কাঠা জমি${drawn}` : `${num(lang, site.katha, 1)} katha plot${drawn}`);
  if (site.sidesFt) {
    const [w, l] = site.sidesFt;
    parts.push(`${num(lang, w)} × ${num(lang, l)} ${bn ? 'ফুট' : 'ft'}${site.shape === 'assumedRectangle' ? (bn ? ' (ধরে নেওয়া)' : ' (assumed)') : ''}`);
  }
  const cov = site.coveragePct !== null ? ` (${num(lang, site.coveragePct)}%)` : '';
  parts.push(bn ? `${num(lang, site.floorSqft)} বর্গফুট ভবন${cov}` : `${num(lang, site.floorSqft)} sq ft building${cov}`);
  const floors = model.floors.value;
  parts.push(bn ? `${num(lang, floors)} তলা` : `${floors} ${floors === 1 ? 'floor' : 'floors'}`);
  const piles = Math.round(Number(i.pileCount) || 0);
  if (piles > 0) parts.push(bn ? `${num(lang, piles)}টি পাইল` : `${piles} ${piles === 1 ? 'pile' : 'piles'}`);
  return parts.join(', ');
}

export { type PlanOption } from './plan';
export { type View } from './scene';
