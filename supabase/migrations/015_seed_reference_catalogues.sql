-- ============================================================================
-- WORKSPHERE
-- Migration 015: Seed Initial Reference Catalogues
-- Tables seeded:
--   1. public.languages      (conflict key: language_tag)
--   2. public.job_categories (conflict key: name)
--   3. public.skills         (conflict key: name)
--   4. public.interests      (conflict key: name)
--
-- Idempotent: safe to run multiple times via ON CONFLICT ... DO NOTHING.
-- Preserves all existing records, creates no new tables, alters no schemas.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. LANGUAGES
-- Schema: (language_tag TEXT PRIMARY KEY, language_name TEXT NOT NULL,
--          native_name TEXT, is_active BOOLEAN NOT NULL DEFAULT TRUE)
-- Note: Lowercase BCP 47 / ISO 639-1 tags align with profiles.preferred_language
--       default ('en').
-- ============================================================================

INSERT INTO public.languages
    (language_tag, language_name, native_name, is_active)
VALUES
    -- Core platform & regional Indian languages
    ('en', 'English', 'English', TRUE),
    ('te', 'Telugu', 'తెలుగు', TRUE),
    ('hi', 'Hindi', 'हिन्दी', TRUE),
    ('ta', 'Tamil', 'தமிழ்', TRUE),
    ('kn', 'Kannada', 'ಕನ್ನಡ', TRUE),
    ('ml', 'Malayalam', 'മലയാളം', TRUE),

    -- Additional widely used regional & global languages
    ('bn', 'Bengali', 'বাংলা', TRUE),
    ('mr', 'Marathi', 'मराठी', TRUE),
    ('gu', 'Gujarati', 'ગુજરાતી', TRUE),
    ('ur', 'Urdu', 'اردو', TRUE),
    ('pa', 'Punjabi', 'ਪੰਜਾਬੀ', TRUE),
    ('or', 'Odia', 'ଓଡ଼ିଆ', TRUE),
    ('as', 'Assamese', 'অসমীয়া', TRUE),
    ('ne', 'Nepali', 'नेपाली', TRUE),
    ('si', 'Sinhala', 'සිංහල', TRUE),
    ('es', 'Spanish', 'Español', TRUE),
    ('fr', 'French', 'Français', TRUE),
    ('ar', 'Arabic', 'العربية', TRUE),
    ('zh', 'Chinese', '中文', TRUE),
    ('pt', 'Portuguese', 'Português', TRUE),
    ('de', 'German', 'Deutsch', TRUE),
    ('ja', 'Japanese', '日本語', TRUE),
    ('ko', 'Korean', '한국어', TRUE),
    ('ru', 'Russian', 'Русский', TRUE),
    ('id', 'Indonesian', 'Bahasa Indonesia', TRUE),
    ('ms', 'Malay', 'Bahasa Melayu', TRUE),
    ('tl', 'Tagalog', 'Tagalog', TRUE),
    ('vi', 'Vietnamese', 'Tiếng Việt', TRUE),
    ('th', 'Thai', 'ไทย', TRUE),
    ('tr', 'Turkish', 'Türkçe', TRUE),
    ('fa', 'Persian', 'فارسی', TRUE),
    ('sw', 'Swahili', 'Kiswahili', TRUE),
    ('it', 'Italian', 'Italiano', TRUE),
    ('nl', 'Dutch', 'Nederlands', TRUE),
    ('pl', 'Polish', 'Polski', TRUE)
ON CONFLICT (language_tag) DO NOTHING;

-- ============================================================================
-- 2. JOB CATEGORIES
-- Schema: (id UUID PK, name TEXT NOT NULL UNIQUE, description TEXT,
--          parent_id UUID REFERENCES public.job_categories(id),
--          is_active BOOLEAN DEFAULT TRUE, created_at TIMESTAMPTZ DEFAULT NOW())
-- ============================================================================

INSERT INTO public.job_categories
    (name, description, parent_id, is_active)
