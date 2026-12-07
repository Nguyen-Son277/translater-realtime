import { useMemo } from 'react';
import { roomReduce } from '../web-core.js';
import { renderTree } from '../render-tree.jsx';
import { Sparkles } from 'lucide-react';
import { CommunityLayout } from '../components/Community';
import { useI18n } from '../i18n';
import { currentVersion, releases } from '../releases';

export function UpdatesPage() {
  const { t, locale, formatLocale } = useI18n();
  const timeline = useMemo(() => renderTree(roomReduce('updates', {
    releases, locale,
    dates: Object.fromEntries(releases.filter(r => r.date).map(r => [r.date, new Date(r.date + 'T12:00:00').toLocaleDateString(formatLocale)])),
    labels: Object.fromEntries(['features', 'improvements', 'fixes'].map(key => [key, t('community.' + key)])),
  })), [locale, formatLocale, t]);
  return <CommunityLayout title={t('community.updates')} intro={t('community.updatesIntro')}>
    <div className="release-current"><Sparkles size={22} aria-hidden="true" /><span>{t('community.current')} <strong>v{currentVersion}</strong></span></div>
    {timeline}
  </CommunityLayout>;
}
