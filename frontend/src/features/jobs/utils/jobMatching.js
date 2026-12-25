import { formatEnumLabel } from '../../../shared/utils/formatters.js';
import { haversineDistanceKm } from '../../../shared/utils/locationUtils.js';
import {
  DAY_OF_WEEK_TO_SHORT,
  mapPreferredDaysToNumbers,
} from './scheduleUtils.js';

/**
 * Configurable 6-factor WORKSPHERE matching weights (sum = 1.00):
 *  - Skills compatibility: 35%
 *  - Interests & job-category compatibility: 25%
 *  - Location & remote-work compatibility: 15%
 *  - Employment type compatibility: 10%
 *  - Availability & schedule compatibility: 10%
 *  - Salary or wage compatibility: 5%
 */
export const MATCH_WEIGHTS = {
  skills: 0.35,
  interests: 0.25,
  location: 0.15,
  employmentType: 0.10,
  availability: 0.10,
  pay: 0.05,
};

/**
 * Canonical skill normalization aliases so equivalent or closely related skills
 * match across different catalogue phrasings without blurring unrelated trades.
 */
const SKILL_ALIAS_GROUPS = [
  ['cybersecurity', 'information security', 'network security', 'security operations', 'soc', 'soc analyst', 'soc monitoring', 'penetration testing', 'ethical hacking', 'infosec', 'siem', 'vulnerability assessment', 'incident response', 'it security'],
  ['react', 'reactjs', 'react.js', 'frontend development', 'frontend', 'ui engineering'],
  ['javascript', 'js', 'ecmascript', 'typescript', 'ts'],
  ['python', 'python3', 'django', 'flask', 'fastapi'],
  ['sql', 'postgresql', 'postgres', 'mysql', 'database', 'database management'],
  ['customer support', 'customer service', 'client support', 'helpdesk', 'technical support', 'call center'],
  ['delivery driving', 'commercial driving', 'truck driving', 'heavy vehicle driving', 'chauffeur', 'van driving', 'courier driving', 'route driving', 'driver'],
  ['farm operations', 'farming', 'agriculture', 'crop cultivation', 'crop management', 'harvesting', 'irrigation', 'livestock', 'dairy farming', 'agronomy', 'horticulture'],
  ['electrical wiring', 'electrician', 'electrical maintenance', 'electrical repair', 'house wiring', 'industrial wiring'],
  ['plumbing', 'plumber', 'pipe fitting', 'water line repair'],
  ['masonry', 'bricklaying', 'concrete work', 'construction labor'],
  ['patient care', 'nursing', 'elderly care', 'caregiving', 'medical assistance', 'home health aide'],
  ['data entry', 'ms excel', 'excel', 'spreadsheet', 'typing', 'back office', 'office administration'],
  ['housekeeping', 'cleaning', 'sanitation', 'janitorial'],
  ['cooking', 'kitchen operations', 'chef', 'culinary', 'food preparation', 'catering'],
  ['ui/ux design', 'ui design', 'ux design', 'figma', 'product design', 'graphic design'],
  ['warehouse picking', 'inventory management', 'packing', 'warehouse operations', 'logistics'],
  ['solar installation', 'solar technician', 'solar pv'],
];

/**
 * Domain synonyms connecting worker interests, job categories, and job titles/descriptions.
 */
const DOMAIN_SYNONYMS = {
  agriculture: ['agriculture', 'farming', 'farm', 'crop', 'forestry', 'harvest', 'irrigation', 'livestock', 'dairy', 'agri', 'agronomy', 'horticulture'],
  cybersecurity: ['cybersecurity', 'information security', 'network security', 'soc', 'infosec', 'threat', 'vulnerability', 'penetration', 'security analyst'],
  technology: ['information technology', 'software', 'engineering', 'web', 'frontend', 'backend', 'developer', 'programmer', 'qa', 'react', 'javascript', 'data', 'cloud', 'it support', 'cybersecurity', 'network'],
  driving: ['driving', 'transportation', 'driver', 'chauffeur', 'fleet', 'truck', 'courier', 'delivery', 'dispatch', 'logistics'],
  construction: ['construction', 'building', 'civil', 'masonry', 'carpentry', 'scaffolding', 'contractor', 'site'],
  trades: ['skilled trades', 'electrician', 'electrical', 'plumbing', 'welding', 'hvac', 'mechanic', 'technician', 'solar', 'maintenance', 'repair'],
  healthcare: ['healthcare', 'medical', 'nursing', 'nurse', 'clinic', 'hospital', 'pharmacy', 'patient', 'caregiving'],
  hospitality: ['hospitality', 'hotel', 'restaurant', 'kitchen', 'catering', 'guest', 'chef', 'cook', 'food', 'beverage', 'front desk'],
  retail: ['retail', 'store', 'shop', 'cashier', 'merchandising', 'sales', 'counter'],
  education: ['education', 'teaching', 'teacher', 'tutor', 'tutoring', 'training', 'school', 'coaching'],
  office: ['office', 'administration', 'clerical', 'reception', 'data entry', 'coordinator', 'bookkeeping', 'accounting', 'finance'],
  manufacturing: ['manufacturing', 'factory', 'production', 'assembly', 'garment', 'plant', 'warehouse'],
  security: ['security guard', 'patrol', 'facility security', 'guard', 'cctv monitoring'],
  domestic: ['domestic', 'household', 'housekeeping', 'maid', 'babysitter', 'nanny', 'elderly care'],
  cleaning: ['cleaning', 'sanitation', 'janitorial', 'waste'],
  design: ['design', 'creative', 'ui', 'ux', 'graphic', 'media'],
  beauty: ['beauty', 'wellness', 'salon', 'spa', 'fitness'],
  animal: ['animal care', 'veterinary', 'kennel', 'pet'],
};

