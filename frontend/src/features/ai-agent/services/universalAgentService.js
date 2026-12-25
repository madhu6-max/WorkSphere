import { authenticatedApiFetch } from '../../../config/api';
import { loadLocale, translate } from '../../../i18n/localeLoader';
import { isPrototypeId } from '../../profile-settings/services/prototypeStore';
import { fetchWorkerApplications } from '../../applications/services/applicationService';
import { fetchNotifications } from '../../notifications/services/notificationService';
import { detectRequestedResponseLanguage } from '../../../shared/utils/voiceSupport';
import { formatEnumLabel } from '../../../shared/utils/formatters';
import { runFloatingAssistantTurn } from './aiService';

const CHAT_ENDPOINT = '/api/ai/chat';

function buildOnboardingBioDraft(currentValues, lang) {
  const edu = currentValues?.educationLevel || '';
  const field = currentValues?.fieldOfStudy || '';
  const exp = currentValues?.experienceBand || 'FRESHER';
  const isFresher = exp === 'FRESHER' || !exp;
  const templates = {
    en: isFresher
      ? `Motivated candidate${field ? ` with background in ${field}` : ''}${edu ? ` (${edu})` : ''} seeking practical opportunities to learn, contribute reliably, and grow with a supportive team.`
      : `Hands-on candidate${field ? ` experienced in ${field}` : ''} (${exp.replace(/_/g, ' ').toLowerCase()}) committed to dependable work quality, clear communication, and continuous learning.`,
    hi: isFresher
      ? `उत्साही उम्मीदवार${field ? ` (${field} पृष्ठभूमि के साथ)` : ''} जो सीखने, भरोसेमंद काम करने और अच्छी टीम के साथ आगे बढ़ने के लिए तैयार है।`
      : `व्यावहारिक अनुभव वाला उम्मीदवार${field ? ` (${field})` : ''} जो गुणवत्तापूर्ण काम और स्पष्ट संवाद के लिए प्रतिबद्ध है।`,
    te: isFresher
      ? `నేర్చుకోవడానికి మరియు నమ్మకంగా పనిచేయడానికి సిద్ధంగా ఉన్న ఉత్సాహభరిత అభ్యర్థి${field ? ` (${field} నేపథ్యంతో)` : ''}. మంచి బృందంతో కలిసి ఎదగడానికి ఆసక్తి కలిగి ఉన్నాను.`
      : `ఆచరణాత్మక అనుభవం ఉన్న అభ్యర్థి${field ? ` (${field})` : ''}, నాణ్యమైన పని మరియు స్పష్టమైన సంభాషణపై దృష్టి సారిస్తాను.`,
    ta: isFresher
      ? `கற்றுக்கொள்ளவும் நம்பகமான பணியைச் செய்யவும் ஆர்வமுள்ள விண்ணப்பதாரர்${field ? ` (${field} பின்னணி)` : ''}. ஒரு நல்ல குழுவுடன் வளர விரும்புகிறேன்.`
      : `நடைமுறை அனுபவம் கொண்ட விண்ணப்பதாரர்${field ? ` (${field})` : ''}, தரமான பணி மற்றும் தெளிவான தொடர்புக்கு முன்னுரிமை அளிக்கிறேன்.`,
    kn: isFresher
      ? `ಕಲಿಯಲು ಮತ್ತು ವಿಶ್ವಾಸಾರ್ಹವಾಗಿ ಕೆಲಸ ಮಾಡಲು ಸಿದ್ಧವಿರುವ ಉತ್ಸಾಹಿ ಅಭ್ಯರ್ಥಿ${field ? ` (${field} ಹಿನ್ನೆಲೆ)` : ''}. ಉತ್ತಮ ತಂಡದೊಂದಿಗೆ ಬೆಳೆಯಲು ಆಸಕ್ತಿ ಹೊಂದಿದ್ದೇನೆ.`
      : `ಪ್ರಾಯೋಗಿಕ ಅನುಭವ ಹೊಂದಿರುವ ಅಭ್ಯರ್ಥಿ${field ? ` (${field})` : ''}, ಗುಣಮಟ್ಟದ ಕೆಲಸ ಮತ್ತು ಸ್ಪಷ್ಟ ಸಂವಹನಕ್ಕೆ ಬದ್ಧರಾಗಿದ್ದೇನೆ.`,
    ml: isFresher
      ? `പഠിക്കാനും വിശ്വസ്തതയോടെ ജോലി ചെയ്യാനും തയ്യാറുള്ള ഉത്സാഹഭരിതനായ ഉദ്യോഗാർത്ഥി${field ? ` (${field} പശ്ചാത്തലം)` : ''}. നല്ലൊരു ടീമിനൊപ്പം വളരാൻ ആഗ്രഹിക്കുന്നു.`
      : `പ്രായോഗിക പരിചയമുള്ള ഉദ്യോഗാർത്ഥി${field ? ` (${field})` : ''}, ഗുണമേന്മയുള്ള ജോലിയിലും വ്യക്തമായ ആശയവിനിമയത്തിലും ശ്രദ്ധിക്കുന്നു.`,
  };
  return templates[lang] || templates.en;
}

