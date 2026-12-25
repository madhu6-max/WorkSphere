import { Component } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './Button';
import { LanguageContext } from '../../context/languageContextInstance';
import { translate } from '../../../i18n/localeLoader';

/**
 * Top-level and route-level React Error Boundary.
 */
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <LanguageContext.Consumer>
          {(langCtx) => {
            const lang = langCtx?.language || 'en';
            const tr = langCtx?.t || ((key, fallback) => translate(lang, key) || fallback || key);
            return (
              <div className="flex min-h-[320px] items-center justify-center p-6">
                <div className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-xs">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600">
                    <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h2 className="mt-4 text-base font-semibold text-slate-900">
                    {tr('common.somethingWrong', 'Something went wrong')}
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600">
                    {this.state.errorMessage || tr('common.unexpectedError', 'An unexpected rendering error occurred.')}
                  </p>
                  <div className="mt-5 flex justify-center gap-2.5">
                    <Button variant="primary" size="sm" leftIcon={RotateCcw} onClick={this.handleReset}>
                      {tr('buttons.tryAgain', 'Try Again')}
                    </Button>
                  </div>
                </div>
              </div>
            );
          }}
        </LanguageContext.Consumer>
      );
    }

    return this.props.children;
  }
}