const SKILL_TO_ALIAS_GROUP = new Map();
SKILL_ALIAS_GROUPS.forEach((group, idx) => {
  group.forEach((term) => {
    SKILL_TO_ALIAS_GROUP.set(normalizeSkillToken(term), idx);
  });
});

export function normalizeSkillToken(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\.js\b/g, 'js')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9+#\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getAliasGroupIndex(normalizedSkill) {
  if (!normalizedSkill) return null;
  if (SKILL_TO_ALIAS_GROUP.has(normalizedSkill)) {
    return SKILL_TO_ALIAS_GROUP.get(normalizedSkill);
  }
  for (const [term, groupIdx] of SKILL_TO_ALIAS_GROUP.entries()) {
    if (
      term.length >= 5 &&
      (normalizedSkill.includes(term) || term.includes(normalizedSkill))
    ) {
      return groupIdx;
    }
  }
  return null;
}

/**
 * Checks whether a job is eligible for worker recommendations:
 *  - status === 'PUBLISHED'
 *  - open vacancies remain (filled_vacancies < vacancies)
 *  - not past expires_at
 *  - not posted by the viewing worker themselves
 */
export function isJobEligibleForRecommendation(job, currentUserId, nowDate = new Date()) {
  if (!job || job.status !== 'PUBLISHED') return false;
  if (currentUserId && job.recruiter_id === currentUserId) return false;
  const filled = job.filled_vacancies ?? 0;
  const total = job.vacancies ?? 1;
  if (filled >= total) return false;
  if (job.expires_at && new Date(job.expires_at) <= nowDate) return false;
  return true;
}

function normalizeStr(value) {
  return (value || '').trim().toLowerCase();
}

function computeSkillsFactor(job, workerSkillIds, workerSkillNames = new Set()) {
  const jobSkills = (job.job_skills || []).filter(
    (js) => js.skills?.id || js.skill_id || js.skills?.name
  );
  if (jobSkills.length === 0) {
    return {
      score: 0,
      status: 'UNSPECIFIED',
      isMissingData: true,
      explanation: 'Job does not specify required skills.',
      matchedSkills: [],
      missingSkills: [],
    };
  }

  const normalizedWorkerNames = new Set();
  const workerAliasGroups = new Set();
  (workerSkillNames || []).forEach((raw) => {
    const token = normalizeSkillToken(raw);
    if (!token) return;
    normalizedWorkerNames.add(token);
    const groupIdx = getAliasGroupIndex(token);
    if (groupIdx !== null) workerAliasGroups.add(groupIdx);
  });

  const hasWorkerSkills =
    (workerSkillIds && workerSkillIds.size > 0) || normalizedWorkerNames.size > 0;

  if (!hasWorkerSkills) {
    return {
      score: 0,
      status: 'MISSING_PREFERENCE',
      isMissingData: true,
      explanation: 'Add skills to your profile to calculate skill match.',
      matchedSkills: [],
      missingSkills: jobSkills.map((js) => ({
        id: js.skills?.id || js.skill_id || js.skills?.name,
        name: js.skills?.name || 'Skill',
        isRequired: js.is_required !== false,
      })),
    };
  }

  let totalWeight = 0;
  let matchedWeight = 0;
  const matchedSkills = [];
  const missingSkills = [];

  jobSkills.forEach((js) => {
    const id = js.skills?.id || js.skill_id || js.skills?.name;
    const name = js.skills?.name || 'Skill';
    const rawLower = normalizeStr(name);
    const normalizedToken = normalizeSkillToken(name);
    const jobAliasIdx = getAliasGroupIndex(normalizedToken);
    const isRequired = js.is_required !== false;
    const weight = isRequired ? 2 : 1;
    totalWeight += weight;

    const exactMatch =
      (id && workerSkillIds?.has(id)) ||
      (rawLower && workerSkillNames?.has(rawLower)) ||
      (normalizedToken && normalizedWorkerNames.has(normalizedToken));

    const aliasMatch =
      !exactMatch && jobAliasIdx !== null && workerAliasGroups.has(jobAliasIdx);

    if (exactMatch) {
      matchedWeight += weight;
      matchedSkills.push({ id, name, isRequired, matchKind: 'EXACT' });
    } else if (aliasMatch) {
      matchedWeight += weight * 0.85;
      matchedSkills.push({ id, name, isRequired, matchKind: 'ALIAS' });
    } else {
      missingSkills.push({ id, name, isRequired });
    }
  });

  const score = totalWeight > 0 ? Math.round((matchedWeight / totalWeight) * 100) : 0;
  const explanation =
    matchedSkills.length === jobSkills.length
      ? `Matches all ${jobSkills.length} of your listed skills.`
      : matchedSkills.length > 0
      ? `Matches ${matchedSkills.length} of ${jobSkills.length} job skills.`
      : 'No matching skills listed for this job.';

  return {
    score,
    status: matchedSkills.length > 0 ? 'MATCHED' : 'NO_MATCH',
    explanation,
    matchedSkills,
    missingSkills,
  };
}

