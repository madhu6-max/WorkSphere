import { useContext } from 'react';
import { AuthContext } from '../context/authContextInstance';

/**
 * Accesses the current Supabase Auth state, loaded user profile, roles, and auth actions.
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