VALUES
    ('Domestic & Household Services', 'Home cleaning, cooking, laundry, childcare, elderly companionship, and residential upkeep.', NULL, TRUE),
    ('Agriculture, Farming & Forestry', 'Crop cultivation, horticulture, livestock and dairy care, irrigation, and farm operations.', NULL, TRUE),
    ('Construction & Civil Works', 'Building construction, masonry, carpentry, painting, tiling, scaffolding, and site labor.', NULL, TRUE),
    ('Skilled Trades & Maintenance', 'Electrical, plumbing, welding, HVAC, appliance repair, automotive mechanics, and technical repairs.', NULL, TRUE),
    ('Driving & Commercial Transport', 'Personal chauffeurs, commercial truck and bus drivers, fleet operators, and heavy vehicle drivers.', NULL, TRUE),
    ('Delivery, Courier & Logistics', 'Last-mile parcel and food delivery, warehousing, packing, dispatch, and supply chain support.', NULL, TRUE),
    ('Hospitality, Food & Beverage', 'Kitchen and culinary staff, waitstaff, baristas, hotel housekeeping, front desk, and catering.', NULL, TRUE),
    ('Healthcare & Caregiving', 'Nursing support, patient bedside care, home health aides, pharmacy support, and allied care.', NULL, TRUE),
    ('Information Technology & Software', 'Software engineering, web and mobile development, IT support, data, cloud, QA, and cybersecurity.', NULL, TRUE),
    ('Engineering & Technical Services', 'Civil, mechanical, electrical, industrial engineering, drafting, surveying, and technical inspection.', NULL, TRUE),
    ('Retail, Sales & Customer Service', 'Store associates, cashiers, field sales, merchandising, and customer support representatives.', NULL, TRUE),
    ('Manufacturing & Factory Operations', 'Production line workers, machine operators, garment stitching, assembly, and quality inspection.', NULL, TRUE),
    ('Security & Facility Management', 'Security guards, access control, patrolling, fire safety, and commercial building maintenance.', NULL, TRUE),
    ('Cleaning & Sanitation', 'Commercial janitorial services, deep sanitization, waste management, and municipal upkeep.', NULL, TRUE),
    ('Beauty, Wellness & Personal Care', 'Salon stylists, barbers, beauticians, spa therapists, fitness trainers, and wellness coaches.', NULL, TRUE),
    ('Education, Training & Tutoring', 'School teachers, private tutors, vocational trainers, childcare educators, and skill coaches.', NULL, TRUE),
    ('Administration, Office & Clerical', 'Data entry, reception, office coordination, document handling, and executive support.', NULL, TRUE),
    ('Finance, Accounting & Legal', 'Bookkeeping, accounting, payroll, auditing, compliance, and legal support services.', NULL, TRUE),
    ('Media, Design & Creative Arts', 'Graphic design, photography, videography, content writing, digital marketing, and media production.', NULL, TRUE),
    ('Energy, Utilities & Environment', 'Solar and renewable installation, power utilities, water treatment, and environmental services.', NULL, TRUE),
    ('Animal Care & Veterinary Support', 'Pet grooming, pet sitting, kennel operations, livestock handling, and veterinary assistance.', NULL, TRUE),
    ('General Labor & Seasonal Work', 'Loading, moving, event setup, agricultural harvest, and flexible short-term manual tasks.', NULL, TRUE)
ON CONFLICT (name) DO NOTHING;

-- ============================================================================
-- 3. SKILLS CATALOGUE
-- Schema: (id UUID PK, name TEXT NOT NULL UNIQUE, category TEXT,
--          created_at TIMESTAMPTZ DEFAULT NOW())
-- ============================================================================

INSERT INTO public.skills
    (name, category)