function extractDomainBuckets(text) {
  const haystack = normalizeSkillToken(text);
  if (!haystack) return new Set();
  const hits = new Set();
  Object.entries(DOMAIN_SYNONYMS).forEach(([domain, keywords]) => {
    if (
      keywords.some((kw) => {
        const cleanKw = normalizeSkillToken(kw);
        return cleanKw && haystack.includes(cleanKw);
      })
    ) {
      hits.add(domain);
    }
  });
  return hits;
}

function computeInterestsAndCategoryFactor(job, workerInterests = [], workerProfile = null) {
  const preferredCatIds = Array.isArray(workerProfile?.preferred_category_ids)
    ? new Set(workerProfile.preferred_category_ids)
    : null;
  const hasInterests = Array.isArray(workerInterests) && workerInterests.length > 0;
  const hasPreferredCats = Boolean(preferredCatIds && preferredCatIds.size > 0);

  if (!hasInterests && !hasPreferredCats) {
    return {
      score: 0,
      status: 'MISSING_PREFERENCE',
      isMissingData: true,
      explanation: 'Add work interests to improve category matching.',
      matchedInterests: [],
    };
  }

  const jobCategoryName = job.job_categories?.name || job.custom_category || '';
  const jobTitleAndCat = [jobCategoryName, job.title]
    .filter(Boolean)
    .join(' ');
  const jobFullText = [
    jobCategoryName,
    job.title,
    job.description,
    ...(job.job_skills || []).map((js) => js.skills?.category || js.skills?.name || ''),
  ]
    .filter(Boolean)
    .join(' ');

  if (!normalizeStr(jobFullText)) {
    return {
      score: 0,
      status: 'UNSPECIFIED',
      isMissingData: true,
      explanation: 'Job category and description are unspecified.',
      matchedInterests: [],
    };
  }

  const jobCatLower = normalizeStr(jobCategoryName);
  const jobTitleCatDomains = extractDomainBuckets(jobTitleAndCat);
  const jobFullDomains = extractDomainBuckets(jobFullText);
  const jobFullLower = normalizeStr(jobFullText);

  const matchedInterests = [];
  let bestSignal = 0;

  if (hasPreferredCats && job.category_id && preferredCatIds.has(job.category_id)) {
    bestSignal = 100;
  }

  (workerInterests || []).forEach((interest) => {
    const interestName = String(
      typeof interest === 'string' ? interest : interest?.name || ''
    ).trim();
    if (!interestName) return;
    const interestCategory = typeof interest === 'object' && interest ? interest.category || '' : '';
    const interestLower = interestName.toLowerCase();
    const interestDomains = extractDomainBuckets(
      `${interestName} ${interestCategory}`
    );

    const words = interestLower
      .split(/[\s,&/-]+/)
      .filter((w) => w.length >= 4 && !['work', 'hours', 'jobs', 'services', 'sector', 'general'].includes(w));

    const exactCategoryHit =
      Boolean(jobCatLower) &&
      (jobCatLower.includes(interestLower) ||
        interestLower.includes(jobCatLower) ||
        words.some((w) => jobCatLower.includes(w)));

    const domainOverlapTitleCat = [...interestDomains].some((d) =>
      jobTitleCatDomains.has(d)
    );
    const wordInFullText = words.some((w) => jobFullLower.includes(w));
    const domainOverlapFull = [...interestDomains].some((d) => jobFullDomains.has(d));

    if (exactCategoryHit) {
      matchedInterests.push(interest);
      bestSignal = Math.max(bestSignal, 100);
    } else if (domainOverlapTitleCat) {
      matchedInterests.push(interest);
      bestSignal = Math.max(bestSignal, 90);
    } else if (wordInFullText) {
      matchedInterests.push(interest);
      bestSignal = Math.max(bestSignal, 75);
    } else if (domainOverlapFull) {
      matchedInterests.push(interest);
      bestSignal = Math.max(bestSignal, 65);
    }
  });

  if (bestSignal === 0) {
    return {
      score: 0,
      status: 'NO_MATCH',
      explanation: 'Outside your saved interests and job categories.',
      matchedInterests: [],
    };
  }

  const label = matchedInterests[0]?.name || jobCategoryName;
  return {
    score: bestSignal,
    status: bestSignal >= 80 ? 'MATCHED' : 'PARTIAL',
    explanation: jobCategoryName
      ? `Matches your ${label ? `${label} interest` : 'category preference'} (${jobCategoryName}).`
      : `Aligns with your ${label} interest.`,
    matchedInterests,
  };
}

