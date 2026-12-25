import { supabase } from '../../../config/supabase';

export async function findNearbyJobs({ latitude, longitude, radius = 100, page = 1 }) {
  if (latitude === '' || longitude === '' || latitude == null || longitude == null ||
      !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude)) ||
      Math.abs(Number(latitude)) > 90 || Math.abs(Number(longitude)) > 180 ||
      !Number.isInteger(Number(radius)) || Number(radius) < 1 || Number(radius) > 100) {
    throw new Error('Provide valid coordinates and a radius between 1 and 100 km.');
  }
  const { data, error } = await supabase.rpc('find_nearby_jobs', {
    p_lat: Number(latitude), p_lng: Number(longitude), p_radius: Number(radius), p_page: page,
  });
  if (error) throw new Error(error.message || 'Nearby jobs could not be loaded.');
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
