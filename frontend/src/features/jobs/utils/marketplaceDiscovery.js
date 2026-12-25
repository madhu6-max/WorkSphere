import {
  Briefcase,
  Building2,
  Car,
  CheckCircle2,
  Cpu,
  GraduationCap,
  HardHat,
  HeartPulse,
  Home,
  Package,
  Shield,
  Sparkles,
  Sprout,
  Store,
  Truck,
  Utensils,
  Wrench,
  Zap,
} from 'lucide-react';

/**
 * Shared additive discovery catalogue metadata mapped to real WORKSPHERE
 * search query parameters (`?q=...`, `?city=...`, `?employmentType=...`, etc.).
 * Never contains fabricated counts, salaries, or competitor data.
 */
export const ROLE_DISCOVERY_ITEMS = [
  { key: 'software', query: 'Software IT Developer', icon: Cpu, accent: 'bg-blue-500/10 text-blue-700 dark:text-blue-300', image: '/images/hero-workforce.jpg' },
  { key: 'healthcare', query: 'Healthcare Nurse Medical', icon: HeartPulse, accent: 'bg-teal-500/10 text-teal-700 dark:text-teal-300', image: '/images/sector-healthcare.jpg' },
  { key: 'teaching', query: 'Teacher Tutor Education', icon: GraduationCap, accent: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' },
  { key: 'agriculture', query: 'Agriculture Farm', icon: Sprout, accent: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  { key: 'delivery', query: 'Delivery Courier Rider', icon: Truck, accent: 'bg-amber-500/10 text-amber-700 dark:text-amber-300', image: '/images/sector-logistics.jpg' },
  { key: 'driver', query: 'Driver Chauffeur', icon: Car, accent: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  { key: 'warehouse', query: 'Warehouse Logistics Packing', icon: Package, accent: 'bg-orange-500/10 text-orange-700 dark:text-orange-300', image: '/images/sector-logistics.jpg' },
  { key: 'manufacturing', query: 'Manufacturing Factory Operator', icon: Building2, accent: 'bg-slate-500/10 text-slate-700 dark:text-slate-300' },
  { key: 'construction', query: 'Construction Mason Civil', icon: HardHat, accent: 'bg-yellow-500/10 text-yellow-700 dark:text-yellow-300' },
  { key: 'security', query: 'Security Guard Watchman', icon: Shield, accent: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' },
  { key: 'housekeeping', query: 'Housekeeping Cleaning Maid', icon: Home, accent: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300' },
  { key: 'electrician', query: 'Electrician Wiring', icon: Zap, accent: 'bg-amber-500/10 text-amber-700 dark:text-amber-300', image: '/images/trades-skilled.jpg' },
  { key: 'plumber', query: 'Plumber Pipefitting', icon: Wrench, accent: 'bg-blue-500/10 text-blue-700 dark:text-blue-300' },
  { key: 'technician', query: 'Technician Repair Maintenance', icon: Wrench, accent: 'bg-teal-500/10 text-teal-700 dark:text-teal-300', image: '/images/trades-skilled.jpg' },
  { key: 'hospitality', query: 'Hospitality Hotel Cook Chef', icon: Utensils, accent: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' },
  { key: 'retail', query: 'Retail Sales Cashier', icon: Store, accent: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  { key: 'office', query: 'Office Administrator Data Entry', icon: Briefcase, accent: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  { key: 'dailyWage', query: '', employmentType: 'DAILY_WAGE', icon: CheckCircle2, accent: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
];

export const QUALIFICATION_DISCOVERY_ITEMS = [
  { key: 'none', query: 'no formal education' },
  { key: 'below10', query: 'below 10th' },
  { key: 'tenth', query: '10th pass' },
  { key: 'twelfth', query: '12th pass' },
  { key: 'iti', query: 'ITI' },
  { key: 'diploma', query: 'Diploma' },
  { key: 'graduate', query: 'Graduate' },
  { key: 'postgraduate', query: 'Postgraduate' },
  { key: 'other', query: '' },
];

export const CITY_DISCOVERY_ITEMS = [
  { name: 'Hyderabad', state: 'Telangana', image: '/images/city-hyderabad.jpg' },
  { name: 'Bengaluru', state: 'Karnataka', image: '/images/city-bengaluru.jpg' },
  { name: 'Mumbai', state: 'Maharashtra', image: '/images/city-mumbai.jpg' },
  { name: 'Delhi', state: 'Delhi NCR', image: '/images/city-delhi.jpg' },
  { name: 'Chennai', state: 'Tamil Nadu', image: null },
  { name: 'Vijayawada', state: 'Andhra Pradesh', image: null },
  { name: 'Visakhapatnam', state: 'Andhra Pradesh', image: null },
  { name: 'Pune', state: 'Maharashtra', image: null },
];

export const EMPLOYMENT_TYPE_DISCOVERY_ITEMS = [
  { key: 'fullTime', to: '/jobs?employmentType=FULL_TIME', icon: Briefcase, tone: 'border-blue-500/20 hover:border-blue-500/50' },
  { key: 'partTime', to: '/jobs?employmentType=PART_TIME', icon: Sparkles, tone: 'border-teal-500/20 hover:border-teal-500/50' },
  { key: 'internship', to: '/jobs?q=internship', icon: GraduationCap, tone: 'border-indigo-500/20 hover:border-indigo-500/50' },
  { key: 'fresher', to: '/jobs?q=fresher', icon: CheckCircle2, tone: 'border-emerald-500/20 hover:border-emerald-500/50' },
  { key: 'remote', to: '/jobs?workMode=REMOTE', icon: Cpu, tone: 'border-sky-500/20 hover:border-sky-500/50' },
  { key: 'freelance', to: '/jobs?employmentType=FREELANCE', icon: Wrench, tone: 'border-amber-500/20 hover:border-amber-500/50' },
  { key: 'contract', to: '/jobs?employmentType=CONTRACT', icon: Building2, tone: 'border-slate-500/20 hover:border-slate-500/50' },
  { key: 'temporary', to: '/jobs?employmentType=TEMPORARY', icon: Package, tone: 'border-orange-500/20 hover:border-orange-500/50' },
  { key: 'dailyWage', to: '/jobs?employmentType=DAILY_WAGE', icon: HardHat, tone: 'border-emerald-500/20 hover:border-emerald-500/50' },
  { key: 'urgent', to: '/jobs?urgent=true', icon: Zap, tone: 'border-amber-500/30 hover:border-amber-500/60' },
];