function computeLocationFactor(job, workerProfile, profile, context = {}) {
  const prefCountry = normalizeStr(
    workerProfile?.preferred_country || profile?.country_code
  );
  const prefCity = normalizeStr(workerProfile?.preferred_city);
  const prefWorkMode = normalizeStr(
    context?.preferredWorkMode || workerProfile?.preferred_work_mode
  ).toUpperCase();
  const willingToRelocate = Boolean(workerProfile?.willing_to_relocate);

  const jobCountry = normalizeStr(job.country_code);
  const jobCity = normalizeStr(job.city);
  const workMode = String(job.work_mode || '').toUpperCase();

  const distanceKm = haversineDistanceKm(
    context?.referenceLatitude,
    context?.referenceLongitude,
    job.latitude,
    job.longitude
  );

  // Respect explicit remote vs on-site vs hybrid preference
  if (workMode === 'REMOTE') {
    if (prefWorkMode === 'ONSITE') {
      return {
        score: 45,
        status: 'PARTIAL',
        distanceKm,
        explanation: 'Remote role (you currently prefer on-site work).',
      };
    }
    if (jobCountry && prefCountry && jobCountry !== prefCountry) {
      return {
        score: 80,
        status: 'COMPATIBLE',
        distanceKm,
        explanation: `Remote role (listed for ${job.country_code}).`,
      };
    }
    return {
      score: 100,
      status: 'MATCHED',
      distanceKm,
      explanation: 'Remote opportunity matching your preferences.',
    };
  }

  if (distanceKm !== null) {
    if (distanceKm <= 25) {
      return {
        score: prefWorkMode === 'REMOTE' ? 50 : 100,
        status: prefWorkMode === 'REMOTE' ? 'PARTIAL' : 'MATCHED',
        distanceKm,
        explanation: `Within ${distanceKm} km of your location (${job.city || job.country_code}).`,
      };
    }
    if (distanceKm <= 75) {
      return {
        score: prefWorkMode === 'REMOTE' ? 40 : 85,
        status: prefWorkMode === 'REMOTE' ? 'PARTIAL' : 'COMPATIBLE',
        distanceKm,
        explanation: `${distanceKm} km from your location (${job.city || job.country_code}).`,
      };
    }
  }

  if (!prefCountry && !prefCity) {
    return {
      score: 0,
      status: 'MISSING_PREFERENCE',
      isMissingData: true,
      explanation: 'Preferred work location is not set in your profile.',
    };
  }

  if (!jobCountry && !jobCity) {
    return {
      score: 0,
      status: 'UNSPECIFIED',
      isMissingData: true,
      explanation: 'Job location is not specified.',
    };
  }

  const cityMatches = Boolean(prefCity && jobCity && prefCity === jobCity);
  const countryMatches = Boolean(prefCountry && jobCountry && prefCountry === jobCountry);
  const remoteModePenalty = prefWorkMode === 'REMOTE' ? 35 : 0;

  if (cityMatches && (!prefCountry || !jobCountry || countryMatches)) {
    const score = Math.max(25, 100 - remoteModePenalty);
    return {
      score,
      status: remoteModePenalty ? 'PARTIAL' : 'MATCHED',
      explanation: `Matches your preferred work location (${job.city}).`,
    };
  }

  if (countryMatches) {
    if (!prefCity) {
      const score = Math.max(25, 90 - remoteModePenalty);
      return {
        score,
        status: remoteModePenalty ? 'PARTIAL' : 'MATCHED',
        explanation: `Matches your preferred country (${job.country_code}).`,
      };
    }
    if (willingToRelocate || job.relocation_support) {
      const score = Math.max(25, 78 - remoteModePenalty);
      return {
        score,
        status: 'COMPATIBLE',
        explanation: `Same country (${job.country_code}); relocation ${
          job.relocation_support ? 'supported' : 'open'
        }.`,
      };
    }
    return {
      score: workMode === 'HYBRID' ? 68 : 60,
      status: 'PARTIAL',
      explanation: `Same country (${job.country_code}), different city (${job.city || 'unspecified'}).`,
    };
  }

  if (willingToRelocate && job.relocation_support) {
    return {
      score: 48,
      status: 'PARTIAL',
      explanation: 'Different country with relocation support.',
    };
  }

  if (willingToRelocate) {
    return {
      score: 28,
      status: 'LOW',
      explanation: 'Outside your preferred location (open to relocation).',
    };
  }

  return {
    score: 0,
    status: 'NO_MATCH',
    explanation: 'Outside your preferred work location.',
  };
}

