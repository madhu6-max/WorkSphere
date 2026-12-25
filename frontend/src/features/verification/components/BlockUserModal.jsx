import { useState } from 'react';
import { AlertCircle, Ban, Info } from 'lucide-react';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { blockUser } from '../services/trustSafetyService';
import { Button } from '../../../shared/components/common/Button';
import { Input } from '../../../shared/components/common/Input';
import { Modal } from '../../../shared/components/common/Modal';

/**
 * Confirmation modal for blocking a user in public.user_blocks.
 */
export function BlockUserModal({
  isOpen,
  onClose,
  targetUserId,
  targetLabel = '',
  onBlocked,
}) {
  const { t } = useLanguage();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleConfirm = async (event) => {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const record = await blockUser({ targetUserId, reason });
      setReason('');
      await onBlocked?.(record);
      onClose?.();
    } catch (err) {
      setError(
        err?.message || t('trust.blockUserError', 'Unable to block user.')
      );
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
      title={`${t('trust.blockModalPrefix', 'Block')} ${
        targetLabel || t('trust.thisAccountLabel', 'this account')
      }?`}
      description={t(
        'trust.blockModalDescription',
        'Blocking restricts new conversations and messaging between your accounts while preserving existing message and employment history.'
      )}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleConfirm} className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
              aria-hidden="true"
            />
            <p>{error}</p>
          </div>
        ) : null}

        <Input
          name="blockReason"
          label={t('trust.blockReasonLabel', 'Reason (optional)')}
          placeholder={t(
            'trust.blockReasonPlaceholder',
            'e.g. Spam, unprofessional conduct'
          )}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />

        <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
          <p>
            {t(
              'trust.blockPreservesHistoryNote',
              'You can view and unblock blocked users anytime in Settings or Trust & Safety. Existing conversation history remains intact.'
            )}
          </p>
        </div>

        <div className="flex justify-end gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
          >
            {t('buttons.cancel', 'Cancel')}
          </Button>
          <Button
            type="submit"
            variant="danger"
            size="sm"
            leftIcon={Ban}
            disabled={isSubmitting}
          >
            {isSubmitting
              ? t('trust.blockingBtn', 'Blocking...')
              : t('trust.confirmBlockBtn', 'Confirm Block')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
