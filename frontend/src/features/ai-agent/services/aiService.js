import { translate } from '../../../i18n/translations';
import {
  formatDate,
  formatEnumLabel,
  formatJobLocation,
} from '../../../shared/utils/formatters';
import { computeJobMatch } from '../../jobs/utils/jobMatching';
import {
  localizeJobCategory,
  localizeSkill,
} from '../../../shared/utils/referenceLocalization';
import {
  API_BASE_URL,
  authenticatedApiFetch,
} from '../../../config/api';
import { isPrototypeId } from '../../profile-settings/services/prototypeStore';
import { supabase } from '../../../config/supabase';
import { searchPublishedJobs } from '../../jobs/services/jobService';
import { fetchRecruitmentContacts } from '../../recruitment-contact/services/recruitmentContactService';

export const AI_CONVERSATION_TYPES = [
  'GENERAL',
  'JOB_CREATION',
  'JOB_DISCOVERY',
  'CAREER_GUIDANCE',
  'APPLICATION_ASSIST',
];

/**
 * Explicit integration boundary for external generative AI providers (e.g., Gemini API).
 * No provider key is stored or requested in frontend code; a secure Express proxy
 * handles credentials and provider requests strictly on the server.
 */
export const AI_BACKEND_BOUNDARY = {
  connected: false,
  provider: null,
  statusEndpoint: '/api/ai/status',
  endpoints: {
    jobDraft: '/api/ai/job-draft',
    searchIntent: '/api/ai/search-intent',
    careerGuidance: '/api/ai/career-guidance',
    applicationGuidance: '/api/ai/application-guidance',
  },
  requiredBackendNote:
    'Configure GEMINI_API_KEY in backend/.env behind authenticated /api/ai/* routes to enable live generative AI responses.',
};

/**
 * Probes the authenticated Express backend `/api/ai/status` route to verify
 * whether a live AI provider is configured. Never fabricates a connected status.
 */
export async function checkAiBackendStatus(signal) {
  try {
    const payload = await authenticatedApiFetch(
      AI_BACKEND_BOUNDARY.statusEndpoint,
      { signal }
    );
    return {
      available: Boolean(payload?.available),
      provider: payload?.provider || null,
      model: payload?.model || null,
      message: payload?.message || 'AI provider status checked.',
    };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    return {
      available: false,
      provider: null,
      model: null,
      message:
        err?.message ||
        `No live AI provider is connected on ${API_BASE_URL}${AI_BACKEND_BOUNDARY.statusEndpoint}. Using transparent rule-based assistance only.`,
    };
  }
}

/**
 * Authenticated frontend service boundary for live generative AI backend calls.
 * Always throws explicitly if the backend AI route returns 401/403/429/503 or is offline.
 */
export async function requestBackendAi(endpoint, payload, signal) {
  return authenticatedApiFetch(endpoint, {
    method: 'POST',
    body: payload,
    signal,
  });
}

