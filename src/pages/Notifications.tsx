import { Link } from 'react-router-dom';
import { useApp, useData } from '../context/App';
import type { Note } from '../lib/models';
import { formatDateTime } from '../lib/format';
import { ActionButton, Badge, Card, Empty, PageHeader, Ready } from '../components/ui';

export default function Notifications() {
  const { backend, run, tr, lang } = useApp();
  const result = useData('notifications', (b) => b.select<Note>('notifications', { order: 'created_at', desc: true, limit: 100 }));
  return (
    <div>
      <PageHeader title={tr('নোটিফিকেশন', 'Notifications')}>
        <ActionButton disabled={!result.data?.some((n) => !n.read_at)} onClick={() => run(() => backend.rpc('mark_notifications_read'))}>
          {tr('সব পড়া হয়েছে', 'Mark all as read')}
        </ActionButton>
      </PageHeader>
      <Card>
        <Ready result={result}>
          {(rows) => (rows.length === 0 ? <Empty>{tr('কোনো নোটিফিকেশন নেই।', 'There are no notifications.')}</Empty> : (
            <ul className="divide-y divide-line text-sm">
              {rows.map((n) => (
                <li key={n.id}>
                  <Link to={n.link || '/'} className="flex items-center justify-between gap-3 rounded-lg px-1 py-2.5 hover:bg-sunken">
                    <span className={n.read_at ? '' : 'font-semibold'}>
                      {lang === 'bn' ? n.title_bn : n.title_en}
                      <span className="block text-xs font-normal text-muted">{formatDateTime(n.created_at)}</span>
                    </span>
                    {!n.read_at && <Badge tone="accent">{tr('নতুন', 'New')}</Badge>}
                  </Link>
                </li>
              ))}
            </ul>
          ))}
        </Ready>
      </Card>
    </div>
  );
}