function computePayFactor(job, { workerCurrency, targetMinSalary, targetCurrency }) {
  const hasJobMin = job.salary_min !== null && job.salary_min !== undefined && job.salary_min !== '';
  const hasJobMax = job.salary_max !== null && job.salary_max !== undefined && job.salary_max !== '';

  if (!hasJobMin && !hasJobMax) {
    return {
      score: 0,
      status: 'UNSPECIFIED',
      isMissingData: true,
      explanation: 'Salary is not specified.',
      currencyCompatible: null,
    };
  }

  const jobCurrency = (job.currency_code || '').toUpperCase();
  if (!jobCurrency) {
    return {
      score: 0,
      status: 'UNSPECIFIED',
      isMissingData: true,
      explanation: 'Job currency is not specified.',
      currencyCompatible: false,
    };
  }

  const referenceCurrency = (targetCurrency || workerCurrency || '').toUpperCase();
  const hasTargetSalary =
    targetMinSalary !== '' &&
    targetMinSalary !== null &&
    targetMinSalary !== undefined &&
    Number.isFinite(Number(targetMinSalary)) &&
    Number(targetMinSalary) > 0;

  if (!referenceCurrency) {
    return {
      score: 0,
      status: 'MISSING_PREFERENCE',
      isMissingData: true,
      explanation: `Pay listed in ${jobCurrency}; set your target currency to compare pay.`,
      currencyCompatible: null,
    };
  }

  if (jobCurrency !== referenceCurrency) {
    return {
      score: 0,
      status: 'CURRENCY_MISMATCH',
      explanation: `Different currency (${jobCurrency} vs ${referenceCurrency}).`,
      currencyCompatible: false,
    };
  }

  if (!hasTargetSalary) {
    return {
      score: 50,
      status: 'CURRENCY_ONLY',
      explanation: `Listed in your currency (${jobCurrency}).`,
      currencyCompatible: true,
    };
  }

  const target = Number(targetMinSalary);
  const jobUpper = hasJobMax ? Number(job.salary_max) : Number(job.salary_min);
  const jobLower = hasJobMin ? Number(job.salary_min) : Number(job.salary_max);

  if (jobLower >= target) {
    return {
      score: 100,
      status: 'MATCHED',
      explanation: `Salary meets or exceeds your ${referenceCurrency} target.`,
      currencyCompatible: true,
    };
  }

  if (jobUpper >= target) {
    return {
      score: 85,
      status: 'COMPATIBLE',
      explanation: `Upper salary range meets your ${referenceCurrency} target.`,
      currencyCompatible: true,
    };
  }

  const ratio = target > 0 ? jobUpper / target : 0;
  const scaled = Math.max(0, Math.min(75, Math.round(ratio * 75)));
  return {
    score: scaled,
    status: scaled >= 50 ? 'PARTIAL' : 'LOW',
    explanation: `Salary is ${Math.round(ratio * 100)}% of your ${referenceCurrency} target.`,
    currencyCompatible: true,
  };
}

