/**
 * Canonical stable slug keys for fixed Supabase reference records seeded in
 * migrations 001–015 (`job_categories`, `skills`, `interests`).
 *
 * Components and locale dictionaries reference only these stable IDs/keys,
 * while Supabase writes, filters, and matching keep using original UUIDs (`id`)
 * and ISO codes (`country_code`, `currency_code`, `language_tag`).
 */

export const JOB_CATEGORY_KEY_BY_UNIQUE_RECORD = {
  'Domestic & Household Services': 'cat_domestic_household',
  'Agriculture, Farming & Forestry': 'cat_agriculture_forestry',
  'Construction & Civil Works': 'cat_construction_civil',
  'Skilled Trades & Maintenance': 'cat_skilled_trades',
  'Driving & Commercial Transport': 'cat_driving_transport',
  'Delivery, Courier & Logistics': 'cat_delivery_logistics',
  'Hospitality, Food & Beverage': 'cat_hospitality_food',
  'Healthcare & Caregiving': 'cat_healthcare_caregiving',
  'Information Technology & Software': 'cat_it_software',
  'Engineering & Technical Services': 'cat_engineering_technical',
  'Retail, Sales & Customer Service': 'cat_retail_sales',
  'Manufacturing & Factory Operations': 'cat_manufacturing_factory',
  'Security & Facility Management': 'cat_security_facility',
  'Cleaning & Sanitation': 'cat_cleaning_sanitation',
  'Beauty, Wellness & Personal Care': 'cat_beauty_wellness',
  'Education, Training & Tutoring': 'cat_education_training',
  'Administration, Office & Clerical': 'cat_admin_office',
  'Finance, Accounting & Legal': 'cat_finance_legal',
  'Media, Design & Creative Arts': 'cat_media_creative',
  'Energy, Utilities & Environment': 'cat_energy_environment',
  'Animal Care & Veterinary Support': 'cat_animal_veterinary',
  'General Labor & Seasonal Work': 'cat_general_labor',
};

export const SKILL_GROUP_KEY_BY_UNIQUE_RECORD = {
  'Domestic Work': 'sgrp_domestic',
  Agriculture: 'sgrp_agriculture',
  Construction: 'sgrp_construction',
  'Technical & Trades': 'sgrp_trades',
  'Driving & Transport': 'sgrp_driving',
  'Delivery & Logistics': 'sgrp_delivery',
  Hospitality: 'sgrp_hospitality',
  Healthcare: 'sgrp_healthcare',
  'Information Technology': 'sgrp_it',
  'Retail & Customer Service': 'sgrp_retail',
  'Office & Finance': 'sgrp_office',
  Manufacturing: 'sgrp_manufacturing',
  'Security & Facilities': 'sgrp_security',
  'Personal Services & Education': 'sgrp_personal',
};

