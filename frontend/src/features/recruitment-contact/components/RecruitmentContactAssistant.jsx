import { useEffect, useMemo, useState } from 'react';
import { Mic, Volume2 } from 'lucide-react';
import { Modal } from '../../../shared/components/common/Modal';
import { Button } from '../../../shared/components/common/Button';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { useSpeechRecognition } from '../../../shared/hooks/useSpeechRecognition';
import { authenticatedApiFetch } from '../../../config/api';
import { playSixLanguageSpeech, stopActiveSpeech } from '../../../shared/utils/voiceSupport';
import { submitRecruitmentContact } from '../services/recruitmentContactService';

const QUESTION_KEYS = [
  {
    key: 'contactAgent.q1',
    fallback: 'What relevant experience or skills would you like the recruiter to know about?',
  },
  {
    key: 'contactAgent.q2',
    fallback: 'When are you available to start, and what work schedule suits you?',
  },
  {
    key: 'contactAgent.q3',
    fallback: 'What questions would you like to ask the recruiter about this job?',
  },
];

export function RecruitmentContactAssistant({ job, onClose }) {
  const { t, language } = useLanguage();
  const questions = useMemo(
    () => QUESTION_KEYS.map((item) => t(item.key, item.fallback)),
    [t]
  );
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState([]);
  const [answer, setAnswer] = useState('');
  const [consent, setConsent] = useState(false);
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [faq, setFaq] = useState('');
  const [faqTurns, setFaqTurns] = useState([]);
  const [aiConsent, setAiConsent] = useState(false);
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  const speech = useSpeechRecognition({ interimResults: false, onResult: text => setAnswer(old => (old + ' ' + text).trim().slice(0, 2000)) });
  const done = index === questions.length;
  const transcript = ['Job: ' + job.title, ...answers.map((entry, i) => 'Agent: ' + questions[i] + '\nSeeker: ' + entry), ...faqTurns.map(turn => 'Seeker: '+turn.question+'\n'+turn.source+': '+turn.answer)].join('\n\n');
  useEffect(() => () => stopActiveSpeech(), []);
  async function speak(text = questions[index]) {
    speech.stopListening();
    setError('');
    const result = await playSixLanguageSpeech({
      text,
      language,
      allowBackendFallback: Boolean(voiceConsent),
      apiFetch: authenticatedApiFetch,
    });
    if (!result.ok && result.reason !== 'ABORTED') {
      setError(
        result.message ||
          t(
            'contactAgent.ttsUnavailable',
            'Speech playback is not available in the selected language on this browser. You can continue reading the text.'
          )
      );
    }
  }
  async function ask() {
    if (!faq.trim() || asking || faqTurns.length>=3) return;
    setAsking(true); setError('');
    const question = faq.trim();
    // No generated answer without explicit provider consent. The recruiter can answer unanswered questions.
    let entry = {
      question,
      answer: t(
        'contactAgent.defaultUnanswered',
        'The recruiter can answer this question after reviewing your conversation.'
      ),
      source: t('contactAgent.title', 'Contact agent'),
    };
    try {
      if (aiConsent) {
        const result = await authenticatedApiFetch('/api/ai/contact-turn',{
          method:'POST',
          body:{jobId:job.id,question,consent:true,language},
        });
        if (result?.answer) entry = {question,answer:result.answer.slice(0,700),source:'AI agent (verify with recruiter)'};
      }
    } catch {
      setError(
        t(
          'contactAgent.aiUnavailable',
          'Live AI is unavailable. Your question will be included for the recruiter.'
        )
      );
    } finally { setFaqTurns(prev=>[...prev,entry]);setFaq('');setAsking(false);setConsent(false); }
  }
  function next() {
    if (!answer.trim()) {
      setError(t('contactAgent.enterAnswerError', 'Enter an answer or type “Skip”.'));
      return;
    }
    speech.stopListening(); stopActiveSpeech();
    setAnswers(prev => [...prev, answer.trim()]); setIndex(prev => prev+1); setAnswer(''); setError('');
  }
  async function submit() {
    if (!consent || busy || asking || transcript.length>10000) return;
    setBusy(true); setError('');
    try { await submitRecruitmentContact(job.id, transcript, consent); setSent(true); }
    catch (err) { setError(err.message || t('contactAgent.sendError', 'Unable to send.')); }
    finally { setBusy(false); }
  }
  function close() { if (busy || asking) return; speech.stopListening(); stopActiveSpeech(); onClose(); }
  return <Modal
    isOpen
    onClose={close}
    title={t('contactAgent.title', 'Recruiter Contact Agent')}
    description={t(
      'contactAgent.desc',
      'A guided automated conversation, not a real phone call. The recruiter receives the text you approve, not an audio recording.'
    )}
  >
    {sent ? <div className="space-y-3">
      <p role="status">
        {t(
          'contactAgent.sentMsg',
          "Your conversation was saved to the recruiter's contact inbox. Their notification preferences determine whether an alert appears."
        )}
      </p>
      <Button onClick={close}>{t('common.done', 'Done')}</Button>
    </div>
      : <div className="space-y-3">
        {!done ? <>
          <p className="text-sm font-medium">{questions[index]}</p>
          <label className="text-xs">
            {t('contactAgent.yourAnswer', 'Your answer')}
            <textarea rows={4} maxLength={2000} className="block w-full rounded border p-2 bg-[var(--ws-surface)]" value={answer} onChange={e=>setAnswer(e.target.value)} />
          </label>
          <label className="flex gap-2 text-xs">
            <input type="checkbox" checked={voiceConsent} onChange={e=>{setVoiceConsent(e.target.checked); if (!e.target.checked) { speech.stopListening(); stopActiveSpeech(); }}}/>{' '}
            {t(
              'contactAgent.voiceConsent',
              "Enable optional browser voice features. Speech recognition may send audio to your browser's speech provider. WORKSPHERE does not record the call."
            )}
          </label>
          {voiceConsent && <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" leftIcon={Volume2} onClick={()=>speak()}>
              {t('contactAgent.readQuestion', 'Read question aloud')}
            </Button>
            <Button size="sm" variant="outline" leftIcon={Mic} disabled={!speech.isSupported} onClick={()=>{stopActiveSpeech(); speech.toggleListening();}}>
              {speech.isListening
                ? t('contactAgent.stopMic', 'Stop microphone')
                : t('contactAgent.speakAnswer', 'Speak answer')}
            </Button>
            {!speech.isSupported && (
              <p className="text-xs">
                {t('contactAgent.voiceUnavailable', 'Voice input is unavailable. You can type instead.')}
              </p>
            )}
          </div>}
          {speech.errorMessage && <p className="text-xs text-red-600">{speech.errorMessage}</p>}
          {index===2 && <div className="space-y-2 rounded-lg border p-3">
            <p className="text-sm font-medium">
              {t('contactAgent.askTitle', 'Ask the contact agent about this job')}
            </p>
            <label className="flex gap-2 text-xs">
              <input type="checkbox" checked={aiConsent} disabled={asking} onChange={e=>setAiConsent(e.target.checked)}/>{' '}
              {t(
                'contactAgent.aiConsent',
                'Allow optional Gemini AI processing of my job question and published job details. Do not enter personal information.'
              )}
            </label>
            {faqTurns.map((turn,i)=><div key={i} className="text-xs space-y-1">
              <p><strong>{t('contactAgent.youLabel', 'You')}:</strong> {turn.question}</p>
              <p><strong>{turn.source}:</strong> {turn.answer}</p>
              {voiceConsent&&<Button size="sm" variant="outline" onClick={()=>speak(turn.answer)}>
                {t('contactAgent.readAnswer', 'Read answer aloud')}
              </Button>}
            </div>)}
            {faqTurns.length<3 && <>
              <label className="text-xs">
                {t('contactAgent.jobQuestion', 'Job question')}
                <input value={faq} maxLength={500} disabled={asking} onChange={e=>setFaq(e.target.value)} className="block w-full rounded border p-2 bg-[var(--ws-surface)]"/>
              </label>
              <Button size="sm" variant="outline" disabled={!faq.trim()||asking} onClick={ask}>
                {asking
                  ? t('contactAgent.asking', 'Asking…')
                  : aiConsent
                  ? t('contactAgent.askAiBtn', 'Ask AI')
                  : t('contactAgent.saveQuestionBtn', 'Save question for recruiter')}
              </Button>
            </>}
          </div>}
          <Button disabled={asking} onClick={next}>{t('common.next', 'Next')}</Button>
        </> : <>
          <h3 className="text-sm font-semibold">
            {t('contactAgent.reviewTitle', 'Review your conversation')}
          </h3>
          <pre className="whitespace-pre-wrap max-h-60 overflow-auto text-xs border rounded-lg p-3">{transcript}</pre>
          {transcript.length>10000 && (
            <p role="alert" className="text-xs text-red-600">
              {t('contactAgent.tooLong', 'Conversation exceeds 10,000 characters. Start over with shorter answers.')}
            </p>
          )}
          <p className="text-xs">
            {t(
              'contactAgent.privacyNote',
              'Do not include passwords, banking information, government ID or other sensitive information. The recruiter can read and copy this transcript. Nothing is shared with WhatsApp automatically.'
            )}
          </p>
          <label className="flex gap-2 text-sm">
            <input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} />{' '}
            {t(
              'contactAgent.sendConsent',
              'I agree to send this transcript to the recruiter for this job.'
            )}
          </label>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={()=>{setIndex(0);setAnswers([]);setFaqTurns([]);setFaq('');setConsent(false);setAnswer('');setError('');}}>
              {t('contactAgent.startOver', 'Start over')}
            </Button>
            <Button disabled={!consent||busy||transcript.length>10000} onClick={submit}>
              {busy
                ? t('contactAgent.sending', 'Sending…')
                : t('contactAgent.sendToRecruiter', 'Send to recruiter')}
            </Button>
          </div>
        </>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>}
  </Modal>;
}
