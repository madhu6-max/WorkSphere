import { supabase } from '../../../config/supabase';

export const NEARBY_RADIUS_OPTIONS = [5, 10, 25, 50, 100, 150, 200, 300, 400, 500];
export const DEFAULT_NEARBY_RADIUS_KM = 100;
export const MAX_NEARBY_RADIUS_KM = 500;

export async function findNearbyJobs({ latitude, longitude, radius = DEFAULT_NEARBY_RADIUS_KM, page = 1 }) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  const rad = Number(radius);
  const pg = Number(page);
  if (
    latitude === '' ||
    longitude === '' ||
    latitude == null ||
    longitude == null ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    !Number.isInteger(rad) ||
    rad < 1 ||
    rad > MAX_NEARBY_RADIUS_KM ||
    !Number.isInteger(pg) ||
    pg < 1
  ) {
    throw new Error(`Provide valid coordinates and a radius between 1 and ${MAX_NEARBY_RADIUS_KM} km.`);
  }
  const { data, error } = await supabase.rpc('find_nearby_jobs', {
    p_lat: lat,
    p_lng: lng,
    p_radius: rad,
    p_page: pg,
  });
  if (error) {
    if (rad > 100 && /Invalid coordinates, radius or page/i.test(error.message || '')) {
      throw new Error(
        'Your database still enforces a 100 km maximum radius. Apply migration 031_nearby_jobs_500km_map.sql to enable up to 500 km searches.'
      );
    }
    throw new Error(error.message || 'Nearby jobs could not be loaded.');
  }
  if (!data || !Array.isArray(data.jobs)) throw new Error('Unexpected nearby-job response.');
  return data;
}

export async function submitRecruitmentContact(jobId, transcript, consent) {
  if (consent !== true) throw new Error('Consent is required before sharing a conversation.');
  const { data, error } = await supabase.rpc('submit_recruitment_contact', {
    p_job_id: jobId, p_transcript: transcript, p_consent: consent,
  });
  if (error?.code === '23505') throw new Error('You already sent a contact request for this job.');
  if (error) throw new Error(error.message || 'Contact request could not be sent.');
  if (!data) throw new Error('The database did not confirm delivery.');
  return data;
}

export async function fetchRecruitmentContacts(userId, page = 1) {
  const offset = (Math.max(1, Number(page) || 1) - 1) * 50;
  const { data, error } = await supabase.from('recruitment_contact_requests')
    .select('id,job_id,seeker_id,transcript,created_at,jobs(title)')
    .eq('recruiter_id', userId).order('created_at', { ascending: false }).order('id', {ascending:false}).range(offset, offset+49);
  if (error) throw new Error(error.message || 'Unable to load contact requests.');
  return data || [];
}
