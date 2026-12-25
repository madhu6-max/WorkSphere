import { BrowserRouter } from 'react-router-dom';
import { AiAgentProvider } from '../features/ai-agent/context/AiAgentContext';
import { FloatingAiAgent } from '../features/ai-agent/components/FloatingAiAgent';
import { ErrorBoundary } from '../shared/components/common/ErrorBoundary';
import { AccessibilityProvider } from '../shared/context/AccessibilityContext';
import { AuthProvider } from '../features/auth/context/AuthContext';
import { LanguageProvider } from '../shared/context/LanguageContext';
import { RoleProvider } from '../shared/context/RoleContext';
import { ThemeProvider } from '../shared/context/ThemeContext';
import { AppRoutes } from '../routes/AppRoutes';

function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <AccessibilityProvider>
            <ThemeProvider>
              <LanguageProvider>
                <RoleProvider>
                  <AiAgentProvider>
                    <AppRoutes />
                    <FloatingAiAgent />
                  </AiAgentProvider>
                </RoleProvider>
              </LanguageProvider>
            </ThemeProvider>
          </AccessibilityProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