export const SKILL_KEY_BY_UNIQUE_RECORD = {
  'House Cleaning': 'sk_house_cleaning',
  'Laundry & Ironing': 'sk_laundry_ironing',
  'Home Cooking': 'sk_home_cooking',
  'Childcare & Babysitting': 'sk_childcare_babysitting',
  'Elderly Companion Care': 'sk_elderly_companion_care',
  'Housekeeping & Deep Cleaning': 'sk_housekeeping_deep_cleaning',
  'Kitchen Assistance': 'sk_kitchen_assistance',
  'Home Gardening & Lawn Care': 'sk_home_gardening_lawn',
  'Pet Sitting & Dog Walking': 'sk_pet_sitting_dog_walking',

  'Crop Cultivation & Harvesting': 'sk_crop_cultivation_harvesting',
  'Irrigation Management': 'sk_irrigation_management',
  'Tractor & Farm Machinery Operation': 'sk_tractor_farm_machinery',
  'Livestock & Dairy Care': 'sk_livestock_dairy_care',
  'Poultry Farming': 'sk_poultry_farming',
  'Organic Farming & Composting': 'sk_organic_farming_composting',
  'Greenhouse & Nursery Care': 'sk_greenhouse_nursery_care',
  'Pesticide & Fertilizer Application': 'sk_pesticide_fertilizer',
  'Produce Sorting & Packing': 'sk_produce_sorting_packing',

  'Masonry & Bricklaying': 'sk_masonry_bricklaying',
  'Carpentry & Woodwork': 'sk_carpentry_woodwork',
  'Concrete Mixing & Pouring': 'sk_concrete_mixing_pouring',
  'Steel Fixing & Bar Bending': 'sk_steel_fixing_bar_bending',
  'House Painting & Polishing': 'sk_house_painting_polishing',
  'Tile & Flooring Installation': 'sk_tile_flooring_installation',
  'Plastering & Drywall': 'sk_plastering_drywall',
  'Scaffolding Setup': 'sk_scaffolding_setup',
  'Roof Repair & Waterproofing': 'sk_roof_repair_waterproofing',
  'Heavy Equipment Operation': 'sk_heavy_equipment_operation',
  'Construction Site Safety': 'sk_construction_site_safety',

  'Electrical Wiring & Repair': 'sk_electrical_wiring_repair',
  'Plumbing & Pipefitting': 'sk_plumbing_pipefitting',
  'Welding & Metal Fabrication': 'sk_welding_metal_fabrication',
  'HVAC & Air Conditioning Repair': 'sk_hvac_ac_repair',
  'Appliance Repair': 'sk_appliance_repair',
  'Automotive & Two-Wheeler Mechanics': 'sk_automotive_two_wheeler',
  'Solar Panel Installation & Maintenance': 'sk_solar_panel_installation',
  'CCTV & Security System Installation': 'sk_cctv_security_installation',
  'Equipment Preventive Maintenance': 'sk_equipment_preventive_maint',
  'Blueprint & Schematic Reading': 'sk_blueprint_schematic_reading',

  'Light Motor Vehicle Driving': 'sk_lmv_driving',
  'Commercial Truck Driving': 'sk_commercial_truck_driving',
  'Passenger Bus & Van Driving': 'sk_passenger_bus_van_driving',
  'Two-Wheeler Riding': 'sk_two_wheeler_riding',
  'Forklift Operation': 'sk_forklift_operation',
  'Route Planning & GPS Navigation': 'sk_route_planning_gps',
  'Defensive Driving': 'sk_defensive_driving',
  'Vehicle Inspection & Basic Maintenance': 'sk_vehicle_inspection_maint',

  'Last-Mile Parcel Delivery': 'sk_last_mile_parcel_delivery',
  'Food & Grocery Delivery': 'sk_food_grocery_delivery',
  'Warehouse Picking & Packing': 'sk_warehouse_picking_packing',
  'Inventory & Stock Management': 'sk_inventory_stock_management',
  'Loading & Unloading': 'sk_loading_unloading',
  'Cash-on-Delivery Handling': 'sk_cod_handling',
  'Dispatch Coordination': 'sk_dispatch_coordination',

  'Commercial Cooking & Culinary Prep': 'sk_commercial_cooking_prep',
  'Baking & Pastry Preparation': 'sk_baking_pastry_prep',
  'Table Service & Waiting': 'sk_table_service_waiting',
  'Barista & Beverage Service': 'sk_barista_beverage_service',
  'Hotel Front Desk & Reception': 'sk_hotel_front_desk',
  'Hotel Room Attendant': 'sk_hotel_room_attendant',
  'Event Setup & Catering Support': 'sk_event_setup_catering',
  'Food Safety & Hygiene': 'sk_food_safety_hygiene',

  'Patient Care & Bedside Assistance': 'sk_patient_care_bedside',
  'Nursing Assistance': 'sk_nursing_assistance',
  'First Aid & CPR': 'sk_first_aid_cpr',
  'Vital Signs Monitoring': 'sk_vital_signs_monitoring',
  'Home Health Aide': 'sk_home_health_aide',
  'Physiotherapy Assistance': 'sk_physiotherapy_assistance',
  'Pharmacy Assistance': 'sk_pharmacy_assistance',
  'Medical Equipment Sterilization': 'sk_medical_sterilization',
  'Maternal & Postnatal Care': 'sk_maternal_postnatal_care',

  'Software Development': 'sk_software_development',
  'Web Development': 'sk_web_development',
  'Mobile App Development': 'sk_mobile_app_development',
  'Database Administration': 'sk_database_administration',
  'IT Helpdesk & Technical Support': 'sk_it_helpdesk_support',
  'Network Administration': 'sk_network_administration',
  'Cloud Infrastructure Management': 'sk_cloud_infrastructure',
  'Cybersecurity Fundamentals': 'sk_cybersecurity_fundamentals',
  'Software Testing & QA': 'sk_software_testing_qa',
  'Data Analysis & Reporting': 'sk_data_analysis_reporting',
  'UI/UX Design': 'sk_ui_ux_design',

  'Cashier & POS Operation': 'sk_cashier_pos',
  'Retail Merchandising': 'sk_retail_merchandising',
  'Customer Support & Call Handling': 'sk_customer_support_calls',
  'Field Sales & Lead Generation': 'sk_field_sales_leads',
  'Store Management': 'sk_store_management',

  'Data Entry & Typing': 'sk_data_entry_typing',
  'Bookkeeping & Accounting': 'sk_bookkeeping_accounting',
  'Office Administration': 'sk_office_administration',
  'Document & Records Management': 'sk_document_records_mgmt',
  'Spreadsheet & Office Suite Proficiency': 'sk_spreadsheet_office_suite',
  'Payroll & Billing Processing': 'sk_payroll_billing',

  'Machine Operation': 'sk_machine_operation',
  'Assembly Line Production': 'sk_assembly_line_production',
  'Quality Control & Inspection': 'sk_quality_control_inspection',
  'Tailoring & Garment Stitching': 'sk_tailoring_garment_stitching',
  'Packaging & Labeling': 'sk_packaging_labeling',

  'Security Guarding & Patrolling': 'sk_security_guarding_patrolling',
  'Access Control & Visitor Screening': 'sk_access_control_screening',
  'Fire Safety & Emergency Response': 'sk_fire_safety_emergency',
  'Building & Facility Maintenance': 'sk_building_facility_maint',

  'Hair Styling & Barbering': 'sk_hair_styling_barbering',
  'Beauty & Skincare Services': 'sk_beauty_skincare',
  'Tutoring & Academic Coaching': 'sk_tutoring_academic_coaching',
  'Early Childhood Teaching': 'sk_early_childhood_teaching',
  'Fitness & Yoga Instruction': 'sk_fitness_yoga_instruction',
};