function computeEmploymentTypeFactor(job, workerProfile) {
  const jobType = job.employment_type;
  const preferredTypes = Array.isArray(workerProfile?.preferred_job_types)
    ? workerProfile.preferred_job_types
    : [];

  if (!jobType) {
    return {
      score: 0,
      status: 'UNSPECIFIED',
      isMissingData: true,
      explanation: 'Job employment type is not specified.',
    };
  }

  if (preferredTypes.length === 0) {
    return {
      score: 0,
      status: 'MISSING_PREFERENCE',
      isMissingData: true,
      explanation: 'Preferred employment types are not set.',
    };
  }

  if (preferredTypes.includes(jobType)) {
    return {
      score: 100,
      status: 'MATCHED',
      explanation: `Matches your selected employment type (${formatEnumLabel(jobType)}).`,
    };
  }

  return {
    score: 0,
    status: 'NO_MATCH',
    explanation: `${formatEnumLabel(jobType)} is outside your selected employment types.`,
  };
}

function computeDayScheduleOverlap(availability, job) {
  const preferredNums = mapPreferredDaysToNumbers(availability?.preferred_days);
  const activeJobDays = (job.job_schedules || [])
    .filter((s) => !s.is_holiday && typeof s.day_of_week === 'number')
    .map((s) => s.day_of_week);

  if (preferredNums.length === 0 || activeJobDays.length === 0) {
    return null;
  }

  const preferredSet = new Set(preferredNums);
  const matchedNums = activeJobDays.filter((d) => preferredSet.has(d));
  const overlapRatio = matchedNums.length / activeJobDays.length;

  return {
    matchedCount: matchedNums.length,
    totalJobDays: activeJobDays.length,
    matchedDayLabels: matchedNums.map((d) => DAY_OF_WEEK_TO_SHORT[d]).filter(Boolean),
    overlapScore: Math.round(overlapRatio * 100),
  };
}

