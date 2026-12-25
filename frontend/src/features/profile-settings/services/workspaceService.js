import { supabase } from '../../../config/supabase';
import { isPrototypeId, enablePrototypeRole } from './prototypeStore';

const WORKSPACE_ROLES = ['JOB_SEEKER', 'RECRUITER'];
const PREFERENCE_ROLES = [...WORKSPACE_ROLES, 'ADMIN'];

export function readWorkspacePreference(userId) {
  if (!userId) return null;
  try {
    const value = localStorage.getItem('worksphere.workspace.' + userId);
    return PREFERENCE_ROLES.includes(value) ? value : null;
  } catch { return null; }
}

export function writeWorkspacePreference(userId, role) {
  if (!userId || !PREFERENCE_ROLES.includes(role)) return;
  try { localStorage.setItem('worksphere.workspace.' + userId, role); } catch { /* optional preference */ }
}

/** A workspace preference is not authorization. Only the database can grant a live role. */
export async function enableWorkspaceRole(userId, role) {
  if (!userId || !WORKSPACE_ROLES.includes(role)) throw new Error('Invalid workspace role.');
  if (isPrototypeId(userId)) {
    enablePrototypeRole(userId, role);
    return;
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || user?.id !== userId) throw new Error('Authentication required.');
  const { error } = await supabase.rpc('activate_my_workspace', { p_role: role });
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    throw new Error('The workspace database upgrade is required. Please contact support.');
  }
  if (error) throw error;
}
