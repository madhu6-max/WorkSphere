import { useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import {
  INTERVIEW_MODES,
  scheduleInterview,
  updateInterview,
} from '../../applications/services/applicationService';
import { formatDateTimeInZone, formatEnumLabel } from '../../../shared/utils/formatters';
import {
  getBrowserTimeZone,
  getSupportedTimeZones,
  isValidIanaTimeZone,
  localDateTimeInZoneToIso,
} from '../../../shared/utils/locationUtils';
import { Button } from '../../../shared/components/common/Button';
import { Input } from '../../../shared/components/common/Input';
import { Modal } from '../../../shared/components/common/Modal';
import { SearchableSelect } from '../../../shared/components/common/SearchableSelect';
import { Select } from '../../../shared/components/common/Select';
import { ContextualHelp } from '../../help-support/components/ContextualHelp';

function isoToZonedInputValue(isoValue, timeZone) {
  if (!isoValue) return '';
  try {
    const dt = new Date(isoValue);
    if (Number.isNaN(dt.getTime())) return '';
    const tz =
      timeZone && isValidIanaTimeZone(timeZone) ? timeZone : getBrowserTimeZone();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(dt);
    const map = {};
    for (const part of parts) {
      map[part.type] = part.value;
    }
    if (!map.year || !map.month || !map.day || !map.hour || !map.minute) {
      return '';
    }
    return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
  } catch {
    return '';
  }
}

/**
 * Modal for scheduling or rescheduling an interview row in public.interviews with
 * explicit IANA time zone selection and conversion (never silently assuming UTC).
 */
export function InterviewScheduleModal({
  isOpen,
  onClose,
  applicationId,
  jobTitle,
  existingInterview = null,
  onScheduled,
}) {
  const { t, language } = useLanguage();
  const isEditing = Boolean(existingInterview?.id);
  const defaultTz = useMemo(() => getBrowserTimeZone(), []);
  const initialTz =
    existingInterview?.time_zone && isValidIanaTimeZone(existingInterview.time_zone)
      ? existingInterview.time_zone
      : defaultTz;
  const timeZoneOptions = useMemo(
    () =>
      getSupportedTimeZones().map((tz) => ({
        value: tz,
        label: tz.replace(/_/g, ' '),
        keywords: tz,
      })),
    []
  );

  const [scheduledAt, setScheduledAt] = useState(() =>
    existingInterview?.scheduled_at
      ? isoToZonedInputValue(existingInterview.scheduled_at, initialTz)
      : ''
  );
  const [timeZone, setTimeZone] = useState(initialTz);
  const [interviewMode, setInterviewMode] = useState(
    existingInterview?.interview_mode || 'ONLINE'
  );
  const [meetingLink, setMeetingLink] = useState(
    existingInterview?.meeting_link || ''
  );
  const [location, setLocation] = useState(existingInterview?.location || '');
  const [notes, setNotes] = useState(existingInterview?.notes || '');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const previewIso =
    scheduledAt && isValidIanaTimeZone(timeZone)
      ? localDateTimeInZoneToIso(scheduledAt, timeZone)
      : '';

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (!scheduledAt) {
      setError(t('location.interviewDateRequired', 'Please select the interview date and time.'));
      return;
    }
    if (!timeZone || !isValidIanaTimeZone(timeZone)) {
      setError(
        t(
          'location.invalidTimezoneError',
          'Select a valid IANA time zone identifier (e.g. Asia/Kolkata, America/New_York).'
        )
      );
      return;
    }
    if (interviewMode === 'ONLINE' && meetingLink.trim() && !/^https?:\/\//i.test(meetingLink.trim())) {
      setError(t('location.meetingLinkHttpError', 'Meeting link must start with http:// or https://.'));
      return;
    }
    if (interviewMode === 'IN_PERSON' && !location.trim()) {
      setError(t('location.inPersonLocationRequired', 'Please provide the interview location for an in-person interview.'));
      return;
    }

    setIsSubmitting(true);
    try {
      const saved = isEditing
        ? await updateInterview({
            interviewId: existingInterview.id,
            scheduledAt,
            timeZone,
            interviewMode,
            meetingLink,
            location,
            notes,
            status: 'RESCHEDULED',
          })
        : await scheduleInterview({
            applicationId,
            scheduledAt,
            timeZone,
            interviewMode,
            meetingLink,
            location,
            notes,
          });
      if (!isEditing) {
        setScheduledAt('');
        setMeetingLink('');
        setLocation('');
        setNotes('');
      }
      onScheduled?.(saved);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Unable to save interview.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isSubmitting) onClose?.();
      }}
      title={
        isEditing
          ? t('applications.rescheduleInterviewTitle', 'Reschedule Interview')
          : t('location.scheduleInterviewTitle', 'Schedule Interview')
      }
      description={jobTitle ? `${t('location.forJobPrefix', 'For')} ${jobTitle}` : undefined}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <p>{error}</p>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            name="scheduledAt"
            type="datetime-local"
            label={t('location.dateTimeLabel', 'Date & time (in selected zone)')}
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            required
          />

          <Select
            name="interviewMode"
            label={t('location.interviewModeLabel', 'Interview mode')}
            value={interviewMode}
            options={INTERVIEW_MODES.map((m) => ({
              value: m,
              label: formatEnumLabel(m, t),
            }))}
            onChange={(e) => setInterviewMode(e.target.value)}
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-700">
              {t('contextual.interviewTzHeading', 'Time zone accuracy')}
            </span>
            <ContextualHelp
              title={t('contextual.interviewTzTitle', 'How interview time zones work')}
              summary={t(
                'contextual.interviewTzSummary',
                'Select the IANA time zone for the interview clock time you entered so both recruiter and applicant see the exact converted local time.'
              )}
              helpCategory="location-technical"
              label={t('contextual.timeZoneHelpLabel', 'Time zone guide')}
            />
          </div>
          <SearchableSelect
            name="timeZone"
            label={t('location.ianaTimeZoneLabel', 'IANA Time Zone')}
            value={timeZone}
            options={timeZoneOptions}
            allowClear={false}
            searchPlaceholder={t('location.searchTimeZonePlaceholder', 'Search IANA zone (e.g. Asia/Kolkata, Europe/London)...')}
            helperText={
              previewIso
                ? `${t('location.zonedPreviewLabel', 'Scheduled moment')}: ${formatDateTimeInZone(previewIso, language, timeZone)}`
                : t('location.zonedInputHelper', 'Selected date and time will be interpreted in this time zone and stored as UTC.')
            }
            onChange={(e) => setTimeZone(e.target.value)}
            required
          />
        </div>

        {interviewMode === 'ONLINE' ? (
          <Input
            name="meetingLink"
            type="url"
            label={t('location.meetingLinkLabel', 'Meeting link')}
            placeholder="https://meet.example.com/..."
            value={meetingLink}
            onChange={(e) => setMeetingLink(e.target.value)}
          />
        ) : null}

        {interviewMode === 'IN_PERSON' ? (
          <Input
            name="location"
            label={t('location.interviewLocationLabel', 'Interview location')}
            placeholder={t('location.interviewLocationPlaceholder', 'Office address or landmark')}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            required
          />
        ) : null}

        <div>
          <label htmlFor="interview-notes" className="block text-sm font-medium text-slate-700">
            {t('location.notesOptionalLabel', 'Notes (optional)')}
          </label>
          <textarea
            id="interview-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t(
              'location.interviewNotesPlaceholder',
              'Instructions, documents to bring, or contact details.'
            )}
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A66C2] focus:outline-none focus:ring-2 focus:ring-[#0A66C2]/20"
          />
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isSubmitting}>
            {t('buttons.cancel', 'Cancel')}
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={isSubmitting}>
            {isSubmitting
              ? t('buttons.saving', 'Scheduling...')
              : isEditing
                ? t('applications.saveInterviewBtn', 'Save Changes')
                : t('location.scheduleInterviewBtn', 'Schedule Interview')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
