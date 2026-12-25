import { useEffect, useState } from 'react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { formatDateTime } from '../../../shared/utils/formatters';
import { Button } from '../../../shared/components/common/Button';
import { Card } from '../../../shared/components/common/Card';
import { fetchRecruitmentContacts } from '../services/recruitmentContactService';

export function RecruiterContactInbox({ userId }) {
  const { t, locale } = useLanguage();
  const [rows,setRows]=useState([]);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [loading,setLoading]=useState(true);
  const [refresh,setRefresh]=useState(0);
  const [page,setPage]=useState(1);
  useEffect(()=>{
    let active=true;setLoading(true);setError('');setRows([]);
    fetchRecruitmentContacts(userId,page).then(items=>{if(active)setRows(items);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[userId,refresh,page]);
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(t('contactAgent.copiedNotice', 'Transcript copied. Share only with authorized recipients.'));
    } catch {
      setNotice(t('contactAgent.clipboardUnavailable', 'Clipboard unavailable. Select and copy the transcript manually.'));
    }
  }
  return <Card padding="md" className="space-y-3">
    <div className="flex justify-between items-center gap-2">
      <h2 className="font-semibold">{t('contactAgent.inboxTitle', 'Recruitment Contact Inbox')}</h2>
      <Button size="sm" variant="outline" onClick={()=>{setPage(1);setRefresh(v=>v+1);}}>
        {t('buttons.refresh', 'Refresh')}
      </Button>
    </div>
    <p className="text-xs text-[var(--ws-text-muted)]">
      {t(
        'contactAgent.inboxDesc',
        'Consented text conversations from seekers on your own jobs. Browse 50 conversations per page, newest first. You can copy a transcript into your chosen private communication channel; no automatic external forwarding.'
      )}
    </p>
    {loading && <p role="status">{t('contactAgent.loadingContacts', 'Loading contacts…')}</p>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {!loading&&!error&&!rows.length && (
      <p className="text-sm">{t('contactAgent.noContacts', 'No contact requests yet.')}</p>
    )}
    {rows.map(row=><details key={row.id} className="border rounded-lg p-3">
      <summary className="cursor-pointer font-medium">
        {row.jobs?.title || t('contactAgent.defaultRequestTitle', 'Job contact request')} ·{' '}
        {formatDateTime(row.created_at, locale)}
      </summary>
      <pre className="whitespace-pre-wrap max-h-60 overflow-auto text-sm mt-3">{row.transcript}</pre>
      <div className="flex flex-wrap gap-2 mt-2">
        <Button size="sm" variant="outline" onClick={()=>copy(row.transcript)}>
          {t('contactAgent.copyTranscript', 'Copy transcript')}
        </Button>
        <a href="https://web.whatsapp.com/" target="_blank" rel="noopener noreferrer" className="text-sm underline self-center">
          {t('contactAgent.openWhatsapp', 'Open WhatsApp Web')}
        </a>
      </div>
    </details>)}
    <div className="flex items-center justify-between gap-2">
      <Button size="sm" variant="outline" disabled={loading||page===1} onClick={()=>setPage(p=>p-1)}>
        {t('common.previous', 'Previous')}
      </Button>
      <span className="text-xs">{t('common.pageNumber', 'Page {page}', { page })}</span>
      <Button size="sm" variant="outline" disabled={loading||rows.length<50} onClick={()=>setPage(p=>p+1)}>
        {t('common.next', 'Next')}
      </Button>
    </div>
    {notice && <p role="status" className="text-xs">{notice}</p>}
  </Card>;
}