VALUES
    -- Domestic Work
    ('House Cleaning', 'Domestic Work'),
    ('Laundry & Ironing', 'Domestic Work'),
    ('Home Cooking', 'Domestic Work'),
    ('Childcare & Babysitting', 'Domestic Work'),
    ('Elderly Companion Care', 'Domestic Work'),
    ('Housekeeping & Deep Cleaning', 'Domestic Work'),
    ('Kitchen Assistance', 'Domestic Work'),
    ('Home Gardening & Lawn Care', 'Domestic Work'),
    ('Pet Sitting & Dog Walking', 'Domestic Work'),

    -- Agriculture
    ('Crop Cultivation & Harvesting', 'Agriculture'),
    ('Irrigation Management', 'Agriculture'),
    ('Tractor & Farm Machinery Operation', 'Agriculture'),
    ('Livestock & Dairy Care', 'Agriculture'),
    ('Poultry Farming', 'Agriculture'),
    ('Organic Farming & Composting', 'Agriculture'),
    ('Greenhouse & Nursery Care', 'Agriculture'),
    ('Pesticide & Fertilizer Application', 'Agriculture'),
    ('Produce Sorting & Packing', 'Agriculture'),

    -- Construction
    ('Masonry & Bricklaying', 'Construction'),
    ('Carpentry & Woodwork', 'Construction'),
    ('Concrete Mixing & Pouring', 'Construction'),
    ('Steel Fixing & Bar Bending', 'Construction'),
    ('House Painting & Polishing', 'Construction'),
    ('Tile & Flooring Installation', 'Construction'),
    ('Plastering & Drywall', 'Construction'),
    ('Scaffolding Setup', 'Construction'),
    ('Roof Repair & Waterproofing', 'Construction'),
    ('Heavy Equipment Operation', 'Construction'),
    ('Construction Site Safety', 'Construction'),

    -- Technical & Skilled Trades
    ('Electrical Wiring & Repair', 'Technical & Trades'),
    ('Plumbing & Pipefitting', 'Technical & Trades'),
    ('Welding & Metal Fabrication', 'Technical & Trades'),
    ('HVAC & Air Conditioning Repair', 'Technical & Trades'),
    ('Appliance Repair', 'Technical & Trades'),
    ('Automotive & Two-Wheeler Mechanics', 'Technical & Trades'),
    ('Solar Panel Installation & Maintenance', 'Technical & Trades'),
    ('CCTV & Security System Installation', 'Technical & Trades'),
    ('Equipment Preventive Maintenance', 'Technical & Trades'),
    ('Blueprint & Schematic Reading', 'Technical & Trades'),

    -- Driving & Transport
    ('Light Motor Vehicle Driving', 'Driving & Transport'),
    ('Commercial Truck Driving', 'Driving & Transport'),
    ('Passenger Bus & Van Driving', 'Driving & Transport'),
    ('Two-Wheeler Riding', 'Driving & Transport'),
    ('Forklift Operation', 'Driving & Transport'),
    ('Route Planning & GPS Navigation', 'Driving & Transport'),
    ('Defensive Driving', 'Driving & Transport'),
    ('Vehicle Inspection & Basic Maintenance', 'Driving & Transport'),

    -- Delivery & Logistics
    ('Last-Mile Parcel Delivery', 'Delivery & Logistics'),
    ('Food & Grocery Delivery', 'Delivery & Logistics'),
    ('Warehouse Picking & Packing', 'Delivery & Logistics'),
    ('Inventory & Stock Management', 'Delivery & Logistics'),
    ('Loading & Unloading', 'Delivery & Logistics'),
    ('Cash-on-Delivery Handling', 'Delivery & Logistics'),
    ('Dispatch Coordination', 'Delivery & Logistics'),

    -- Hospitality & Food Service
    ('Commercial Cooking & Culinary Prep', 'Hospitality'),
    ('Baking & Pastry Preparation', 'Hospitality'),
    ('Table Service & Waiting', 'Hospitality'),
    ('Barista & Beverage Service', 'Hospitality'),
    ('Hotel Front Desk & Reception', 'Hospitality'),
    ('Hotel Room Attendant', 'Hospitality'),
    ('Event Setup & Catering Support', 'Hospitality'),
    ('Food Safety & Hygiene', 'Hospitality'),

    -- Healthcare & Caregiving
    ('Patient Care & Bedside Assistance', 'Healthcare'),
    ('Nursing Assistance', 'Healthcare'),
    ('First Aid & CPR', 'Healthcare'),
    ('Vital Signs Monitoring', 'Healthcare'),
    ('Home Health Aide', 'Healthcare'),
    ('Physiotherapy Assistance', 'Healthcare'),
    ('Pharmacy Assistance', 'Healthcare'),
    ('Medical Equipment Sterilization', 'Healthcare'),
    ('Maternal & Postnatal Care', 'Healthcare'),

    -- Information Technology
    ('Software Development', 'Information Technology'),
    ('Web Development', 'Information Technology'),
    ('Mobile App Development', 'Information Technology'),
    ('Database Administration', 'Information Technology'),
    ('IT Helpdesk & Technical Support', 'Information Technology'),
    ('Network Administration', 'Information Technology'),
    ('Cloud Infrastructure Management', 'Information Technology'),
    ('Cybersecurity Fundamentals', 'Information Technology'),
    ('Software Testing & QA', 'Information Technology'),
    ('Data Analysis & Reporting', 'Information Technology'),
    ('UI/UX Design', 'Information Technology'),

    -- Retail, Sales & Customer Service
    ('Cashier & POS Operation', 'Retail & Customer Service'),
    ('Retail Merchandising', 'Retail & Customer Service'),
    ('Customer Support & Call Handling', 'Retail & Customer Service'),
    ('Field Sales & Lead Generation', 'Retail & Customer Service'),
    ('Store Management', 'Retail & Customer Service'),

    -- Office, Administration & Finance
    ('Data Entry & Typing', 'Office & Finance'),
    ('Bookkeeping & Accounting', 'Office & Finance'),
    ('Office Administration', 'Office & Finance'),
    ('Document & Records Management', 'Office & Finance'),
    ('Spreadsheet & Office Suite Proficiency', 'Office & Finance'),
    ('Payroll & Billing Processing', 'Office & Finance'),

    -- Manufacturing & Industrial
    ('Machine Operation', 'Manufacturing'),
    ('Assembly Line Production', 'Manufacturing'),
    ('Quality Control & Inspection', 'Manufacturing'),
    ('Tailoring & Garment Stitching', 'Manufacturing'),
    ('Packaging & Labeling', 'Manufacturing'),

    -- Security & Facilities
    ('Security Guarding & Patrolling', 'Security & Facilities'),
    ('Access Control & Visitor Screening', 'Security & Facilities'),
    ('Fire Safety & Emergency Response', 'Security & Facilities'),
    ('Building & Facility Maintenance', 'Security & Facilities'),

    -- Personal Services, Wellness & Education
    ('Hair Styling & Barbering', 'Personal Services & Education'),
    ('Beauty & Skincare Services', 'Personal Services & Education'),
    ('Tutoring & Academic Coaching', 'Personal Services & Education'),
    ('Early Childhood Teaching', 'Personal Services & Education'),
    ('Fitness & Yoga Instruction', 'Personal Services & Education')