function cleanTextPunctuation(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function capitalizeFirst(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

const SKILL_KEYWORD_HINTS = [
  { regex: /\b(electrician|wiring|electrical)\b/i, match: 'Electrical Wiring & Repair' },
  { regex: /\b(plumber|plumbing|pipe)\b/i, match: 'Plumbing & Pipefitting' },
  { regex: /\b(carpenter|carpentry|woodwork)\b/i, match: 'Carpentry & Woodwork' },
  { regex: /\b(welder|welding|fabricat)/i, match: 'Welding & Metal Fabrication' },
  { regex: /\b(ac|hvac|air conditioning)\b/i, match: 'HVAC & Air Conditioning Repair' },
  { regex: /\b(clean(er|ing)?|maid|housekeep)/i, match: 'House Cleaning' },
  { regex: /\b(cook(ing)?|chef|kitchen)\b/i, match: 'Home Cooking' },
  { regex: /\b(babysit|nanny|childcare)\b/i, match: 'Childcare & Babysitting' },
  { regex: /\b(elderly|senior\s*care|companion)\b/i, match: 'Elderly Companion Care' },
  { regex: /\b(driver|chauffe?ur|car\s*driv)/i, match: 'Light Motor Vehicle Driving' },
  { regex: /\b(truck|lorry|heavy\s*vehicle)\b/i, match: 'Commercial Truck Driving' },
  { regex: /\b(delivery|courier|parcel|rider)\b/i, match: 'Last-Mile Parcel Delivery' },
  { regex: /\b(warehouse|packing|picker)\b/i, match: 'Warehouse Picking & Packing' },
  { regex: /\b(nurse|nursing|patient\s*care)\b/i, match: 'Nursing Assistance' },
  { regex: /\b(pharmacy|pharmacist)\b/i, match: 'Pharmacy Assistance' },
  { regex: /\b(react|frontend|web\s*dev|html|javascript)\b/i, match: 'Web Development' },
  { regex: /\b(software|backend|full[\s-]?stack|developer)\b/i, match: 'Software Development' },
  { regex: /\b(mobile\s*app|android|ios|flutter)\b/i, match: 'Mobile App Development' },
  { regex: /\b(data\s*entry|typing)\b/i, match: 'Data Entry & Typing' },
  { regex: /\b(accountant|bookkeep|tally|gst)\b/i, match: 'Bookkeeping & Accounting' },
  { regex: /\b(cashier|pos|billing)\b/i, match: 'Cashier & POS Operation' },
  { regex: /\b(security\s*guard|watchman|patrol)\b/i, match: 'Security Guarding & Patrolling' },
  { regex: /\b(tailor|stitching|garment)\b/i, match: 'Tailoring & Garment Stitching' },
  { regex: /\b(tractor|farm|crop|harvest|agri)/i, match: 'Crop Cultivation & Harvesting' },
];

/**
 * Deterministic, transparent recruiter job-structuring & clarity-review assistant.
 * Strictly organizes recruiter-provided information, matches existing catalogue
 * skills/categories, and flags incomplete, misleading, or exclusionary phrasing
 * without inventing salary, benefits, qualifications, or commitments.
 */
export function buildRuleBasedJobDraft({
  recruiterNotes = '',
  currentValues = {},
  skillsCatalogue = [],
  categoriesCatalogue = [],
  language = 'en',
}) {
  const combinedSource = [
    currentValues.title,
    currentValues.description,
    currentValues.requirements,
    recruiterNotes,
  ]
    .filter(Boolean)
    .join('\n')
    .trim();

  const lowerSource = combinedSource.toLowerCase();

  // Title suggestion: clean inclusive phrasing & casing
  const rawTitleSource =
    currentValues.title?.trim() ||
    cleanTextPunctuation(recruiterNotes).split('\n')[0]?.slice(0, 80) ||
    '';
  const improvedTitle = capitalizeFirst(
    rawTitleSource
      .replace(/\s+/g, ' ')
      .replace(/[.]+$/, '')
      .replace(/\b(boys?\s*only|girls?\s*only|males?\s*only|females?\s*only)\b/gi, '')
      .replace(/\b(delivery\s+boy)\b/gi, 'Delivery Associate')
      .replace(/\b(office\s+boy)\b/gi, 'Office Support Assistant')
      .replace(/\b(sales\s*girl|salesgirl)\b/gi, 'Sales Associate')
      .trim()
  );

  // Match skills directly OR via practical role-keyword aliases
  const matchedSkillIds = new Set();
  const matchedSkills = [];
  for (const skill of skillsCatalogue) {
    const dbName = (skill.name || '').toLowerCase();
    const locName = localizeSkill(skill, language).name.toLowerCase();
    const matchesDirect =
      (dbName.length >= 3 && lowerSource.includes(dbName)) ||
      (locName.length >= 2 && lowerSource.includes(locName));
    if (matchesDirect && !matchedSkillIds.has(skill.id)) {
      matchedSkillIds.add(skill.id);
      matchedSkills.push(skill);
    }
  }
  for (const hint of SKILL_KEYWORD_HINTS) {
    if (hint.regex.test(combinedSource)) {
      const target = skillsCatalogue.find((s) => s.name === hint.match);
      if (target && !matchedSkillIds.has(target.id)) {
        matchedSkillIds.add(target.id);
        matchedSkills.push(target);
      }
    }
  }

  // Match category suggestion (direct name, localized name, or keyword intent)
  const matchedCategory = !currentValues.category_id
    ? categoriesCatalogue.find((cat) => {
      const dbName = (cat.name || '').toLowerCase();
      const locName = localizeJobCategory(cat, language).name.toLowerCase();
      return (
        (dbName && lowerSource.includes(dbName)) ||
        (locName && lowerSource.includes(locName)) ||
        (dbName.includes('skilled trades') &&
          /\b(electrician|plumber|welder|ac|hvac|mechanic|solar)\b/i.test(lowerSource)) ||
        (dbName.includes('construction') &&
          /\b(mason|carpenter|painter|tile|scaffold|construction)\b/i.test(lowerSource)) ||
        (dbName.includes('driving') && /\b(driver|chauffeur|truck|bus)\b/i.test(lowerSource)) ||
        (dbName.includes('delivery') &&
          /\b(delivery|courier|warehouse|packing|dispatch)\b/i.test(lowerSource)) ||
        (dbName.includes('domestic') &&
          /\b(maid|house\s*clean|cook|babysit|nanny|elderly)\b/i.test(lowerSource)) ||
        (dbName.includes('hospitality') &&
          /\b(chef|cook|waiter|barista|hotel|catering)\b/i.test(lowerSource)) ||
        (dbName.includes('healthcare') &&
          /\b(nurse|caregiver|medical|pharmacy|patient)\b/i.test(lowerSource)) ||
        (dbName.includes('information technology') &&
          /\b(software|developer|react|web|mobile|it\s*support|data)\b/i.test(lowerSource)) ||
        (dbName.includes('agriculture') &&
          /\b(farm|crop|tractor|livestock|dairy|poultry|horticulture)\b/i.test(lowerSource)) ||
        (dbName.includes('retail') &&
          /\b(cashier|retail|store|sales|customer\s*support)\b/i.test(lowerSource)) ||
        (dbName.includes('security') &&
          /\b(security\s*guard|watchman|patrol|facility)\b/i.test(lowerSource)) ||
        (dbName.includes('administration') &&
          /\b(data\s*entry|reception|office\s*admin|clerical)\b/i.test(lowerSource))
      );
    }) || null
    : null;

  // Build structured, inclusive description strictly from recruiter-provided details
  const overviewLines = [];
  if (improvedTitle) {
    overviewLines.push(`Role Title: ${improvedTitle}`);
  }
  const bodyNotes = cleanTextPunctuation(recruiterNotes || currentValues.description || '');
  if (bodyNotes) {
    overviewLines.push('', 'Role Overview & Responsibilities:', bodyNotes);
  }

  const arrangementParts = [];
  if (currentValues.employment_type) {
    arrangementParts.push(
      `Employment Type: ${formatEnumLabel(currentValues.employment_type, language)}`
    );
  }
  if (currentValues.work_mode) {
    arrangementParts.push(`Work Mode: ${formatEnumLabel(currentValues.work_mode, language)}`);
  }
  const locationText = [
    currentValues.locality,
    currentValues.city,
    currentValues.state_region,
    currentValues.country_code,
  ]
    .filter((p) => typeof p === 'string' && p.trim())
    .join(', ');
  if (locationText) {
    arrangementParts.push(`Work Location: ${locationText}`);
  }
  if (currentValues.working_hours?.trim()) {
    arrangementParts.push(`Working Hours: ${currentValues.working_hours.trim()}`);
  }
  if (currentValues.holidays?.trim()) {
    arrangementParts.push(`Rest Days / Holidays: ${currentValues.holidays.trim()}`);
  }
  if (
    (currentValues.salary_min !== '' && currentValues.salary_min !== undefined) ||
    (currentValues.salary_max !== '' && currentValues.salary_max !== undefined)
  ) {
    const payRange = [currentValues.salary_min, currentValues.salary_max]
      .filter((v) => v !== '' && v !== null && v !== undefined)
      .join(' - ');
    if (payRange) {
      const unit = currentValues.payment_frequency
        ? ` / ${formatEnumLabel(currentValues.payment_frequency, language)}`
        : '';
      arrangementParts.push(
        `Stated Compensation: ${currentValues.currency_code || ''} ${payRange}${unit}`.trim()
      );
    }
  }
  if (currentValues.experience_required?.trim()) {
    arrangementParts.push(`Experience Needed: ${currentValues.experience_required.trim()}`);
  }

  if (arrangementParts.length > 0) {
    overviewLines.push(
      '',
      'Work Conditions & Clear Logistics:',
      ...arrangementParts.map((p) => `- ${p}`)
    );
  }

  const structuredDescription = overviewLines.join('\n').trim();

  // Identify missing critical fields
  const missingFields = [];
  if (!improvedTitle) missingFields.push('Clear, neutral job title');
  if (!bodyNotes || bodyNotes.length < 20) {
    missingFields.push('Detailed day-to-day duties (at least 20 characters)');
  }
  if (!currentValues.category_id && !matchedCategory && !currentValues.custom_category?.trim()) {
    missingFields.push('Job category');
  }
  const hasMinSal = currentValues.salary_min !== '' && currentValues.salary_min !== null && currentValues.salary_min !== undefined;
  const hasMaxSal = currentValues.salary_max !== '' && currentValues.salary_max !== null && currentValues.salary_max !== undefined;
  if (!hasMinSal && !hasMaxSal) {
    missingFields.push('Explicit salary range (min/max) & currency');
  }
  if (currentValues.work_mode !== 'REMOTE' && !locationText) {
    missingFields.push('Work country or city for on-site/hybrid role');
  }
  if (!currentValues.working_hours?.trim()) {
    missingFields.push('Daily working hours / shift schedule');
  }
  if (!currentValues.holidays?.trim()) {
    missingFields.push('Weekly rest days / holiday policy');
  }
  if (!currentValues.requirements?.trim()) {
    missingFields.push('Verified eligibility / license / tool requirements');
  }

  // Detect potentially misleading, incomplete, or discriminatory job content
  const warnings = [];
  if (hasMinSal && hasMaxSal && Number(currentValues.salary_min) > Number(currentValues.salary_max)) {
    warnings.push('Minimum salary is greater than maximum salary — fix before publishing.');
  }
  if ((hasMinSal || hasMaxSal) && !currentValues.currency_code) {
    warnings.push('Salary amount is entered without selecting a currency code.');
  }
  if ((hasMinSal || hasMaxSal) && !currentValues.payment_frequency) {
    warnings.push('Salary amount is entered without payment frequency (hourly/daily/monthly).');
  }
  if (/\b(unlimited\s+earn|earn\s+lakhs?|quick\s+money|guaranteed\s+income|registration\s+fee|security\s+deposit|pay\s+to\s+apply)\b/i.test(combinedSource)) {
    warnings.push('Potentially misleading pay or fee phrasing detected. State realistic fixed pay and never request upfront fees from applicants.');
  }
  if (/\b(males?\s+only|females?\s+only|boys?\s+only|girls?\s+only|unmarried|young\s+girls?|handsome|fair\s+skin|below\s+25|under\s+25)\b/i.test(combinedSource)) {
    warnings.push('Potentially exclusionary or discriminatory wording detected (gender, marital status, or age bias). Use neutral job-skill criteria instead.');
  }
  if (currentValues.urgent && !currentValues.start_date && !currentValues.expires_at) {
    warnings.push('Marked as Urgent Hiring, but neither a start date nor an application deadline is set.');
  }
  if (
    currentValues.employment_type === 'DAILY_WAGE' &&
    currentValues.resume_requirement === 'MANDATORY'
  ) {
    warnings.push('Daily-wage roles usually work best with Resume set to Not Required or Optional so skilled workers can apply directly.');
  }
  if (currentValues.working_hours && /\b(24\s*x\s*7|24\s*hours|no\s*off|no\s*holiday)\b/i.test(currentValues.working_hours)) {
    warnings.push('Stated working hours imply continuous shifts with no rest days. Specify exact shift duration and rest days.');
  }

  // Requirement guidance strictly from employer inputs
  const requirementTips = [];
  if (currentValues.requirements?.trim()) {
    requirementTips.push(cleanTextPunctuation(currentValues.requirements));
  } else {
    requirementTips.push(
      'State only essential job qualifications (e.g., valid driving license, trade certificate, required tools, or spoken languages). Use inclusive wording open to all qualified candidates.'
    );
  }

  return {
    sourceType: 'RULE_BASED_FALLBACK',
    improvedTitle,
    structuredDescription,
    suggestedRequirementsNote: requirementTips.join('\n'),
    matchedSkills: matchedSkills.slice(0, 8),
    matchedCategory,
    missingFields,
    warnings,
    hasEmployerInput: Boolean(combinedSource),
  };
}

/**
 * Parses compact numeric salary strings like "20000", "20k", "15,000".
 */
function parseNumericAmount(rawNum, kSuffix) {
  const num = Number(String(rawNum || '').replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  return kSuffix ? Math.round(num * 1000) : Math.round(num);
}

/**
 * Deterministic natural-language search filter parser for workers.
 * Converts natural-language intent (part-time, weekends, near me, salary ranges,
 * skills suitability, urgent jobs starting soon) into WORKSPHERE query parameters.
 */
export function parseNaturalLanguageJobQuery({
  promptText = '',
  categoriesCatalogue = [],
  workerContext = null,
  language = 'en',
}) {
  const raw = cleanTextPunctuation(promptText);
  const lower = raw.toLowerCase();

  const parsedFilters = {
    q: '',
    employmentType: '',
    workMode: '',
    city: '',
    categoryId: '',
    salaryMin: '',
    salaryMax: '',
    paymentFrequency: '',
    targetCurrency: '',
    urgentOnly: false,
    requireSkillsMatch: false,
    requireLocationCompat: false,
    requireAvailCompat: false,
    sortBy: 'best_match',
  };
  const explanations = [];

  if (!raw) {
    return {
      sourceType: 'RULE_BASED_FALLBACK',
      parsedFilters,
      explanations: ['Enter a short description of the job, salary, schedule, or skills you want.'],
      rawPrompt: raw,
    };
  }

  // 1. Employment type & weekend detection
  if (/\b(weekend|weekends|saturday|sunday)\b/.test(lower)) {
    parsedFilters.employmentType = 'PART_TIME';
    parsedFilters.requireAvailCompat = true;
    explanations.push('Detected weekend schedule preference -> Part-Time + Availability compatibility.');
  } else if (/\bpart[\s-]?time\b|\bevening\b|\bflexible\s+hours\b/.test(lower)) {
    parsedFilters.employmentType = 'PART_TIME';
    explanations.push('Detected Part-Time preference.');
  } else if (/\bfull[\s-]?time\b/.test(lower)) {
    parsedFilters.employmentType = 'FULL_TIME';
    explanations.push('Detected Full-Time preference.');
  } else if (/\bdaily\s*wage\b|\bday\s*labor\b|\bper\s*day\b/.test(lower)) {
    parsedFilters.employmentType = 'DAILY_WAGE';
    parsedFilters.paymentFrequency = 'DAILY';
    explanations.push('Detected Daily Wage preference.');
  } else if (/\bfreelance\b/.test(lower)) {
    parsedFilters.employmentType = 'FREELANCE';
    explanations.push('Detected Freelance preference.');
  } else if (/\bcontract\b/.test(lower)) {
    parsedFilters.employmentType = 'CONTRACT';
    explanations.push('Detected Contract preference.');
  } else if (/\bintern(ship)?\b/.test(lower)) {
    parsedFilters.employmentType = 'INTERNSHIP';
    explanations.push('Detected Internship preference.');
  } else if (/\btemporary\b|\bseasonal\b/.test(lower)) {
    parsedFilters.employmentType = lower.includes('seasonal') ? 'SEASONAL' : 'TEMPORARY';
    explanations.push(`Detected ${formatEnumLabel(parsedFilters.employmentType, language)} preference.`);
  }

  // 2. Work mode
  if (/\bremote\b|\bwork from home\b|\bwfh\b/.test(lower)) {
    parsedFilters.workMode = 'REMOTE';
    explanations.push('Detected Remote work mode.');
  } else if (/\bhybrid\b/.test(lower)) {
    parsedFilters.workMode = 'HYBRID';
    explanations.push('Detected Hybrid work mode.');
  } else if (/\bon[\s-]?site\b|\bin[\s-]?person\b|\blocal\b/.test(lower)) {
    parsedFilters.workMode = 'ONSITE';
    explanations.push('Detected On-site work mode.');
  }

  // 3. Skills suitability ("for my skills", "suitable for me", "matching my profile")
  if (/\b(my\s+skills?|suit(able|s)\s+(for|my)|match(ing)?\s+(my|profile)|what\s+i\s+know)\b/.test(lower)) {
    parsedFilters.requireSkillsMatch = true;
    parsedFilters.sortBy = 'best_match';
    const count = workerContext?.workerSkillIds?.size ?? 0;
    explanations.push(
      count > 0
        ? `Enabled Skills Compatibility filter using your ${count} saved profile skill(s).`
        : 'Enabled Skills Compatibility filter (add skills in Worker Profile to score matches).'
    );
  }

  // 4. Salary range & frequency parsing
  const betweenMatch = lower.match(
    /\bbetween\s+(\d[\d,]*(?:\.\d+)?)\s*(k)?\s+(?:and|to|-)\s+(\d[\d,]*(?:\.\d+)?)\s*(k)?\b/
  );
  const dashRangeMatch = lower.match(
    /\b(\d[\d,]{2,})\s*(k)?\s*[-–to]+\s*(\d[\d,]{2,})\s*(k)?\b/
  );
  const minMatch = lower.match(
    /\b(?:above|over|min(?:imum)?|at\s+least|more\s+than|>=?|starting)\s+(?:rs\.?|inr|usd|\$)?\s*(\d[\d,]*)\s*(k)?\b/
  );
  const maxMatch = lower.match(
    /\b(?:under|below|max(?:imum)?|up\s+to|less\s+than|<=?)\s+(?:rs\.?|inr|usd|\$)?\s*(\d[\d,]*)\s*(k)?\b/
  );
  const singleSalMatch = lower.match(
    /\b(?:salary|pay|paying|wage|earn)\s+(?:of|around|near)?\s*(?:rs\.?|inr|usd|\$)?\s*(\d[\d,]{2,})\s*(k)?\b/
  );

  if (betweenMatch || dashRangeMatch) {
    const m = betweenMatch || dashRangeMatch;
    const minVal = parseNumericAmount(m[1], m[2]);
    const maxVal = parseNumericAmount(m[3], m[4]);
    if (minVal && maxVal) {
      parsedFilters.salaryMin = String(Math.min(minVal, maxVal));
      parsedFilters.salaryMax = String(Math.max(minVal, maxVal));
      explanations.push(`Parsed salary range: ${parsedFilters.salaryMin} – ${parsedFilters.salaryMax}.`);
    }
  } else {
    if (minMatch) {
      const minVal = parseNumericAmount(minMatch[1], minMatch[2]);
      if (minVal) {
        parsedFilters.salaryMin = String(minVal);
        explanations.push(`Parsed minimum salary: ${minVal}.`);
      }
    }
    if (maxMatch) {
      const maxVal = parseNumericAmount(maxMatch[1], maxMatch[2]);
      if (maxVal) {
        parsedFilters.salaryMax = String(maxVal);
        explanations.push(`Parsed maximum salary: ${maxVal}.`);
      }
    }
    if (!minMatch && !maxMatch && singleSalMatch) {
      const val = parseNumericAmount(singleSalMatch[1], singleSalMatch[2]);
      if (val) {
        parsedFilters.salaryMin = String(val);
        explanations.push(`Parsed target minimum salary: ${val}.`);
      }
    }
  }

  if (parsedFilters.salaryMin || parsedFilters.salaryMax) {
    if (/\b(per\s+hour|hourly|\/hr)\b/.test(lower)) parsedFilters.paymentFrequency = 'HOURLY';
    else if (/\b(per\s+day|daily|\/day)\b/.test(lower)) parsedFilters.paymentFrequency = 'DAILY';
    else if (/\b(per\s+week|weekly|\/week)\b/.test(lower)) parsedFilters.paymentFrequency = 'WEEKLY';
    else if (/\b(per\s+month|monthly|\/month)\b/.test(lower)) parsedFilters.paymentFrequency = 'MONTHLY';

    if (/\b(usd|\$|dollars?)\b/.test(lower)) parsedFilters.targetCurrency = 'USD';
    else if (/\b(inr|rs\.?|rupees?|₹)\b/.test(lower)) parsedFilters.targetCurrency = 'INR';
    else if (workerContext?.workerCurrency) {
      parsedFilters.targetCurrency = workerContext.workerCurrency;
      explanations.push(
        `Applied your saved region currency (${workerContext.workerCurrency}) so raw amounts remain currency-safe.`
      );
    }
  }

  // 5. Location ("near me", "near my city", "near my location", or "in <city>")
  if (/\bnear\s+(me|my\s+city|my\s+location|home|here)\b|\bmy\s+(city|location|area)\b|\blocal\b/.test(lower)) {
    const savedCity = workerContext?.workerProfile?.preferred_city?.trim();
    if (savedCity) {
      parsedFilters.city = savedCity;
      parsedFilters.requireLocationCompat = true;
      explanations.push(`Matched "near my location" to your saved city (${savedCity}).`);
    } else {
      explanations.push(
        'Location preference noted, though no preferred city is saved in your Worker Profile yet.'
      );
    }
  }

  const inCityMatch = lower.match(/\bin\s+([a-z]{3,24})(?:\s|$)/);
  if (!parsedFilters.city && inCityMatch) {
    const candidate = inCityMatch[1];
    const stopWords = new Set([
      'work',
      'jobs',
      'tech',
      'care',
      'remote',
      'person',
      'weekend',
      'month',
      'india',
      'area',
      'range',
    ]);
    if (!stopWords.has(candidate)) {
      parsedFilters.city = capitalizeFirst(candidate);
      explanations.push(`Extracted city filter "${parsedFilters.city}".`);
    }
  }

  // 6. Urgent & starting soon
  if (/\b(urgent|urgently|immediate(ly)?|today|asap|starting\s+soon|right\s+away)\b/.test(lower)) {
    parsedFilters.urgentOnly = true;
    parsedFilters.sortBy = 'urgent_first';
    explanations.push('Enabled Urgent Hiring filter and urgent-first sorting.');
  }

  // 7. Category matching against real public.job_categories
  const matchedCat = categoriesCatalogue.find((cat) => {
    const catName = (cat.name || '').toLowerCase();
    const locName = localizeJobCategory(cat, language).name.toLowerCase();
    return (
      lower.includes(catName) ||
      (locName && lower.includes(locName)) ||
      (catName.includes('information technology') &&
        /\b(it|software|developer|coding|tech|web)\b/.test(lower)) ||
      (catName.includes('driving') && /\b(driver|driving|chauffeur|truck|bus)\b/.test(lower)) ||
      (catName.includes('delivery') && /\b(delivery|courier|parcel|logistics)\b/.test(lower)) ||
      (catName.includes('healthcare') && /\b(nurse|caregiver|medical|health|patient)\b/.test(lower)) ||
      (catName.includes('hospitality') && /\b(cook|chef|hotel|waiter|kitchen|barista)\b/.test(lower)) ||
      (catName.includes('skilled trades') &&
        /\b(plumber|electrician|welder|mechanic|hvac|ac)\b/.test(lower)) ||
      (catName.includes('construction') && /\b(carpenter|mason|painter|construction|tile)\b/.test(lower)) ||
      (catName.includes('domestic') && /\b(housekeeping|cleaning|maid|babysit|nanny)\b/.test(lower))
    );
  });
  if (matchedCat) {
    parsedFilters.categoryId = matchedCat.id;
    explanations.push(
      `Matched category "${localizeJobCategory(matchedCat, language).name}".`
    );
  }

  // 8. Remaining role keywords for text search `q`
  const fillerPattern =
    /\b(i|am|want|need|looking|for|find|show|me|can|work|as|a|an|the|job|jobs|near|my|city|location|area|in|with|good|particular|salary|range|above|below|under|over|min|minimum|max|maximum|at|least|between|and|to|per|month|day|week|hour|monthly|daily|hourly|weekly|part|time|full|remote|onsite|hybrid|weekend|weekends|urgent|urgently|immediately|starting|soon|today|asap|suitable|skills|profile|inr|rs|usd)\b/g;
  const remainingKeywords = lower
    .replace(/\b\d[\d,]*k?\b/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(fillerPattern, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (remainingKeywords) {
    parsedFilters.q = remainingKeywords;
    explanations.push(`Extracted role keywords: "${remainingKeywords}".`);
  }

  return {
    sourceType: 'RULE_BASED_FALLBACK',
    parsedFilters,
    explanations,
    rawPrompt: raw,
  };
}

/**
 * Generates deterministic, database-grounded application preparation & cover letter guidance
 * for a specific Supabase job and worker context. Never invents experience or submits forms.
 */
export function buildRuleBasedApplicationGuidance({
  job,
  workerContext = null,
  resumes = [],
  coverDraft = '',
  language = 'en',
}) {
  if (!job) return null;

  const match = workerContext ? computeJobMatch(job, workerContext) : null;
  const matchedSkills = match?.factors?.S?.matchedSkills || [];
  const missingSkills = match?.factors?.S?.missingSkills || [];

  const matchedNames = matchedSkills.map((s) => localizeSkill(s, language).name);
  const missingNames = missingSkills.map((s) => localizeSkill(s, language).name);

  // Requirements breakdown strictly from job fields
  const requirementsBreakdown = [];
  if (job.employment_type || job.work_mode) {
    requirementsBreakdown.push(
      `${formatEnumLabel(job.employment_type, language)} · ${formatEnumLabel(job.work_mode, language)}`
    );
  }
  const locText = formatJobLocation(
    {
      locality: job.locality,
      city: job.city,
      stateRegion: job.state_region,
      countryCode: job.country_code,
    },
    language
  );
  if (locText) {
    requirementsBreakdown.push(locText);
  }
  if (job.experience_required?.trim()) {
    requirementsBreakdown.push(`Experience: ${job.experience_required.trim()}`);
  }
  if (job.working_hours?.trim()) {
    requirementsBreakdown.push(`Schedule: ${job.working_hours.trim()}`);
  }
  if (job.requirements?.trim()) {
    const reqLines = job.requirements
      .split(/\n|[.;](?=\s)/)
      .map((l) => l.trim())
      .filter((l) => l.length > 3)
      .slice(0, 4);
    requirementsBreakdown.push(...reqLines);
  }

  // Resume guidance
  const reqType = job.resume_requirement || 'OPTIONAL';
  let resumeGuidance = '';
  if (reqType === 'MANDATORY') {
    resumeGuidance =
      resumes.length > 0
        ? `Resume is required for this job and you have ${resumes.length} private file(s) ready to select.`
        : 'Resume is MANDATORY for this job. Upload a PDF, DOC, or DOCX file (max 5 MB) before submitting.';
  } else if (reqType === 'NOT_REQUIRED') {
    resumeGuidance =
      'No resume is required for this role. Your verified WORKSPHERE profile skills and cover message will represent you.';
  } else {
    resumeGuidance =
      resumes.length > 0
        ? `Resume is optional. You may attach one of your ${resumes.length} private file(s) or apply with your skills and cover message.`
        : 'Resume is optional. You can apply cleanly right now without uploading a formal CV.';
  }

  // Missing application / readiness checks
  const missingApplicationInfo = [];
  if (reqType === 'MANDATORY' && resumes.length === 0) {
    missingApplicationInfo.push('Upload a PDF, DOC, or DOCX resume (required by this job).');
  }
  if (!workerContext?.profile?.phone) {
    missingApplicationInfo.push('Phone number is not saved in your Worker Profile.');
  }
  if (!workerContext?.workerProfile?.preferred_city && job.work_mode !== 'REMOTE') {
    missingApplicationInfo.push('Preferred city is not saved in your profile for location verification.');
  }
  if (!workerContext?.availability?.availability_status && !workerContext?.workerProfile?.availability_status) {
    missingApplicationInfo.push('Availability status is not confirmed — let the recruiter know when you can start in your cover message.');
  }
  if (missingNames.length > 0) {
    missingApplicationInfo.push(
      `Job lists skill(s) not on your profile: ${missingNames.join(', ')}. Address transferable hands-on experience honestly.`
    );
  }

  // Ethical editable cover message draft (strictly grounded in real facts)
  const workerCity = workerContext?.workerProfile?.preferred_city || '';
  const workerAvail =
    workerContext?.availability?.availability_status ||
    workerContext?.workerProfile?.availability_status ||
    '';
  const draftParagraphs = [
    `Hello, I am interested in the ${job.title} opening${job.city ? ` in ${job.city}` : ''}.`,
  ];
  if (matchedNames.length > 0) {
    draftParagraphs.push(
      `My profile includes verified experience in ${matchedNames.join(', ')}, which directly supports this role.`
    );
  } else if ((workerContext?.workerSkillList || []).length > 0) {
    const ownTop = workerContext.workerSkillList
      .slice(0, 3)
      .map((s) => localizeSkill(s, language).name);
    draftParagraphs.push(`My background includes practical skills in ${ownTop.join(', ')}.`);
  }
  const availDetails = [];
  if (workerAvail) {
    availDetails.push(`availability (${formatEnumLabel(workerAvail, language)})`);
  }
  if (workerCity) {
    availDetails.push(`location (${workerCity})`);
  }
  if (availDetails.length > 0) {
    draftParagraphs.push(
      `Regarding logistics, my ${availDetails.join(' and ')} fits your listed schedule.`
    );
  }
  if (coverDraft.trim()) {
    draftParagraphs.push(`Additional note: ${cleanTextPunctuation(coverDraft)}`);
  }
  draftParagraphs.push(
    'Please review my profile and let me know if we can discuss this opportunity in an interview.'
  );

  // Interview preparation tips grounded in job details
  const interviewPrepTips = [];
  if (job.work_mode === 'ONLINE') {
    interviewPrepTips.push(
      'Check your internet connection, microphone, and camera ahead of an online interview.'
    );
  } else if (job.work_mode === 'ONSITE' || job.work_mode === 'HYBRID') {
    interviewPrepTips.push(
      `Confirm travel time${job.city ? ` in ${job.city}` : ''} and ask clearly about shift timing, breaks, and safety tools.`
    );
  }
  if (matchedNames.length > 0) {
    interviewPrepTips.push(
      `Be ready to share specific examples of past tasks using ${matchedNames.slice(0, 3).join(', ')}.`
    );
  }
  if (job.requirements?.trim()) {
    interviewPrepTips.push(
      'Bring or prepare proof only for licenses, IDs, or equipment mentioned in the job requirements.'
    );
  }
  if (job.start_date) {
    interviewPrepTips.push(
      `Confirm whether you can join from the listed start date (${formatDate(job.start_date, language)}).`
    );
  }
  interviewPrepTips.push(
    'Verify compensation frequency, payment method, and written hiring offer details inside WORKSPHERE before starting work.'
  );

  return {
    sourceType: 'RULE_BASED_FALLBACK',
    requirementsBreakdown,
    relevantSkills: matchedNames,
    missingSkills: missingNames,
    missingApplicationInfo,
    resumeGuidance,
    coverLetterDraft: draftParagraphs.join('\n\n'),
    interviewPrepTips,
    matchScore: match?.totalScore ?? null,
    matchReasons: match?.reasons || [],
  };
}

/**
 * Generates deterministic, database-grounded career guidance from real matching context
 * and evaluated open jobs. Never invents user credentials, skills, or history.
 */
export function buildRuleBasedCareerGuidance({
  workerContext,
  recommendations = [],
  question = '',
  language = 'en',
}) {
  const skillGapCounts = new Map();
  const topMatchedExplanations = [];

  recommendations.forEach((rec) => {
    const missing = rec.match?.factors?.S?.missingSkills || [];
    missing.forEach((skill) => {
      const prev = skillGapCounts.get(skill.id) || {
        id: skill.id,
        name: localizeSkill(skill, language).name,
        originalName: skill.name,
        count: 0,
        requiredCount: 0,
      };
      prev.count += 1;
      if (skill.isRequired) prev.requiredCount += 1;
      skillGapCounts.set(skill.id, prev);
    });

    if (topMatchedExplanations.length < 3) {
      topMatchedExplanations.push({
        jobId: rec.job.id,
        jobTitle: rec.job.title,
        score: rec.match?.totalScore ?? 0,
        reasons: rec.match?.reasons || [],
        missingSkills: missing,
      });
    }
  });

  const missingSkillsToLearn = Array.from(skillGapCounts.values())
    .sort((a, b) => b.requiredCount - a.requiredCount || b.count - a.count)
    .slice(0, 6);

  const readinessChecklist = [];
  if (!workerContext?.workerSkillIds?.size) {
    readinessChecklist.push(
      translate(
        language,
        'aiFallback.checklistAddSkill',
        'Add at least 1 real skill you already possess in Worker Profile so matching can score opportunities.'
      )
    );
  }
  if (!workerContext?.workerInterests?.length) {
    readinessChecklist.push(
      translate(
        language,
        'aiFallback.checklistAddInterests',
        'Save work-style and sector interests in Onboarding or Worker Profile so recommendations align with your goals.'
      )
    );
  }
  if (!workerContext?.workerProfile?.preferred_city && !workerContext?.workerProfile?.preferred_country) {
    readinessChecklist.push(
      translate(
        language,
        'aiFallback.checklistSetCity',
        'Set your preferred work country or city so location compatibility matches local opportunities.'
      )
    );
  }
  if (!workerContext?.availability?.availability_status && !workerContext?.workerProfile?.availability_status) {
    readinessChecklist.push(
      translate(
        language,
        'aiFallback.checklistSetAvailability',
        'Confirm your current availability status (Immediate, Weekends, Part-Time) so recruiters know when you can start.'
      )
    );
  }
  if (missingSkillsToLearn.length > 0) {
    readinessChecklist.push(
      translate(
        language,
        'aiFallback.checklistHighDemand',
        'High-demand skills appearing across open listings: {skills}.',
        {
          skills: missingSkillsToLearn
            .slice(0, 3)
            .map((s) => s.name)
            .join(', '),
        }
      )
    );
  }
  readinessChecklist.push(
    translate(
      language,
      'aiFallback.checklistTailorCover',
      'When applying, tailor your cover message directly to the tools, schedule, and location listed on the job page.'
    )
  );

  let answerText = '';
  const qLower = (question || '').toLowerCase();
  if (question.trim()) {
    const lines = [
      translate(
        language,
        'aiFallback.careerHeader',
        'Rule-Based Career Analysis (grounded in your saved WORKSPHERE profile & live open jobs):'
      ),
    ];
    if (/skill|learn|missing|gap/.test(qLower)) {
      if (missingSkillsToLearn.length > 0) {
        lines.push(
          translate(
            language,
            'aiFallback.topMissingSkills',
            'Top requested skills not yet in your profile: {skills}.',
            { skills: missingSkillsToLearn.map((s) => `${s.name} (${s.count})`).join(', ') }
          )
        );
      } else {
        lines.push(
          translate(
            language,
            'aiFallback.noSkillGaps',
            'No skill gaps were detected across your top evaluated open jobs, or evaluated listings did not specify additional skills.'
          )
        );
      }
    } else if (/why|match|recommend/.test(qLower)) {
      if (topMatchedExplanations.length > 0) {
        topMatchedExplanations.forEach((item) => {
          lines.push(
            `- ${item.jobTitle} (${item.score}%): ${item.reasons.join(' ')}`
          );
        });
      } else {
        lines.push(
          translate(
            language,
            'aiFallback.noEligibleJobs',
            'No eligible published jobs are currently available to explain matches.'
          )
        );
      }
    } else {
      lines.push(...readinessChecklist.map((item) => `- ${item}`));
    }
    answerText = lines.join('\n');
  }

  return {
    sourceType: 'RULE_BASED_FALLBACK',
    missingSkillsToLearn,
    topMatchedExplanations,
    readinessChecklist,
    answerText,
  };
}

/**
 * Fetches all saved `public.ai_conversations` for the authenticated user.
 */
export async function fetchAiConversations(userId) {
  if (!userId || isPrototypeId(userId)) return [];

  const { data, error } = await supabase
    .from('ai_conversations')
    .select('id, user_id, conversation_type, messages, created_at, updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error) throw error;
  return (data ?? []).map((row) => ({
    ...row,
    messages: Array.isArray(row.messages) ? row.messages : [],
  }));
}

/**
 * Creates a new conversation in `public.ai_conversations` owned by the authenticated user.
 */
export async function createAiConversation({
  conversationType = 'GENERAL',
  messages = [],
}) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to save AI conversations.');
  }

  const normalizedType = AI_CONVERSATION_TYPES.includes(conversationType)
    ? conversationType
    : 'GENERAL';

  const { data, error } = await supabase
    .from('ai_conversations')
    .insert({
      user_id: user.id,
      conversation_type: normalizedType,
      messages: Array.isArray(messages) ? messages : [],
    })
    .select('id, user_id, conversation_type, messages, created_at, updated_at')
    .single();

  if (error) throw error;
  return data;
}

/**
 * Appends new messages to an existing owned `public.ai_conversations` record.
 */
export async function appendAiConversationMessages({
  conversationId,
  existingMessages = [],
  newMessages = [],
}) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required to update AI conversations.');
  }

  const nextMessages = [
    ...(Array.isArray(existingMessages) ? existingMessages : []),
    ...(Array.isArray(newMessages) ? newMessages : []),
  ];

  const { data, error } = await supabase
    .from('ai_conversations')
    .update({
      messages: nextMessages,
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversationId)
    .eq('user_id', user.id)
    .select('id, user_id, conversation_type, messages, created_at, updated_at')
    .single();

  if (error) throw error;
  return data;
}

/**
 * Deletes an owned conversation from `public.ai_conversations`.
 */
export async function deleteAiConversation(conversationId) {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const { error } = await supabase
    .from('ai_conversations')
    .delete()
    .eq('id', conversationId)
    .eq('user_id', user.id);

  if (error) throw error;
}

/**
 * Clears all owned conversations from `public.ai_conversations`.
 */
export async function clearAllAiConversations() {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Authentication required.');
  }

  const { error } = await supabase
    .from('ai_conversations')
    .delete()
    .eq('user_id', user.id);

  if (error) throw error;
}

/**
 * Converts parsed job search filters into a /jobs route URL query string.
 */
export function buildSearchUrlFromFilters(pf = {}) {
  const params = new URLSearchParams();
  if (pf.q) params.set('q', pf.q);
  if (pf.categoryId) params.set('categoryId', pf.categoryId);
  if (pf.employmentType) params.set('employmentType', pf.employmentType);
  if (pf.workMode) params.set('workMode', pf.workMode);
  if (pf.city) params.set('city', pf.city);
  if (pf.salaryMin) params.set('salaryMin', String(pf.salaryMin));
  if (pf.salaryMax) params.set('salaryMax', String(pf.salaryMax));
  if (pf.targetCurrency) params.set('targetCurrency', pf.targetCurrency);
  if (pf.paymentFrequency) params.set('paymentFrequency', pf.paymentFrequency);
  if (pf.urgentOnly) params.set('urgent', 'true');
  if (pf.requireSkillsMatch) params.set('skillsMatch', 'true');
  if (pf.requireLocationCompat) params.set('locationCompat', 'true');
  if (pf.requireAvailCompat) params.set('availCompat', 'true');
  if (pf.sortBy) params.set('sort', pf.sortBy);
  const qs = params.toString();
  return qs ? `/jobs?${qs}` : '/jobs';
}

function classifyAssistantIntent(text, activeRole, currentJob) {
  const lower = (text || '').toLowerCase();
  if (activeRole === 'RECRUITER') {
    if (/\b(draft|write|job\s*desc|post|title|salary|require|checklist|review|screen)\b/.test(lower)) {
      return 'JOB_CREATION';
    }
    return 'RECRUITER_GENERAL';
  }
  if (
    currentJob &&
    /\b(this\s+job|explain|requirement|cover\s*letter|apply|application|prepare|interview|resume)\b/.test(
      lower
    )
  ) {
    return 'APPLICATION_ASSIST';
  }
  if (/\b(find|search|near\s+me|near\s+my|part[\s-]?time|full[\s-]?time|remote|weekend|urgent|paying|salary|driver|developer|nurse|jobs?\s+for)\b/.test(lower)) {
    return 'JOB_DISCOVERY';
  }
  if (/\b(profile|bio|improve|complete|skill|gap|learn|career|missing|match|resume|interview|cover)\b/.test(lower)) {
    return 'CAREER_GUIDANCE';
  }
  return activeRole === 'RECRUITER' ? 'RECRUITER_GENERAL' : 'CAREER_GUIDANCE';
}

/**
 * Context-aware turn handler for the floating WORKSPHERE AI Agent.
 * Uses the authenticated Express /api/ai/* proxy when live provider is configured;
 * falls back honestly to local deterministic assistance when provider is unavailable.
 */
export async function runFloatingAssistantTurn({
  prompt,
  activeRole = 'JOB_SEEKER',
  userId = '',
  language = 'en',
  aiAvailable = false,
  workerContext = null,
  recommendations = [],
  currentJob = null,
  resumes = [],
  catalogues = { skills: [], categories: [] },
}) {
  const cleanPrompt = cleanTextPunctuation(prompt);
  if (!cleanPrompt) {
    return {
      text: translate(
        language,
        'aiFallback.emptyPrompt',
        'Enter a question about job discovery, skills, profile improvements, applications, or recruiter job drafting.'
      ),
      source: 'LOCAL_ASSISTANT',
      action: null,
    };
  }

  if (userId && !isPrototypeId(userId) && activeRole === 'RECRUITER' && /\b(contact|inbox|conversation)\b/i.test(cleanPrompt)) {
    const contacts = await fetchRecruitmentContacts(userId);
    const countLabel =
      contacts.length === 50
        ? translate(language, 'aiFallback.atLeast50', 'At least 50')
        : String(contacts.length);
    return {
      text: translate(
        language,
        'aiFallback.contactInboxChecked',
        'I checked your recruitment contact inbox. {count} recent requests are available. Open your inbox to review the consented conversations.',
        { count: countLabel }
      ),
      source: 'LIVE_AGENT_TOOL',
      action: { label: translate(language, 'contactAgent.inboxTitle', 'Open contact inbox'), to: '/recruiter/jobs' },
    };
  }
  if (userId && !isPrototypeId(userId) && activeRole === 'JOB_SEEKER' && /\b(nearby|near me|within [0-9]+ ?km)\b/i.test(cleanPrompt)) {
    return {
      text: translate(
        language,
        'aiFallback.nearbyGuide',
        'I can search real jobs within 100 km. Please choose a radius and explicitly provide your location on the nearby search panel. No location is requested automatically.'
      ),
      source: 'LIVE_AGENT_TOOL',
      action: { label: translate(language, 'nearby.findBtn', 'Find nearby jobs'), to: '/jobs?nearby=1' },
    };
  }
  const intent = classifyAssistantIntent(cleanPrompt, activeRole, currentJob);
  const canCallBackend = Boolean(aiAvailable && userId && !isPrototypeId(userId));

  if (intent === 'JOB_CREATION') {
    if (canCallBackend) {
      try {
        const res = await requestBackendAi(AI_BACKEND_BOUNDARY.endpoints.jobDraft, {
          notes: cleanPrompt,
          currentValues: {},
          language,
        });
        const draft = res?.draft;
        if (draft) {
          const lines = [
            draft.improvedTitle ? `Suggested Title: ${draft.improvedTitle}` : null,
            draft.structuredDescription || null,
            draft.missingFields?.length
              ? `Checklist before publishing: ${draft.missingFields.slice(0, 4).join('; ')}`
              : null,
            draft.warnings?.length ? `Clarity warnings: ${draft.warnings.join('; ')}` : null,
          ].filter(Boolean);
          return {
            text: lines.join('\n\n'),
            source: 'LIVE_AI',
            action: { label: translate(language, 'nav.postJob', 'Open Post a Job'), to: '/recruiter/jobs/create' },
          };
        }
      } catch {
        // Fall through cleanly to honest local rule-based fallback
      }
    }

    const fallback = buildRuleBasedJobDraft({
      recruiterNotes: cleanPrompt,
      skillsCatalogue: catalogues.skills || [],
      categoriesCatalogue: catalogues.categories || [],
      language,
    });
    const skillText = fallback.matchedSkills?.length
      ? translate(language, 'aiFallback.suggestedSkills', 'Suggested skills: {skills}', {
        skills: fallback.matchedSkills.map((s) => localizeSkill(s, language).name).join(', '),
      })
      : null;
    const warningText = fallback.warnings?.length
      ? translate(language, 'aiFallback.cautionsLabel', 'Cautions: {warnings}', {
        warnings: fallback.warnings.join(' '),
      })
      : null;
    const missingText = fallback.missingFields?.length
      ? translate(language, 'aiFallback.alsoConfirm', 'Also confirm: {items}.', {
        items: fallback.missingFields.slice(0, 4).join(', '),
      })
      : null;
    return {
      text: [
        fallback.structuredDescription ||
        translate(
          language,
          'aiFallback.draftPromptHint',
          'Provide role duties, location, pay, and shift hours to generate a structured draft.'
        ),
        skillText,
        warningText,
        missingText,
      ]
        .filter(Boolean)
        .join('\n\n'),
      source: 'LOCAL_ASSISTANT',
      providerUnavailableNote: !canCallBackend,
      action: { label: translate(language, 'nav.postJob', 'Open Post a Job'), to: '/recruiter/jobs/create' },
    };
  }

  if (intent === 'JOB_DISCOVERY') {
    // Plan using Gemini if configured; otherwise use the deterministic parser.
    // The authorized search tool always queries the database for real users.
    let planned = null;
    if (canCallBackend) {
      try {
        const res = await requestBackendAi(AI_BACKEND_BOUNDARY.endpoints.searchIntent, {
          prompt: cleanPrompt, preferredCity: workerContext?.workerProfile?.preferred_city || '',
          workerCurrency: workerContext?.workerCurrency || '', language,
        });
        if (res?.filters) planned = { filters: res.filters, explanations: res.explanations || [], source: 'GEMINI_PLAN' };
      } catch { /* deterministic planner, not a fabricated provider response */ }
    }
    if (!planned) {
      const parsed = parseNaturalLanguageJobQuery({ promptText: cleanPrompt, categoriesCatalogue: catalogues.categories || [], workerContext, language });
      planned = { filters: parsed.parsedFilters, explanations: parsed.explanations, source: 'LOCAL_PLAN' };
    }
    const url = buildSearchUrlFromFilters(planned.filters);
    if (!userId || isPrototypeId(userId)) return { text: planned.explanations.join('\n'), source: 'LOCAL_ASSISTANT', providerUnavailableNote: !canCallBackend, action: { label: translate(language, 'nav.findJobs', 'View Matching Jobs'), to: url } };
    // Explicit allowlist: a model cannot choose SQL, user ID, arbitrary routes or write actions.
    const p = planned.filters || {};
    const filters = {};
    for (const k of ['q', 'categoryId', 'employmentType', 'workMode', 'city', 'paymentFrequency', 'salaryMin', 'salaryMax']) {
      if (typeof p[k] === 'string' || typeof p[k] === 'number') filters[k] = String(p[k]).slice(0, 120);
    }
    filters.urgentOnly = p.urgentOnly === true;
    filters.excludeRecruiterId = userId; filters.pageSize = 10;
    const { jobs } = await searchPublishedJobs(filters);
    const ranked = workerContext && /my skills|matching|best match/i.test(cleanPrompt)
      ? [...jobs].sort((a, b) => computeJobMatch(b, workerContext).totalScore - computeJobMatch(a, workerContext).totalScore) : jobs;
    const rows = ranked.slice(0, 5);
    return {
      text: [
        planned.source === 'GEMINI_PLAN'
          ? translate(language, 'aiFallback.liveAiSearchIntro', 'AI planned the search and checked live listings.')
          : translate(language, 'aiFallback.localRuleSearchIntro', 'I interpreted your request and checked live listings (rule-based planning).'),
        rows.length
          ? translate(language, 'aiFallback.currentResults', 'Current results:')
          : translate(language, 'aiFallback.noOpenListings', 'No open listings matched this search. Adjust the filters or try a broader search.'),
        ...rows.map((j, i) => (i + 1) + '. ' + j.title + ' — ' + [j.city, j.country_code, j.employment_type ? formatEnumLabel(j.employment_type, language) : ''].filter(Boolean).join(' · ')),
        translate(language, 'aiFallback.noActionTaken', 'I have not applied, messaged, or published anything.'),
      ].join('\n'),
      source: 'LIVE_AGENT_TOOL', action: { label: translate(language, 'nav.findJobs', 'Open results'), to: url }, results: rows.map(j => ({ id: j.id, title: j.title }))
    };
  }

  if (intent === 'APPLICATION_ASSIST' && currentJob) {
    if (canCallBackend) {
      try {
        const res = await requestBackendAi(AI_BACKEND_BOUNDARY.endpoints.applicationGuidance, {
          focusMode: 'READINESS',
          language,
          jobSummary: {
            title: currentJob.title,
            description: currentJob.description || '',
            requirements: currentJob.requirements || '',
            employmentType: currentJob.employment_type || '',
            workMode: currentJob.work_mode || '',
            resumeRequirement: currentJob.resume_requirement || 'OPTIONAL',
          },
          workerSummary: {
            skills: (workerContext?.workerSkillList || []).map((s) => s.name).filter(Boolean),
            preferredCity: workerContext?.workerProfile?.preferred_city || '',
            availabilityStatus:
              workerContext?.availability?.availability_status ||
              workerContext?.workerProfile?.availability_status ||
              '',
            hasResumeUploaded: resumes.length > 0,
          },
        });
        if (res?.guidance) {
          const g = res.guidance;
          const parts = [
            g.resumeGuidance || null,
            g.requirementsBreakdown?.length
              ? `Key requirements:\n- ${g.requirementsBreakdown.slice(0, 4).join('\n- ')}`
              : null,
            g.missingApplicationInfo?.length
              ? `Readiness checks:\n- ${g.missingApplicationInfo.slice(0, 3).join('\n- ')}`
              : null,
            g.coverLetterDraft ? `Editable cover draft:\n${g.coverLetterDraft}` : null,
          ].filter(Boolean);
          return {
            text: parts.join('\n\n'),
            source: 'LIVE_AI',
            action: null,
          };
        }
      } catch {
        // Fallback cleanly
      }
    }

    const appGuidance = buildRuleBasedApplicationGuidance({
      job: currentJob,
      workerContext,
      resumes,
      language,
    });
    const parts = [
      translate(language, 'aiFallback.reqsForJob', 'Requirements for {title}:', {
        title: currentJob.title,
      }),
      appGuidance.requirementsBreakdown?.length
        ? `- ${appGuidance.requirementsBreakdown.slice(0, 4).join('\n- ')}`
        : null,
      appGuidance.resumeGuidance,
      appGuidance.missingApplicationInfo?.length
        ? `${translate(language, 'aiFallback.checkBeforeApply', 'Check before applying:')}\n- ${appGuidance.missingApplicationInfo.slice(0, 3).join('\n- ')}`
        : null,
      /\bcover|letter|draft\b/i.test(cleanPrompt)
        ? `${translate(language, 'aiFallback.coverDraftLabel', 'Cover draft:')}\n${appGuidance.coverLetterDraft}`
        : null,
    ].filter(Boolean);
    return {
      text: parts.join('\n\n'),
      source: 'LOCAL_ASSISTANT',
      providerUnavailableNote: !canCallBackend,
      action: null,
    };
  }

  // Career guidance, profile improvement, or recruiter general assistance
  if (canCallBackend) {
    try {
      const res = await requestBackendAi(AI_BACKEND_BOUNDARY.endpoints.careerGuidance, {
        question: cleanPrompt,
        skillCount: workerContext?.workerSkillIds?.size ?? 0,
        interestCount: workerContext?.workerInterests?.length ?? 0,
        language,
      });
      if (res?.answer) {
        return {
          text: res.answer,
          source: 'LIVE_AI',
          action:
            activeRole === 'RECRUITER'
              ? { label: translate(language, 'nav.recruiterProfile', 'Recruiter Profile'), to: '/recruiter/profile' }
              : { label: translate(language, 'nav.myProfile', 'Update Profile'), to: '/profile' },
        };
      }
    } catch {
      // Fall through cleanly
    }
  }

  if (activeRole === 'RECRUITER') {
    const isAdminOrVerify = /\bverif|trust|approve|safe/i.test(cleanPrompt);
    return {
      text: isAdminOrVerify
        ? translate(
          language,
          'aiFallback.recruiterVerifyHelp',
          'Complete Identity, Company, and Business Location details in Verification, then submit once for review. Avoid upfront fees or off-platform contact requests to keep trust checks clean.'
        )
        : translate(
          language,
          'aiFallback.recruiterGeneralHelp',
          'Tell me the role title, key duties, location, salary, and shift hours, and I can organize a clear, inclusive job description draft for you to review.'
        ),
      source: 'LOCAL_ASSISTANT',
      providerUnavailableNote: !canCallBackend,
      action: isAdminOrVerify
        ? { label: translate(language, 'verif.recruiterVerifTitle', 'Open Verification'), to: '/recruiter/verification' }
        : { label: translate(language, 'nav.postJob', 'Open Post a Job'), to: '/recruiter/jobs/create' },
    };
  }

  const guidance = buildRuleBasedCareerGuidance({
    workerContext,
    recommendations,
    question: cleanPrompt,
    language,
  });

  if (/\b(profile|improve|complete|bio)\b/i.test(cleanPrompt)) {
    const tips = guidance.readinessChecklist.slice(0, 4);
    return {
      text: [
        translate(
          language,
          'aiFallback.profileChecklistHeading',
          'Profile & application readiness checklist:'
        ),
        ...tips.map((item) => `- ${item}`),
      ].join('\n'),
      source: 'LOCAL_ASSISTANT',
      providerUnavailableNote: !canCallBackend,
      action: { label: translate(language, 'nav.myProfile', 'Open My Profile'), to: '/profile' },
    };
  }

  return {
    text: guidance.answerText || guidance.readinessChecklist.map((i) => `- ${i}`).join('\n'),
    source: 'LOCAL_ASSISTANT',
    providerUnavailableNote: !canCallBackend,
    action: /\bskill|learn|gap\b/i.test(cleanPrompt)
      ? { label: translate(language, 'nav.myProfile', 'Update Skills in Profile'), to: '/profile' }
      : { label: translate(language, 'nav.findJobs', 'Browse Matched Jobs'), to: '/jobs?sort=best_match' },
  };
}
