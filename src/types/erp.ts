export type RoleKey =
  | 'super_admin'
  | 'school_admin'
  | 'principal'
  | 'accountant'
  | 'teacher'
  | 'parent'
  | 'student'
  | 'employee';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  phone?: string;
  roleKey: RoleKey;
  mfaEnabled: boolean;
  permissions: string[];
}

export interface SchoolMeta {
  id?: number;
  name: string;
  tagline: string;
  address?: string;
  city?: string;
  phone?: string;
  email?: string;
  affiliationText?: string;
  principalName?: string;
  principalMessage?: string;
  visionText?: string;
  missionText?: string;
  aboutText?: string;
  mapLat?: number | string;
  mapLng?: number | string;
  demoMode: boolean;
  upiId?: string;
  upiPaymentLink?: string;
  hasUpiQr?: boolean;
  lateArrivalCutoff?: string;
  retentionDays?: number;
}

export interface PublicEvent {
  id: number;
  title: string;
  eventDate: string;
  location: string;
  description: string;
  category: string;
}

export interface AnnouncementItem {
  id: number;
  title: string;
  body: string;
  audience: string;
  createdAt: string;
}

export interface GalleryItem {
  id: number;
  title: string;
  category: string;
  imageUrl: string;
  caption: string;
}

export interface WebsiteSection {
  id: number;
  sectionKey: string;
  title: string;
  subtitle: string;
  body: string;
}

export interface ClassItem {
  id: number;
  name: string;
  numericOrder: number;
}

export interface SectionItem {
  id: number;
  classId: number;
  name: string;
}

export interface SubjectItem {
  id: number;
  code: string;
  name: string;
  departmentName: string;
  periodsPerWeek: number;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  category: string;
  linkPath?: string;
  isRead: boolean;
  createdAt: string;
}

export const ROLE_LABELS: Record<RoleKey, string> = {
  super_admin: 'Super Administrator',
  school_admin: 'School Administrator',
  principal: 'Principal',
  accountant: 'Accountant',
  teacher: 'Teacher',
  parent: 'Parent',
  student: 'Student',
  employee: 'Employee / HR',
};

export function formatInr(paise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
  }).format((paise || 0) / 100);
}

export function formatDateShort(iso?: string | null): string {
  if (!iso) return '—';
  return String(iso).slice(0, 10);
}
