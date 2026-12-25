import { ArrowLeft, Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../shared/components/common/Button';
import { EmptyState } from '../shared/components/common/EmptyState';
import { useLanguage } from '../shared/hooks/useLanguage';

/**
 * Fallback 404 route page.
 */
export function NotFoundPage() {
  const { t } = useLanguage();

  return (
    <div className="mx-auto max-w-xl py-12">
      <EmptyState
        icon={Compass}
        title={t('common.pageNotFoundTitle', 'Page not found')}
        description={t(
          'common.pageNotFoundDesc',
          'The page you requested does not exist or has moved.'
        )}
        action={
          <>
            <Link to="/">
              <Button variant="primary" size="sm" leftIcon={ArrowLeft}>
                {t('buttons.backHome', 'Back to Home')}
              </Button>
            </Link>
            <Link to="/dashboard">
              <Button variant="outline" size="sm">
                {t('common.openDashboard', 'Open Dashboard')}
              </Button>
            </Link>
          </>
        }
      />
    </div>
  );
}
