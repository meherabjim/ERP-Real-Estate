import { Link } from 'react-router-dom';
import { ArrowRight, Calculator, Eye, HardHat, Wallet } from 'lucide-react';
import { useApp, useData } from '../context/App';
import type { Application, CashRow, DocumentType, FileRow, Member, Offer, Project, Stage } from '../lib/models';
import { QUEUES } from '../lib/models';
import { formatDate, formatMoney, today } from '../lib/format';
import { AGREEMENT_KINDS, type Agreement, type Unit } from '../lib/property';
import { latestFiles, StageBadge } from '../components/land';
import { Badge, Card, Empty, Notice, Ready } from '../components/ui';
// Photo of Mirpur DOHS, Dhaka, by Kawshar Ahmed, CC0 (wordpress.org/photos/photo/14762a1b9f). See the README.
import lake from '../assets/dhaka-lake.webp';
import ClaimLogin from '../components/ClaimLogin';
import { OfferCard } from '../components/market';
import { useMadeUp } from '../components/shell';
import { useSiteImage } from '../lib/site';
import AdminHome from './AdminHome';
import { USER_DASHBOARD } from './UserDashboards';
import CustomerHome from './CustomerHome';

export default function Dashboard() {
  const { me } = useApp();
  const user = me!;
  if (user.role === 'super_admin') return <AdminDashboard />;
  if (user.role === 'staff') return <CustomerHome work={<StaffHome />} buying={false} />;
  return (
    <CustomerHome
      work={(
        <>
          <MyProperty />
          {user.modules.includes('land') && <OwnerApplications />}
          {user.modules.includes('construction') && <MyEstimates />}
          <MemberHome />
        </>
      )}
    />
  );
}

function AdminDashboard() {
  const { me, backend, tr, typed } = useApp();
  const photo = useSiteImage('office_photo', lake);
  const real = useMadeUp() === false; // only the real site asks for real details
  return (
    <div className="space-y-5">
      <section className="on-night relative isolate flex flex-wrap items-center justify-between gap-x-6 gap-y-4 overflow-hidden rounded-2xl bg-night px-5 py-5 text-white sm:px-7">
        {photo.src && <img src={photo.src} alt="" className="absolute inset-0 -z-20 size-full object-cover object-[center_45%]" />}
        <div className="absolute inset-0 -z-10 bg-linear-to-r from-night via-night/90 to-night/60" />
        <div className="min-w-0">
          <p className="text-sm text-white/90">{tr('স্বাগতম', 'Welcome')} · {formatDate(today())}</p>
          <h1 className="text-2xl font-bold">{typed(me!.full_name) || tr('ড্যাশবোর্ড', 'Dashboard')}</h1>
        </div>
        {/* Only the most common work. The menu has everything else. */}
        <div className="flex flex-wrap gap-2.5">
          <Link to="/estimates/new" className="btn btn-gold min-h-11!"><Calculator size={18} aria-hidden />{tr('ভবনের এস্টিমেট', 'Building estimate')}</Link>
          <Link to="/construction" className="btn min-h-11!"><HardHat size={18} aria-hidden />{tr('নির্মাণ', 'Construction')}</Link>
          <Link to="/payments?tab=work" className="btn min-h-11!"><Wallet size={18} aria-hidden />{tr('পেমেন্ট', 'Payments')}</Link>
          {backend.viewAs && <a href={USER_DASHBOARD} target="_blank" rel="noopener" className="btn min-h-11!"><Eye size={18} aria-hidden />{tr('ইউজার ড্যাশবোর্ড', 'User dashboard')}</a>}
        </div>
      </section>
      {real && <AdminLogin />}
      <AdminHome showSteps={real} />
      <NewOffers />
    </div>
  );
}

/** Shown until the person behind the admin button sets a password. */
function AdminLogin() {
  const status = useData('setup-status', async (b) => b.setup?.status() ?? null);
  return status.data?.mine ? <ClaimLogin status={status.data} /> : null;
}