export const INTEREST_GROUP_KEY_BY_UNIQUE_RECORD = {
  'Work Style': 'igrp_work_style',
  'Industry Sectors': 'igrp_sectors',
  'Career Growth': 'igrp_growth',
};

export const INTEREST_KEY_BY_UNIQUE_RECORD = {
  'Full-Time Employment': 'int_full_time_employment',
  'Part-Time & Flexible Hours': 'int_part_time_flexible',
  'Daily Wage & Short-Term Gigs': 'int_daily_wage_gigs',
  'Seasonal & Contract Work': 'int_seasonal_contract',
  'Remote & Work-From-Home': 'int_remote_wfh',
  'Weekend & Evening Shifts': 'int_weekend_evening',
  'Night Shift Opportunities': 'int_night_shift',
  'Freelance & Project-Based Work': 'int_freelance_project',
  'Team-Based Work': 'int_team_based_work',
  'Independent Field Work': 'int_independent_field',
  'Relocation & Overseas Jobs': 'int_relocation_overseas',
  'Local Neighborhood Jobs': 'int_local_neighborhood',

  'Domestic & Household Services': 'int_domestic_household',
  'Agriculture & Agribusiness': 'int_agriculture_agribusiness',
  'Construction & Infrastructure': 'int_construction_infra',
  'Skilled Trades & Repair': 'int_skilled_trades_repair',
  'Driving & Commercial Transport': 'int_driving_transport',
  'Delivery & E-Commerce Logistics': 'int_delivery_ecommerce',
  'Hospitality, Tourism & Food': 'int_hospitality_tourism',
  'Healthcare & Caregiving': 'int_healthcare_caregiving',
  'Technology & Software': 'int_technology_software',
  'Manufacturing & Industrial Work': 'int_manufacturing_industrial',
  'Retail & Customer Service': 'int_retail_customer_service',
  'Security & Facility Services': 'int_security_facility',
  'Education & Training': 'int_education_training',
  'Beauty & Personal Care': 'int_beauty_personal_care',
  'Office & Business Support': 'int_office_business_support',
  'Creative & Media Production': 'int_creative_media',
  'Green Energy & Sustainability': 'int_green_energy_sustain',

  'Apprenticeships & On-the-Job Training': 'int_apprenticeships_ojt',
  'Skill Certification & Upskilling': 'int_skill_certification',
  'Supervisory & Team Lead Roles': 'int_supervisory_team_lead',
  'Entry-Level Opportunities': 'int_entry_level',
  'Entrepreneurship & Self-Employment': 'int_entrepreneurship_self_emp',
  'Community & Social Impact Work': 'int_community_social_impact',
};

export function resolveJobCategoryKey(rowOrName) {
  if (!rowOrName) return '';
  if (typeof rowOrName === 'object') {
    if (rowOrName.slug) return rowOrName.slug;
    return JOB_CATEGORY_KEY_BY_UNIQUE_RECORD[rowOrName.name] || '';
  }
  return JOB_CATEGORY_KEY_BY_UNIQUE_RECORD[rowOrName] || '';
}

export function resolveSkillKey(rowOrName) {
  if (!rowOrName) return '';
  if (typeof rowOrName === 'object') {
    if (rowOrName.slug) return rowOrName.slug;
    return SKILL_KEY_BY_UNIQUE_RECORD[rowOrName.name] || '';
  }
  return SKILL_KEY_BY_UNIQUE_RECORD[rowOrName] || '';
}

export function resolveSkillGroupKey(groupName) {
  return groupName ? SKILL_GROUP_KEY_BY_UNIQUE_RECORD[groupName] || '' : '';
}

export function resolveInterestKey(rowOrName) {
  if (!rowOrName) return '';
  if (typeof rowOrName === 'object') {
    if (rowOrName.slug) return rowOrName.slug;
    return INTEREST_KEY_BY_UNIQUE_RECORD[rowOrName.name] || '';
  }
  return INTEREST_KEY_BY_UNIQUE_RECORD[rowOrName] || '';
}

export function resolveInterestGroupKey(groupName) {
  return groupName ? INTEREST_GROUP_KEY_BY_UNIQUE_RECORD[groupName] || '' : '';
}
