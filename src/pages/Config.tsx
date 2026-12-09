/**
 * The config editor. Admins work only with names, switches and lists here.
 * Internal codes are created automatically and never shown.
 */
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../context/App';
import { SETTINGS_GROUPS } from '../lib/settingsMenu';
import { PageHeader } from '../components/ui';
import { SiteContent, SiteImages } from './SiteEditor';
import { EstimateDefaults } from './config/EstimateDefaults';
import { Company, GeneralSettings } from './config/General';
import { LandFees, LegalTexts } from './config/Legal';
import { SimpleList } from './config/Lists';
import { Workflow } from './config/Workflow';

const GROUPS = SETTINGS_GROUPS;

const PAGES = GROUPS.flatMap((g) => g.pages);

export default function Config() {
  const { tr, pair } = useApp();
  const [params, setParams] = useSearchParams();
  const page = PAGES.find((p) => p.id === params.get('page')) ?? PAGES[0];
  const open = (id: string) => setParams({ page: id }, { replace: true });
  return (
    <div>
      <PageHeader title={tr('সেটিংস', 'Settings')} subtitle={tr('প্রতিটি পরিবর্তন অডিট লগে থাকে', 'Every change is saved in the audit log')} />
      <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <select className="input lg:hidden" value={page.id} aria-label={tr('কী বদলাবেন, বেছে নিন', 'Choose what to change')} onChange={(e) => open(e.target.value)}>
          {GROUPS.map((g) => (
            <optgroup key={g.name[1]} label={pair(g.name)}>
              {g.pages.map((p) => <option key={p.id} value={p.id}>{pair(p.name)}</option>)}
            </optgroup>
          ))}
        </select>
        {/* The list of settings stays in place while a long page is scrolled. */}
        <nav className="card hidden p-3! lg:sticky lg:top-20 lg:block lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto" aria-label={tr('সেটিংসের মেনু', 'Settings menu')}>
          {GROUPS.map((g) => (
            <div key={g.name[1]} className="not-first:mt-3">
              <p className="px-2 pb-1 text-xs font-semibold text-muted">{pair(g.name)}</p>
              {g.pages.map((p) => (
                <button
                  key={p.id} type="button" onClick={() => open(p.id)} aria-current={p.id === page.id ? 'page' : undefined}
                  className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 text-start text-sm ${
                    p.id === page.id ? 'bg-accent-soft font-semibold text-accent-strong' : 'hover:bg-sunken'}`}
                >
                  <p.icon size={17} className="shrink-0" aria-hidden />{pair(p.name)}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">{pair(page.name)}</h2>
            <p className="text-sm text-muted">{pair(page.about)}</p>
          </div>
          {page.id === 'workflow' && <Workflow />}
          {page.id === 'company_profile' && <Company />}
          {page.id === 'site_content' && <SiteContent />}
          {page.id === 'site_images' && <SiteImages />}
          {page.id === 'app_settings' && <GeneralSettings />}
          {page.id === 'estimator_inputs' && <EstimateDefaults />}
          {page.id === 'legal_documents' && <LegalTexts />}
          {page.id === 'payment_items' && <LandFees />}
          {['form_fields', 'document_types', 'checklist_items', 'payment_items', 'rates', 'crew_templates', 'build_items'].includes(page.id)
            && <SimpleList key={page.id} table={page.id} />}
        </div>
      </div>
    </div>
  );
}

/* Stages and rules ------------------------------------------------------------------ */