function buildLocalOnboardingReply({ message, pageContext, responseLang }) {
  const step = pageContext?.step;
  const q = message.toLowerCase();
  const isFresherQuery = /\bfresher|no experience|first job|beginner|కొత్త|ఫ్రెషర్|फ्रेशर|புதியவர்|ಫ್ರೆಷರ್|ഫ്രഷർ/i.test(q);
  const isBioQuery = /\bbio|intro|introduction|summary|about myself|పరిచయం|परिचय|அறிமுகம்|ಪರಿಚಯ|പരിചയം/i.test(q);

  const suggestions = [];
  if (step === 3 && isFresherQuery) {
    suggestions.push({
      field: 'experienceBand',
      label: translate(responseLang, 'onboardingFlow.fields.experienceBand', 'Experience level'),
      value: 'FRESHER',
      reason: translate(responseLang, 'aiAgentV2.reasonFresher', 'Matches your statement that you are a fresher.'),
    });
  }
  if (step === 3 && isBioQuery) {
    suggestions.push({
      field: 'bio',
      label: translate(responseLang, 'onboardingFlow.fields.bio', 'Short professional introduction'),
      value: buildOnboardingBioDraft(pageContext?.currentValues, responseLang),
      reason: translate(responseLang, 'aiAgentV2.reasonBioDraft', 'Editable draft based only on your current onboarding details. Please review before applying.'),
    });
  }

  const fieldNames = (pageContext?.fields || []).map((f) => f.label).filter(Boolean);
  const fieldListText = fieldNames.length ? fieldNames.join(', ') : '';

  const stepGuidance = {
    1: {
      en: `You are on Step 1 (Personal Information). Enter your real name, date of birth (minimum age 14), and reachable phone number. Fields here: ${fieldListText}.`,
      hi: `आप चरण 1 (व्यक्तिगत जानकारी) पर हैं। अपना असली नाम, जन्म तिथि (न्यूनतम आयु 14) और सक्रिय फ़ोन नंबर भरें। फ़ील्ड: ${fieldListText}।`,
      te: `మీరు దశ 1 (వ్యక్తిగత సమాచారం) లో ఉన్నారు. మీ అసలు పేరు, పుట్టిన తేదీ (కనీస వయస్సు 14) మరియు అందుబాటులో ఉన్న ఫోన్ నంబర్ నమోదు చేయండి. ఫీల్డ్‌లు: ${fieldListText}.`,
      ta: `நீங்கள் படி 1 (தனிப்பட்ட தகவல்) இல் உள்ளீர்கள். உங்கள் உண்மையான பெயர், பிறந்த தேதி (குறைந்தது 14 வயது) மற்றும் தொலைபேசி எண்ணை உள்ளிடவும். புலங்கள்: ${fieldListText}.`,
      kn: `ನೀವು ಹಂತ 1 (ವೈಯಕ್ತಿಕ ಮಾಹಿತಿ) ರಲ್ಲಿದ್ದೀರಿ. ನಿಮ್ಮ ನಿಜವಾದ ಹೆಸರು, ಹುಟ್ಟಿದ ದಿನಾಂಕ (ಕನಿಷ್ಠ 14 ವರ್ಷ) ಮತ್ತು ಫೋನ್ ಸಂಖ್ಯೆ ನಮೂದಿಸಿ. ಕ್ಷೇತ್ರಗಳು: ${fieldListText}.`,
      ml: `നിങ്ങൾ ഘട്ടം 1 (വ്യക്തിഗത വിവരങ്ങൾ) ലാണ്. നിങ്ങളുടെ യഥാർത്ഥ പേര്, ജനനത്തീയതി (കുറഞ്ഞത് 14 വയസ്സ്), ഫോൺ നമ്പർ എന്നിവ നൽകുക. ഫീൽഡുകൾ: ${fieldListText}.`,
    },
    2: {
      en: `You are on Step 2 (Location). Choose your country, state/province, and city so WORKSPHERE can show relevant jobs and nearby results. Postal code is optional.`,
      hi: `आप चरण 2 (स्थान) पर हैं। अपना देश, राज्य और शहर चुनें ताकि WORKSPHERE आपको सही और नज़दीकी नौकरियां दिखा सके। पिन कोड वैकल्पिक है।`,
      te: `మీరు దశ 2 (స్థానం) లో ఉన్నారు. సరైన మరియు సమీప ఉద్యోగాల కోసం మీ దేశం, రాష్ట్రం మరియు నగరాన్ని ఎంచుకోండి. పోస్టల్ కోడ్ ఐచ్ఛికం.`,
      ta: `நீங்கள் படி 2 (இடம்) இல் உள்ளீர்கள். பொருத்தமான மற்றும் அருகிலுள்ள வேலைகளைக் காட்ட உங்கள் நாடு, மாநிலம் மற்றும் நகரத்தைத் தேர்ந்தெடுக்கவும்.`,
      kn: `ನೀವು ಹಂತ 2 (ಸ್ಥಳ) ದಲ್ಲಿದ್ದೀರಿ. ಸೂಕ್ತ ಮತ್ತು ಹತ್ತಿರದ ಉದ್ಯೋಗಗಳಿಗಾಗಿ ನಿಮ್ಮ ದೇಶ, ರಾಜ್ಯ ಮತ್ತು ನಗರವನ್ನು ಆಯ್ಕೆಮಾಡಿ.`,
      ml: `നിങ്ങൾ ഘട്ടം 2 (സ്ഥലം) ലാണ്. അനുയോജ്യമായതും സമീപത്തുള്ളതുമായ ജോലികൾക്കായി നിങ്ങളുടെ രാജ്യം, സംസ്ഥാനം, നഗരം എന്നിവ തിരഞ്ഞെടുക്കുക.`,
    },
    3: {
      en: isBioQuery
        ? `I drafted an editable short professional introduction below based only on your provided details. Please edit it to add real strengths before applying.`
        : isFresherQuery
        ? `Since you are a fresher, choose "Fresher / No formal experience" for Experience Level. Add your highest education or practical training honestly — formal degrees are optional.`
        : `You are on Step 3 (Education & Background). Enter your highest completed education, optional institution/trade, experience band, and a short introduction. Never invent qualifications.`,
      hi: isBioQuery
        ? `मैंने केवल आपके दिए गए विवरणों के आधार पर नीचे एक संपादन योग्य परिचय तैयार किया है। लागू करने से पहले इसकी समीक्षा करें।`
        : isFresherQuery
        ? `यदि आप फ्रेशर हैं, तो अनुभव स्तर में "फ्रेशर" चुनें। अपनी वास्तविक शिक्षा या प्रशिक्षण लिखें — औपचारिक डिग्री अनिवार्य नहीं है।`
        : `आप चरण 3 (शिक्षा और पृष्ठभूमि) पर हैं। अपनी उच्चतम शिक्षा, वैकल्पिक संस्थान/ट्रेड, अनुभव स्तर और छोटा परिचय भरें।`,
      te: isBioQuery
        ? `మీరు ఇచ్చిన వివరాల ఆధారంగా నేను క్రింద ఒక చిన్న పరిచయ డ్రాఫ్ట్ సిద్ధం చేశాను. అప్లై చేసే ముందు సమీక్షించి సవరించండి.`
        : isFresherQuery
        ? `మీరు ఫ్రెషర్ అయితే, అనుభవ స్థాయిలో "ఫ్రెషర్" ఎంచుకోండి. మీ నిజమైన విద్య లేదా శిక్షణను నమోదు చేయండి — అధికారిక డిగ్రీ తప్పనిసరి కాదు.`
        : `మీరు దశ 3 (విద్య మరియు నేపథ్యం) లో ఉన్నారు. మీ అత్యున్నత విద్య, ఐచ్ఛిక సంస్థ/ట్రేడ్, అనుభవ స్థాయి మరియు చిన్న పరిచయాన్ని నమోదు చేయండి.`,
      ta: isBioQuery
        ? `நீங்கள் வழங்கிய விவரங்களின் அடிப்படையில் ஒரு திருத்தக்கூடிய அறிமுக வரைவைக் கீழே தயாரித்துள்ளேன். பயன்படுத்துவதற்கு முன் சரிபார்க்கவும்.`
        : isFresherQuery
        ? `நீங்கள் புதியவர் என்றால், அனுபவ நிலையில் "புதியவர்" என்பதைத் தேர்ந்தெடுக்கவும். உங்கள் உண்மையான கல்வி அல்லது பயிற்சியை மட்டும் உள்ளிடவும்.`
        : `நீங்கள் படி 3 (கல்வி மற்றும் பின்னணி) இல் உள்ளீர்கள். உங்கள் கல்வி, பயிற்சி, அனுபவ நிலை மற்றும் சுருக்கமான அறிமுகத்தை நிரப்பவும்.`,
      kn: isBioQuery
        ? `ನೀವು ನೀಡಿದ ವಿವರಗಳ ಆಧಾರದ ಮೇಲೆ ಕೆಳಗೆ ಸಂಪಾದಿಸಬಹುದಾದ ಪರಿಚಯ ಕರಡನ್ನು ಸಿದ್ಧಪಡಿಸಿದ್ದೇನೆ. ಅನ್ವಯಿಸುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ.`
        : isFresherQuery
        ? `ನೀವು ಫ್ರೆಷರ್ ಆಗಿದ್ದರೆ, ಅನುಭವ ಮಟ್ಟದಲ್ಲಿ "ಫ್ರೆಷರ್" ಆಯ್ಕೆಮಾಡಿ. ನಿಮ್ಮ ನಿಜವಾದ ಶಿಕ್ಷಣ ಅಥವಾ ತರಬೇತಿಯನ್ನು ಮಾತ್ರ ನಮೂದಿಸಿ.`
        : `ನೀವು ಹಂತ 3 (ಶಿಕ್ಷಣ ಮತ್ತು ಹಿನ್ನೆಲೆ) ರಲ್ಲಿದ್ದೀರಿ. ನಿಮ್ಮ ಶಿಕ್ಷಣ, ಸಂಸ್ಥೆ/ವೃತ್ತಿ, ಅನುಭವ ಮಟ್ಟ ಮತ್ತು ಚಿಕ್ಕ ಪರಿಚಯವನ್ನು ನಮೂದಿಸಿ.`,
      ml: isBioQuery
        ? `നിങ്ങൾ നൽകിയ വിവരങ്ങളുടെ അടിസ്ഥാനത്തിൽ എഡിറ്റ് ചെയ്യാവുന്ന ഒരു ആമുഖ ഡ്രാഫ്റ്റ് താഴെ തയ്യാറാക്കിയിട്ടുണ്ട്. പ്രയോഗിക്കുന്നതിന് മുമ്പ് പരിശോധിക്കുക.`
        : isFresherQuery
        ? `നിങ്ങൾ ഫ്രഷർ ആണെങ്കിൽ, അനുഭവ നിലയിൽ "ഫ്രഷർ" തിരഞ്ഞെടുക്കുക. നിങ്ങളുടെ യഥാർത്ഥ വിദ്യാഭ്യാസവും പരിശീലനവും മാത്രം നൽകുക.`
        : `നിങ്ങൾ ഘട്ടം 3 (വിദ്യാഭ്യാസവും പശ്ചാത്തലവും) ലാണ്. നിങ്ങളുടെ വിദ്യാഭ്യാസം, സ്ഥാപനം/തൊഴിൽ മേഖല, അനുഭവ നില, ചെറിയ ആമുഖം എന്നിവ നൽകുക.`,
    },
    4: {
      en: `You are on Step 4 (Skills & Interests). Pick at least 1 real skill you can perform and 1 work interest. These directly improve your job match scores.`,
      hi: `आप चरण 4 (कौशल और रुचियां) पर हैं। कम से कम 1 वास्तविक कौशल और 1 कार्य रुचि चुनें।`,
      te: `మీరు దశ 4 (నైపుణ్యాలు మరియు ఆసక్తులు) లో ఉన్నారు. కనీసం 1 నిజమైన నైపుణ్యం మరియు 1 పని ఆసక్తిని ఎంచుకోండి.`,
      ta: `நீங்கள் படி 4 (திறன்கள் மற்றும் ஆர்வங்கள்) இல் உள்ளீர்கள். குறைந்தது 1 உண்மையான திறனையும் 1 ஆர்வத்தையும் தேர்ந்தெடுக்கவும்.`,
      kn: `ನೀವು ಹಂತ 4 (ಕೌಶಲ್ಯಗಳು ಮತ್ತು ಆಸಕ್ತಿಗಳು) ರಲ್ಲಿದ್ದೀರಿ. ಕನಿಷ್ಠ 1 ನಿಜವಾದ ಕೌಶಲ್ಯ ಮತ್ತು 1 ಆಸಕ್ತಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.`,
      ml: `നിങ്ങൾ ഘട്ടം 4 (നൈപുണ്യങ്ങളും താൽപ്പര്യങ്ങളും) ലാണ്. കുറഞ്ഞത് 1 യഥാർത്ഥ നൈപുണ്യവും 1 താൽപ്പര്യവും തിരഞ്ഞെടുക്കുക.`,
    },
    5: {
      en: `You are on Step 5 (Work Preferences). Select at least 1 preferred work type (e.g. Full-time, Part-time, Daily-wage), your availability, work mode, and optional expected pay with its real currency.`,
      hi: `आप चरण 5 (कार्य प्राथमिकताएं) पर हैं। कम से कम 1 कार्य प्रकार, उपलब्धता, कार्य माध्यम और वैकल्पिक अपेक्षित वेतन चुनें।`,
      te: `మీరు దశ 5 (పని ప్రాధాన్యతలు) లో ఉన్నారు. కనీసం 1 పని రకం, లభ్యత, పని విధానం మరియు ఐచ్ఛిక ఆశించిన వేతనాన్ని ఎంచుకోండి.`,
      ta: `நீங்கள் படி 5 (பணி விருப்பங்கள்) இல் உள்ளீர்கள். குறைந்தது 1 பணி வகை, கிடைக்கும் தன்மை, பணி முறை மற்றும் விருப்ப ஊதியத்தைத் தேர்ந்தெடுக்கவும்.`,
      kn: `ನೀವು ಹಂತ 5 (ಕೆಲಸದ ಆದ್ಯತೆಗಳು) ರಲ್ಲಿದ್ದೀರಿ. ಕನಿಷ್ಠ 1 ಕೆಲಸದ ಪ್ರಕಾರ, ಲಭ್ಯತೆ, ಕೆಲಸದ ವಿಧಾನ ಮತ್ತು ಐಚ್ఛಿಕ ವೇತನವನ್ನು ಆಯ್ಕೆಮಾಡಿ.`,
      ml: `നിങ്ങൾ ഘട്ടം 5 (ജോലി മുൻഗണനകൾ) ലാണ്. കുറഞ്ഞത് 1 ജോലി തരം, ലഭ്യത, ജോലി രീതി, ഐച്ഛിക പ്രതീക്ഷിക്കുന്ന ശമ്പളം എന്നിവ തിരഞ്ഞെടുക്കുക.`,
    },
  };

  const text =
    (stepGuidance[step] && (stepGuidance[step][responseLang] || stepGuidance[step].en)) ||
    translate(
      responseLang,
      'aiAgentV2.localOnboardingFallback',
      'Review each required field honestly. Ask me to explain a specific field or draft your short introduction.'
    );

  return {
    text,
    source: 'LOCAL_ASSISTANT',
    providerUnavailableNote: true,
    responseLanguage: responseLang,
    formSuggestions: suggestions,
    suggestedActions: [],
  };
}

