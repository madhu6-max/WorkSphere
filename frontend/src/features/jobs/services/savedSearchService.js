import { isPrototypeId } from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';

const INTERNAL_PREF_SEARCH_NAME = 'Onboarding Category Preferences';

/**
 * Fetches user-created saved searches from public.saved_searches.
 */
export async function fetchSavedSearches(userId) {
  if (!userId || isPrototypeId(userId)) return [];

  const { data, error } = await supabase
    .from('saved_searches')
    .select('id, user_id, search_name, query_filters, alert_enabled, created_at, updated_at')
    .eq('user_id', userId)
    .neq('search_name', INTERNAL_PREF_SEARCH_NAME)
    .order('updated_at', { ascending: false });

  if (error) throw error;
  return data ?? [];
}

/**
 * Saves a search filter preset to public.saved_searches.
 */
export async function createSavedSearch({ searchName, queryFilters }) {
  const trimmed = (searchName || '').trim();
  if (!trimmed) {
    throw new Error('Please enter a name for this saved search.');
  }
  if (trimmed === INTERNAL_PREF_SEARCH_NAME) {
    throw new Error('Please choose a different name.');
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const { data, error } = await supabase
    .from('saved_searches')
    .insert({
      user_id: user.id,
      search_name: trimmed,
      query_filters: queryFilters || {},
      alert_enabled: false,
    })
    .select('id, user_id, search_name, query_filters, alert_enabled, created_at, updated_at')
    .single();

  if (error) throw error;
  return data;
}

/**
 * Renames an existing saved search owned by the authenticated user.
 */
export async function renameSavedSearch(searchId, nextName) {
  if (!searchId || isPrototypeId(searchId)) {
    throw new Error('Invalid saved search identifier.');
  }
  const trimmed = (nextName || '').trim();
  if (!trimmed) {
    throw new Error('Search name cannot be empty.');
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const { data, error } = await supabase
    .from('saved_searches')
    .update({
      search_name: trimmed,
      updated_at: new Date().toISOString(),
    })
    .eq('id', searchId)
    .eq('user_id', user.id)
    .select('id, user_id, search_name, query_filters, alert_enabled, created_at, updated_at')
    .single();

  if (error) throw error;
  return data;
}

/**
 * Deletes a saved search owned by the authenticated user.
 */
export async function deleteSavedSearch(searchId) {
  if (!searchId || isPrototypeId(searchId)) {
    throw new Error('Invalid saved search identifier.');
  }
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const { error } = await supabase
    .from('saved_searches')
    .delete()
    .eq('id', searchId)
    .eq('user_id', user.id);

  if (error) throw error;
}