/** Shown only to people with a flat, shop or rent agreement. */
function MyProperty() {
  const { tr, lang, pair } = useApp();
  const result = useData('my-property', async (b) => {
    const [agreements, units] = await Promise.all([b.select<Agreement>('property_agreements', { eq: { status: 'active' } }), b.select<Unit>('property_units')]);
    return agreements.map((a) => ({ ...a, unit: units.find((u) => u.id === a.unit_id) }));
  });
  if (!result.data?.length) return null;
  return (
    <Card title={tr('আমার ফ্ল্যাট ও ভাড়া', 'My flat and rent')} action={<Link to="/property" className="btn btn-primary">{tr('হিসাব দেখুন', 'See details')}</Link>}>
      <ul className="divide-y divide-line text-sm">
        {result.data.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <b className="font-medium">{a.unit ? (lang === 'bn' ? a.unit.name_bn : a.unit.name_en) : a.ref_no}</b>
            <span className="text-muted">{pair(AGREEMENT_KINDS[a.kind])} · {formatMoney(a.amount)}{a.kind === 'rent' && tr(' প্রতি মাসে', ' a month')}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function MyEstimates() {
  const { tr } = useApp();
  const result = useData('my-estimates', (b) => b.select<{ id: string; name: string; updated_at: string }>('estimates', { order: 'updated_at', desc: true, limit: 4 }));
  return (
    <Card title={tr('আমার এস্টিমেট', 'My estimates')} action={<Link to="/estimates/new" className="btn btn-primary">{tr('নতুন এস্টিমেট', 'New estimate')}</Link>}>
      <Ready result={result}>
        {(rows) => (rows.length === 0 ? <Empty>{tr('এখনো কোনো এস্টিমেট নেই।', 'You have no estimates yet.')}</Empty> : (
          <ul className="divide-y divide-line text-sm">
            {rows.map((e) => (
              <li key={e.id}>
                <Link to={`/estimates/${e.id}`} className="flex min-h-11 items-center justify-between gap-3 hover:text-accent">
                  <span className="min-w-0 truncate font-medium">{e.name}</span><span className="text-muted">{formatDate(e.updated_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ))}
      </Ready>
    </Card>
  );
}

/** A count that links to the work behind it. */
function QueueTile({ name, count, to }: { name: string; count: number; to: string }) {
  return (
    <Link to={to} className="card flex items-center justify-between gap-3 p-4! hover:bg-sunken">
      <span className="text-sm">{name}</span>
      <Badge tone={count > 0 ? 'warn' : 'neutral'}>{count}</Badge>
    </Link>
  );
}

/** The newest land and shares, with their locations. */
function NewOffers() {
  const { tr } = useApp();
  const result = useData('new-offers', async (b) => (await b.rpc<Offer[]>('list_offers')).filter((o) => ['open', 'upcoming'].includes(o.status)).slice(0, 3));
  return (
    <section aria-labelledby="new-offers">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="new-offers" className="text-lg font-semibold">{tr('নতুন জমি ও শেয়ার', 'New land and shares')}</h2>
          <p className="text-sm text-muted">{tr('এখন কী বিক্রি হচ্ছে, সামনে কী আসছে, আর কোথায়', 'What is for sale, what is coming and where')}</p>
        </div>
        <Link to="/market" className="btn">{tr('সব দেখুন', 'View all')}<ArrowRight size={16} aria-hidden /></Link>
      </div>
      <Ready result={result}>
        {(offers) => (offers.length
          ? <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{offers.map((o) => <li key={o.id}><OfferCard offer={o} /></li>)}</ul>
          : <Empty>{tr('এখন কোনো জমি বা শেয়ার বিক্রির জন্য নেই।', 'There is no land or shares for sale right now.')}</Empty>)}
      </Ready>
    </section>
  );
}

function StaffHome() {
  const { me, tr, pair } = useApp();
  const user = me!;
  const result = useData('staff-home', async (b) => {
    const [apps, stages, cash] = await Promise.all([
      b.select<Application>('land_applications'), b.select<Stage>('workflow_stages'), b.rpc<CashRow[]>('cash_queue'),
    ]);
    return { apps, stages, cash };
  });
  return (
    <Ready result={result}>
      {({ apps, stages, cash }) => {
        const inQueue = (queue: string) => apps.filter((a) => stages.find((s) => s.code === a.stage)?.queue === queue && a.created_by !== user.id).length;
        const mine = apps.filter((a) => a.assigned_to === user.id);
        return (
          <>
            {user.queues.length === 0 && <Notice>{tr('আপনাকে এখনো কোনো কাজের তালিকা দেওয়া হয়নি। অ্যাডমিনকে জানান।', 'You have no work queues yet. Ask the admin.')}</Notice>}
            <h2 className="text-xl font-bold">{tr('আমার কাজ', 'My work')}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {user.queues.map((q) => (q === 'payment_verification'
                ? (user.can_verify_cash && <QueueTile key={q} name={pair(QUEUES[q])} count={cash.length} to="/payments?tab=work" />)
                : <QueueTile key={q} name={pair(QUEUES[q])} count={inQueue(q)} to={`/applications?show=${q}`} />))}
            </div>
            <Card title={tr('আমার নেওয়া কাজ', 'Assigned to me')}>
              {mine.length === 0 ? <Empty>{tr('আপনার কাছে এখন কোনো কাজ নেই।', 'Nothing is assigned to you.')}</Empty> : (
                <ul className="divide-y divide-line">
                  {mine.map((a) => (
                    <li key={a.id}>
                      <Link to={`/applications/${a.id}`} className="flex min-h-11 items-center justify-between gap-3 text-sm hover:text-accent">
                        <span>{a.ref_no} · {String(a.form_data.area_name ?? '')}</span>
                        <StageBadge stage={stages.find((s) => s.code === a.stage)} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        );
      }}
    </Ready>
  );
}

function OwnerApplications() {
  const { tr, label } = useApp();
  const result = useData('owner-home', async (b) => {
    const [apps, stages, docs, files] = await Promise.all([
      b.select<Application>('land_applications', { order: 'created_at', desc: true }),
      b.select<Stage>('workflow_stages', { order: 'sort' }),
      b.select<DocumentType>('document_types', { order: 'sort' }),
      b.select<FileRow>('files', { eq: { kind: 'application_doc' } }),
    ]);
    return { apps, stages, docs, files };
  });
  // Every application is already listed above, so this shows only the ones waiting for the owner.
  const todo = result.data?.apps.filter((x) => result.data!.stages.find((y) => y.code === x.stage)?.owner_can_edit) ?? [];
  if (result.data && !todo.length) return null;
  return (
    <Card
      title={tr('জমির যে আবেদনে আপনার কাজ বাকি', 'Land applications that need you')}
      action={<Link to="/applications" className="btn btn-primary">{tr('সব আবেদন ও নতুন আবেদন', 'All and new applications')}</Link>}
    >
      <Ready result={result}>
        {({ stages, docs, files }) => (
          <>
            <ul className="space-y-3">
              {todo.map((a) => {
                const stage = stages.find((s) => s.code === a.stage);
                const latest = latestFiles(files.filter((f) => f.ref_id === a.id));
                const missing = stage?.owner_can_edit
                  ? docs.filter((d) => (d.active && d.required && !latest[d.key]) || latest[d.key]?.review_status === 'problem') : [];
                const path = stages.filter((s) => s.active && !['returned', 'rejected'].includes(s.kind));
                const index = path.findIndex((s) => s.code === a.stage);
                return (
                  <li key={a.id} className="rounded-lg border border-line p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{a.ref_no} · {String(a.form_data.area_name ?? '')}</span>
                      <StageBadge stage={stage} />
                    </div>
                    {index >= 0 && (
                      <ol className="mt-3 flex gap-1" aria-label={tr('অগ্রগতি', 'Progress')}>
                        {path.map((s, i) => (
                          <li key={s.code} className="min-w-0 flex-1" title={label(s)} aria-current={i === index ? 'step' : undefined}>
                            <span className={`block h-1.5 rounded-full ${i <= index ? 'bg-accent' : 'bg-sunken'}`} />
                            <span className="sr-only">{label(s)}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                    {a.status_reason && <Notice tone={stage?.kind === 'rejected' ? 'bad' : 'warn'} className="mt-3">{a.status_reason}</Notice>}
                    {missing.length > 0 && <p className="mt-2 text-warn">{tr('যে কাগজ লাগবে', 'Documents needed')}: {missing.map(label).join(', ')}</p>}
                    <Link to={`/applications/${a.id}`} className={`btn mt-3 ${stage?.kind === 'returned' ? 'btn-primary' : ''}`}>
                      {stage?.kind === 'returned' ? tr('ঠিক করে আবার জমা দিন', 'Fix and re-submit') : tr('বিস্তারিত দেখুন', 'View details')}
                      <ArrowRight size={16} aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Ready>
    </Card>
  );
}

function MemberHome() {
  const { tr, lang, typed } = useApp();
  const result = useData('member-home', async (b) => {
    const [members, projects] = await Promise.all([b.select<Member>('project_members'), b.select<Project>('projects')]);
    return members.map((m) => ({ ...m, project: projects.find((p) => p.id === m.project_id) }));
  });
  return (
    <>
      <Notice>{tr('আইনজীবীর যাচাইয়ের পরেই বিক্রি শুরু হয়। অনুমোদিত বুকিং ছাড়া জমি বা শেয়ারের জন্য কাউকে টাকা দেবেন না।', 'Sales start only after a lawyer’s review. Do not pay anyone for land or shares without an approved booking.')}</Notice>
      {result.data !== undefined && result.data.length > 0 && <Card title={tr('আমার প্রকল্প', 'My projects')}>
        <Ready result={result}>
          {(rows) => (
            <ul className="space-y-3">
              {rows.map((m) => (
                <li key={m.id} className="rounded-lg border border-line p-4 text-sm">
                  <p className="font-semibold">{typed(m.project?.name) || '—'}</p>
                  <p className="text-muted">{lang === 'en' ? m.project?.location_en || m.project?.location : m.project?.location}</p>
                  <p className="mt-2">{lang === 'bn' ? m.note_bn : m.note_en}</p>
                </li>
              ))}
            </ul>
          )}
        </Ready>
      </Card>}
    </>
  );
}