/**
 * Unified turn orchestrator for the Universal AI Agent.
 * 1) Routes allowlisted live data tools directly (applications, notifications, job search)
 * 2) Calls authenticated backend POST /api/ai/chat when live Gemini AI is configured
 * 3) Falls back honestly to rule-based multilingual assistance when Gemini is unavailable
 */
export async function runUniversalAgentTurn({
  prompt,
  history = [],
  activeRole = 'JOB_SEEKER',
  userId,
  uiLanguage = 'en',
  responseLanguageOverride = '',
  aiAvailable = false,
  pageContext = null,
  workerContext = null,
  recommendations = [],
  currentJob = null,
  resumes = [],
  catalogues = { skills: [], categories: [] },
}) {
  const cleanPrompt = String(prompt || '').trim();
  const responseLang = responseLanguageOverride || detectRequestedResponseLanguage(cleanPrompt, uiLanguage);
  if (responseLang !== 'en') {
    await loadLocale(responseLang);
  }
  const lower = cleanPrompt.toLowerCase();

  // Tool 1: Nearby jobs (never reads GPS silently — navigates with user confirmation button)
  if (/\bnearby|within\s*(?:100|500)\s*km|close to me|near me\b|సమీప|नज़दीकी|அருகிலுள்ள|ಹತ್ತಿರದ|സമീപ/i.test(lower)) {
    return {
      text: translate(
        responseLang,
        'aiAgentV2.nearbyPermissionNote',
        'I can open Nearby Jobs (up to 500 km). Your device location is only requested if you choose to share it on that page.'
      ),
      source: 'LIVE_AGENT_TOOL',
      responseLanguage: responseLang,
      formSuggestions: [],
      suggestedActions: [
        {
          type: 'SEARCH_NEARBY_JOBS',
          label: translate(responseLang, 'nearby.title', 'Open Nearby Jobs'),
          target: '/jobs/nearby',
          requiresConfirmation: false,
        },
      ],
    };
  }

  // Tool 2: Worker's own application status under Supabase RLS
  if (
    activeRole === 'JOB_SEEKER' &&
    userId &&
    !isPrototypeId(userId) &&
    /\b(my application|application status|applied jobs|interview status)\b|దరఖాస్తు|आवेदन|விண்ணப்ப|ಅರ್ಜಿ|അപേക്ഷ/i.test(lower)
  ) {
    try {
      const apps = await fetchWorkerApplications(userId);
      const top = (apps || []).slice(0, 5);
      const lines = top.length
        ? top.map((a, i) => `${i + 1}. ${a.jobs?.title || a.job_id} — ${formatEnumLabel(a.status, responseLang)}`)
        : [translate(responseLang, 'aiAgentV2.noApplicationsYet', 'You have not submitted any applications yet.')];
      return {
        text: [
          translate(responseLang, 'aiAgentV2.applicationsSummary', 'Here is your latest application status (read-only):'),
          ...lines,
        ].join('\n'),
        source: 'LIVE_AGENT_TOOL',
        responseLanguage: responseLang,
        formSuggestions: [],
        suggestedActions: [
          {
            type: 'CHECK_APPLICATIONS',
            label: translate(responseLang, 'nav.myApplications', 'View My Applications'),
            target: '/applications',
            requiresConfirmation: false,
          },
        ],
      };
    } catch {
      // Fall through cleanly to AI/fallback if RLS or network fails
    }
  }

  // Tool 3: User's own recent notifications under Supabase RLS
  if (
    userId &&
    !isPrototypeId(userId) &&
    /\b(notification|alert|unread|my updates)\b|నోటిఫికేషన్|सूचना|அறிவிப்பு|ಅಧಿಸೂಚನೆ|അറിയിപ്പ്/i.test(lower)
  ) {
    try {
      const res = await fetchNotifications({ userId, offset: 0, limit: 5 });
      const items = res?.notifications || [];
      const lines = items.length
        ? items.map((n, i) => `${i + 1}. ${n.title}${n.message ? ` — ${n.message}` : ''}`)
        : [translate(responseLang, 'aiAgentV2.noNotificationsYet', 'You have no recent notifications.')];
      return {
        text: [
          translate(responseLang, 'aiAgentV2.notificationsSummary', 'Here are your latest notifications:'),
          ...lines,
        ].join('\n'),
        source: 'LIVE_AGENT_TOOL',
        responseLanguage: responseLang,
        formSuggestions: [],
        suggestedActions: [
          {
            type: 'EXPLAIN_NOTIFICATIONS',
            label: translate(responseLang, 'nav.notifications', 'Open Notifications'),
            target: '/notifications',
            requiresConfirmation: false,
          },
        ],
      };
    } catch {
      // Fall through cleanly
    }
  }

  // Live Open-Ended Conversational AI (Gemini via authenticated backend /api/ai/chat)
  const canCallBackend = Boolean(aiAvailable && userId && !isPrototypeId(userId));
  if (canCallBackend) {
    try {
      const res = await authenticatedApiFetch(CHAT_ENDPOINT, {
        method: 'POST',
        body: {
          message: cleanPrompt,
          history: history
            .filter((m) => m.role === 'user' || m.role === 'assistant')
            .slice(-10)
            .map((m) => ({ role: m.role, content: String(m.content || '').slice(0, 800) })),
          uiLanguage,
          responseLanguage: responseLang,
          pageContext: pageContext
            ? {
                route: pageContext.route,
                pageTitle: pageContext.pageTitle,
                activeRole,
                step: pageContext.step,
                stepLabel: pageContext.stepLabel,
                fields: pageContext.fields,
                currentValues: pageContext.currentValues,
              }
            : { route: '', pageTitle: '', activeRole, fields: [], currentValues: {} },
        },
      });
      if (res?.reply) {
        return {
          text: res.reply,
          source: 'LIVE_AI',
          providerUnavailableNote: false,
          responseLanguage: res.responseLanguage || responseLang,
          formSuggestions: Array.isArray(res.formSuggestions) ? res.formSuggestions : [],
          suggestedActions: Array.isArray(res.suggestedActions) ? res.suggestedActions : [],
          followUpQuestion: res.followUpQuestion || '',
          honestUncertainty: Boolean(res.honestUncertainty),
        };
      }
    } catch {
      // Transparently fall through to local rule-based fallback
    }
  }

  // Onboarding-aware rule-based fallback in all 6 languages
  if (pageContext?.route === '/onboarding' && pageContext?.step && pageContext.step <= 5) {
    return buildLocalOnboardingReply({
      message: cleanPrompt,
      pageContext,
      responseLang,
    });
  }

  // Reuse existing structured rule-based fallback & live job search tool
  const fallback = await runFloatingAssistantTurn({
    prompt: cleanPrompt,
    activeRole,
    userId,
    language: responseLang,
    aiAvailable: false,
    workerContext,
    recommendations,
    currentJob,
    resumes,
    catalogues,
  });

  const actions = [];
  if (fallback.action) {
    actions.push({
      type: 'NAVIGATE',
      label: fallback.action.label,
      target: fallback.action.to,
      requiresConfirmation: false,
    });
  }

  return {
    text: fallback.text,
    source: fallback.source || 'LOCAL_ASSISTANT',
    providerUnavailableNote: true,
    responseLanguage: responseLang,
    formSuggestions: [],
    suggestedActions: actions,
    results: fallback.results || [],
  };
}