ON CONFLICT (name) DO NOTHING;

-- ============================================================================
-- 4. INTERESTS CATALOGUE
-- Schema: (id UUID PK, name TEXT NOT NULL UNIQUE, category TEXT,
--          created_at TIMESTAMPTZ DEFAULT NOW())
-- ============================================================================

INSERT INTO public.interests
    (name, category)
VALUES
    -- Work Style & Schedule Preferences
    ('Full-Time Employment', 'Work Style'),
    ('Part-Time & Flexible Hours', 'Work Style'),
    ('Daily Wage & Short-Term Gigs', 'Work Style'),
    ('Seasonal & Contract Work', 'Work Style'),
    ('Remote & Work-From-Home', 'Work Style'),
    ('Weekend & Evening Shifts', 'Work Style'),
    ('Night Shift Opportunities', 'Work Style'),
    ('Freelance & Project-Based Work', 'Work Style'),
    ('Team-Based Work', 'Work Style'),
    ('Independent Field Work', 'Work Style'),
    ('Relocation & Overseas Jobs', 'Work Style'),
    ('Local Neighborhood Jobs', 'Work Style'),

    -- Sector Interests
    ('Domestic & Household Services', 'Industry Sectors'),
    ('Agriculture & Agribusiness', 'Industry Sectors'),
    ('Construction & Infrastructure', 'Industry Sectors'),
    ('Skilled Trades & Repair', 'Industry Sectors'),
    ('Driving & Commercial Transport', 'Industry Sectors'),
    ('Delivery & E-Commerce Logistics', 'Industry Sectors'),
    ('Hospitality, Tourism & Food', 'Industry Sectors'),
    ('Healthcare & Caregiving', 'Industry Sectors'),
    ('Technology & Software', 'Industry Sectors'),
    ('Manufacturing & Industrial Work', 'Industry Sectors'),
    ('Retail & Customer Service', 'Industry Sectors'),
    ('Security & Facility Services', 'Industry Sectors'),
    ('Education & Training', 'Industry Sectors'),
    ('Beauty & Personal Care', 'Industry Sectors'),
    ('Office & Business Support', 'Industry Sectors'),
    ('Creative & Media Production', 'Industry Sectors'),
    ('Green Energy & Sustainability', 'Industry Sectors'),

    -- Career Growth & Development
    ('Apprenticeships & On-the-Job Training', 'Career Growth'),
    ('Skill Certification & Upskilling', 'Career Growth'),
    ('Supervisory & Team Lead Roles', 'Career Growth'),
    ('Entry-Level Opportunities', 'Career Growth'),
    ('Entrepreneurship & Self-Employment', 'Career Growth'),
    ('Community & Social Impact Work', 'Career Growth')
ON CONFLICT (name) DO NOTHING;

COMMIT;