function computeAvailabilityFactor(job, availability, workerProfile) {
  const status =
    availability?.availability_status || workerProfile?.availability_status || '';

  if (!status) {
    return {
      score: 50,
      status: 'NEUTRAL_MISSING',
      isNeutral: true,
      isMissingData: true,
      explanation: 'Availability not set — scored neutrally without penalty.',
    };
  }

  if (status === 'TEMPORARILY_UNAVAILABLE' || status === 'EMPLOYED') {
    return {
      score: 0,
      status: 'UNAVAILABLE',
      explanation: `Profile availability is currently ${formatEnumLabel(status).toLowerCase()}.`,
    };
  }

  const dayOverlap = computeDayScheduleOverlap(availability, job);

  if (availability?.available_until && job.start_date) {
    const untilDate = new Date(availability.available_until);
    const startDate = new Date(job.start_date);
    if (!Number.isNaN(untilDate.getTime()) && !Number.isNaN(startDate.getTime()) && untilDate < startDate) {
      return {
        score: 15,
        status: 'LOW',
        dayOverlap,
        explanation: 'Your availability window ends before the job start date.',
      };
    }
  }

  if (status === 'AVAILABLE') {
    if (dayOverlap) {
      const blended = Math.max(35, dayOverlap.overlapScore);
      return {
        score: blended,
        status: blended >= 80 ? 'MATCHED' : blended >= 50 ? 'PARTIAL' : 'LOW',
        dayOverlap,
        explanation:
          dayOverlap.matchedCount === dayOverlap.totalJobDays
            ? `Matches all ${dayOverlap.totalJobDays} scheduled workdays.`
            : `Matches ${dayOverlap.matchedCount} of ${dayOverlap.totalJobDays} scheduled workdays.`,
      };
    }
    return {
      score: 100,
      status: 'MATCHED',
      explanation: 'Matches your immediate availability.',
    };
  }

  if (status === 'AVAILABLE_FROM_DATE') {
    if (availability?.available_from && job.start_date) {
      const availDate = new Date(availability.available_from);
      const startDate = new Date(job.start_date);
      if (availDate <= startDate) {
        const score = dayOverlap ? Math.max(40, dayOverlap.overlapScore) : 100;
        return {
          score,
          status: score >= 80 ? 'MATCHED' : 'PARTIAL',
          dayOverlap,
          explanation: 'Available on or before the job start date.',
        };
      }
      const diffDays = Math.ceil((availDate - startDate) / (1000 * 60 * 60 * 24));
      if (diffDays <= 14) {
        return {
          score: 50,
          status: 'PARTIAL',
          dayOverlap,
          explanation: `Available ${diffDays} days after the listed start date.`,
        };
      }
      return {
        score: 15,
        status: 'LOW',
        dayOverlap,
        explanation: 'Available more than 2 weeks after the listed start date.',
      };
    }

    return {
      score: job.urgent ? 40 : 70,
      status: job.urgent ? 'PARTIAL' : 'COMPATIBLE',
      dayOverlap,
      explanation: job.urgent
        ? 'Urgent hiring vs future availability date.'
        : 'Available from your scheduled date.',
    };
  }

  if (status === 'PART_TIME_ONLY') {
    if (dayOverlap && dayOverlap.matchedCount > 0) {
      const base = ['PART_TIME', 'FREELANCE', 'TEMPORARY', 'DAILY_WAGE', 'CONTRACT'].includes(
        job.employment_type
      )
        ? Math.max(70, dayOverlap.overlapScore)
        : Math.max(40, Math.round(dayOverlap.overlapScore * 0.75));
      return {
        score: base,
        status: base >= 75 ? 'MATCHED' : 'PARTIAL',
        dayOverlap,
        explanation: `Part-time availability matches ${dayOverlap.matchedCount} of ${dayOverlap.totalJobDays} scheduled workdays.`,
      };
    }
    if (
      ['PART_TIME', 'FREELANCE', 'TEMPORARY', 'DAILY_WAGE', 'CONTRACT'].includes(
        job.employment_type
      )
    ) {
      return {
        score: 100,
        status: 'MATCHED',
        explanation: 'Compatible with your part-time availability.',
      };
    }
    if (job.employment_type === 'FULL_TIME') {
      return {
        score: 20,
        status: 'LOW',
        explanation: 'Full-time role may conflict with part-time availability.',
      };
    }
    return {
      score: 60,
      status: 'PARTIAL',
      explanation: 'Check working hours against your part-time availability.',
    };
  }

  if (status === 'WEEKENDS_ONLY') {
    const activeJobDays = (job.job_schedules || [])
      .filter((s) => !s.is_holiday)
      .map((s) => s.day_of_week);
    if (activeJobDays.length > 0) {
      const hasWeekendShift = activeJobDays.some((d) => d === 0 || d === 6);
      const weekdayOnly = activeJobDays.every((d) => d >= 1 && d <= 5);
      if (hasWeekendShift && !weekdayOnly) {
        const weekendCount = activeJobDays.filter((d) => d === 0 || d === 6).length;
        const score = weekendCount === activeJobDays.length ? 100 : 75;
        return {
          score,
          status: score === 100 ? 'MATCHED' : 'COMPATIBLE',
          dayOverlap,
          explanation:
            score === 100
              ? 'Scheduled on weekends matching your availability.'
              : 'Includes weekend shift days compatible with your availability.',
        };
      }
      if (weekdayOnly) {
        return {
          score: 20,
          status: 'LOW',
          dayOverlap,
          explanation: 'Weekday schedule conflicts with weekends-only availability.',
        };
      }
    }

    if (
      ['PART_TIME', 'TEMPORARY', 'DAILY_WAGE', 'FREELANCE', 'RECURRING'].includes(
        job.employment_type
      )
    ) {
      return {
        score: 80,
        status: 'COMPATIBLE',
        explanation: 'Flexible schedule compatible with weekends-only availability.',
      };
    }
    if (job.employment_type === 'FULL_TIME') {
      return {
        score: 15,
        status: 'LOW',
        explanation: 'Full-time schedule may conflict with weekends-only availability.',
      };
    }
    return {
      score: 50,
      status: 'PARTIAL',
      explanation: 'Confirm weekend schedule compatibility.',
    };
  }

  return {
    score: 50,
    status: 'NEUTRAL_MISSING',
    isNeutral: true,
    explanation: 'Availability status scored neutrally.',
  };
}

function normalizeWeights(customWeights) {
  const base = { ...MATCH_WEIGHTS, ...(customWeights || {}) };
  const total =
    Number(base.skills || 0) +
    Number(base.interests || 0) +
    Number(base.location || 0) +
    Number(base.employmentType || 0) +
    Number(base.availability || 0) +
    Number(base.pay || 0);
  if (!total || total <= 0) return MATCH_WEIGHTS;
  return {
    skills: base.skills / total,
    interests: base.interests / total,
    location: base.location / total,
    employmentType: base.employmentType / total,
    availability: base.availability / total,
    pay: base.pay / total,
  };
}

/**
 * Classifies a scored job into recommendation tiers strictly from real compatibility:
 *  - 'BEST': genuinely relevant strong matches (score >= 58 AND skill or interest matched)
 *  - 'OTHER': partial compatibility (score >= 28 AND at least one domain or preference fit)
 *  - 'EXPLORE': general / low-compatibility catalogue items
 */
