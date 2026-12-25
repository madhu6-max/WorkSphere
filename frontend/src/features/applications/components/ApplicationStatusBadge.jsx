import { Badge } from '../../../shared/components/common/Badge';
import { useLanguage } from '../../../shared/hooks/useLanguage';
import { formatEnumLabel } from '../../../shared/utils/formatters';

const APPLICATION_VARIANT = {
  APPLIED: 'primary',
  SHORTLISTED: 'navy',
  INTERVIEW: 'warning',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  WITHDRAWN: 'neutral',
  JOINED: 'success',
  COMPLETED: 'success',
};

const EMPLOYMENT_VARIANT = {
  OFFERED: 'warning',
  CONFIRMED: 'primary',
  JOINED: 'success',
  COMPLETED: 'success',
  CANCELLED: 'danger',
};

export function ApplicationStatusBadge({ status }) {
  const { t } = useLanguage();
  return (
    <Badge variant={APPLICATION_VARIANT[status] || 'neutral'}>
      {formatEnumLabel(status, t)}
    </Badge>
  );
}

export function EmploymentStatusBadge({ status }) {
  const { t } = useLanguage();
  return (
    <Badge variant={EMPLOYMENT_VARIANT[status] || 'neutral'}>
      {formatEnumLabel(status, t)}
    </Badge>
  );
}