export function classifyRecommendationTier(match) {
  if (!match) return 'EXPLORE';
  const hasDomainFit =
    (match.factors?.S?.score || 0) > 0 || (match.factors?.I?.score || 0) > 0;

  if (hasDomainFit && match.totalScore >= 58) {
    return 'BEST';
  }
  if ((hasDomainFit || !match.isUnrelatedDamped) && match.totalScore >= 30) {
    return 'OTHER';
  }
  return 'EXPLORE';
}

/**
 * Computes the configurable 6-factor WORKSPHERE match score:
 *   M = 0.35*S + 0.25*I + 0.15*L + 0.10*T + 0.10*A + 0.05*P
 * Applies an unrelated-domain relevance check so jobs matching zero worker skills
 * and zero saved interests/categories cannot earn artificially high scores purely
 * from shared location or full-time defaults.
 */
export function computeJobMatch(job, context = {}, options = {}) {
  const {
    profile = null,
    workerProfile = null,
    availability = null,
    workerSkillIds = new Set(),
    workerSkillList = [],
    workerSkillNames: explicitSkillNames = null,
    workerInterests = [],
    workerCurrency = '',
    targetMinSalary = '',
    targetCurrency = '',
  } = context;

  const weights = normalizeWeights(options?.weights);

  const derivedSkillNames =
    explicitSkillNames instanceof Set
      ? explicitSkillNames
      : new Set(
          (workerSkillList || [])
            .map((s) => normalizeStr(s?.name || s))
            .filter(Boolean)
        );

  const S = computeSkillsFactor(job, workerSkillIds, derivedSkillNames);
  const I = computeInterestsAndCategoryFactor(job, workerInterests, workerProfile);
  const L = computeLocationFactor(job, workerProfile, profile, context);
  const P = computePayFactor(job, {
    workerCurrency,
    targetMinSalary,
    targetCurrency,
  });
  const T = computeEmploymentTypeFactor(job, workerProfile);
  const A = computeAvailabilityFactor(job, availability, workerProfile);

  const rawWeightedScore =
    weights.skills * S.score +
    weights.interests * I.score +
    weights.location * L.score +
    weights.employmentType * T.score +
    weights.availability * A.score +
    weights.pay * P.score;

  const workerHasSkillsOrInterests =
    workerSkillIds.size > 0 ||
    derivedSkillNames.size > 0 ||
    (Array.isArray(workerInterests) && workerInterests.length > 0);

  const hasJobSkillsOrCategory = !S.isMissingData || !I.isMissingData;
  const zeroDomainRelevance = S.score === 0 && I.score === 0;
  const isUnrelatedDamped =
    workerHasSkillsOrInterests && hasJobSkillsOrCategory && zeroDomainRelevance;

  // Prevent unrelated jobs from receiving artificially high match percentages solely from location/type defaults
  const finalRaw = isUnrelatedDamped
    ? Math.min(24, rawWeightedScore * 0.5)
    : rawWeightedScore;

  const totalScore = Math.max(0, Math.min(100, Math.round(finalRaw)));

  const reasons = [];
  if (S.matchedSkills.length > 0) {
    reasons.push(
      S.matchedSkills.length === 1
        ? 'Matches 1 of your skills.'
        : `Matches ${S.matchedSkills.length} of your skills.`
    );
  }
  if (I.score >= 65) {
    reasons.push(I.explanation);
  }
  if (L.score >= 68) {
    reasons.push(L.explanation);
  }
  if (T.score === 100) {
    reasons.push(T.explanation);
  }
  if (A.score >= 80) {
    reasons.push(A.explanation);
  }
  if (P.score >= 75) {
    reasons.push(P.explanation);
  }

  if (reasons.length === 0) {
    if (isUnrelatedDamped) {
      reasons.push('Outside your saved skills and job interests.');
    } else {
      const notes = [S, I, L, T, A, P]
        .filter((f) => f && f.explanation && f.status !== 'NEUTRAL_MISSING')
        .slice(0, 2)
        .map((f) => f.explanation);
      reasons.push(
        ...(notes.length > 0
          ? notes
          : ['Add skills and preferences in your profile to improve matching accuracy.'])
      );
    }
  }

  const result = {
    totalScore,
    rawWeightedScore: Math.round(rawWeightedScore),
    isUnrelatedDamped,
    weights,
    factors: {
      S,
      I,
      L,
      T,
      A,
      P,
    },
    matchedInterests: I.matchedInterests || [],
    reasons,
  };

  result.tier = classifyRecommendationTier(result);
  return result;
}
