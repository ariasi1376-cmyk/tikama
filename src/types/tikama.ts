export interface BrandSettings {
  id: number;
  brand_name: string;
  slogan: string;
  domain: string;
  contact_phone: string;
  contact_email: string;
  contact_address: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  bg_dark: string;
  surface_dark: string;
  text_dark: string;
  button_color: string;
  font_family: string;
  default_theme: 'dark' | 'light';
  logo_main: string;
  logo_header: string;
  logo_dark: string;
  logo_light: string;
  logo_admin: string;
  logo_rep: string;
  logo_ticket: string;
  logo_pdf: string;
  logo_footer: string;
  favicon: string;
  browser_icon: string;
  pwa_icon: string;
  android_icon: string;
  ios_icon: string;
  shortcut_icon: string;
  asset_version: number;
}

export interface HeaderMenu {
  id: number;
  label: string;
  target_type: string;
  target_value: string;
  sort_order: number;
  is_active: number;
}

export interface HomepageSection {
  id: number;
  section_key: string;
  title: string;
  subtitle: string;
  sort_order: number;
  is_active: number;
}

export interface AuthUser {
  id: number;
  full_name: string;
  username: string | null;
  mobile: string;
  email: string | null;
  role: 'super_admin' | 'sales_rep' | 'scanner' | 'customer';
  is_active: number;
  rep_id?: number | null;
  rep_code?: string | null;
  permissions: string[];
  allowed_event_ids: number[];
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  icon: string;
  sort_order: number;
  is_active: number;
}

export interface EventItem {
  id: number;
  title: string;
  slug: string;
  category_id: number;
  category_name?: string;
  category_slug?: string;
  organizer: string;
  director: string;
  artists: string;
  cover_image: string;
  summary: string;
  description: string;
  venue_name: string;
  city: string;
  address: string;
  start_date: string;
  end_date: string;
  jalali_date_label: string;
  duration_minutes: number;
  age_limit: string;
  rules: string;
  contact_info: string;
  total_capacity: number;
  base_price_toman: number;
  has_seat_map: number;
  sale_status: 'draft' | 'on_sale' | 'paused' | 'sold_out' | 'ended';
  is_featured: number;
  is_bestseller: number;
  is_recommended: number;
  is_special_offer: number;
  remaining_capacity?: number;
  active_sessions_count?: number;
  session_count?: number;
  sold_total?: number;
}

export interface EventSession {
  id: number;
  event_id: number;
  title: string;
  session_date: string;
  jalali_date: string;
  start_time: string;
  capacity: number;
  sold_count: number;
  price_toman: number;
  status: 'on_sale' | 'paused' | 'sold_out' | 'cancelled';
  available_seats?: number;
}

export interface HallSeat {
  id: number;
  section_name: string;
  row_label: string;
  seat_number: number;
  seat_code: string;
  price_toman: number;
  status: 'available' | 'held' | 'sold' | 'blocked';
  held_by_session: string | null;
  held_until: string | null;
}

export interface IssuedTicket {
  id: number;
  ticket_code: string;
  qr_token: string;
  qrDataUrl?: string;
  order_id: number;
  order_number?: string;
  event_id: number;
  event_title?: string;
  venue_name?: string;
  address?: string;
  session_id: number;
  session_title?: string;
  jalali_date?: string;
  start_time?: string;
  seat_label: string;
  section_name: string;
  buyer_name: string;
  buyer_mobile: string;
  price_toman: number;
  status: 'valid' | 'used' | 'cancelled' | 'refunded';
  used_at: string | null;
}

export interface OrderRecord {
  id: number;
  order_number: string;
  event_id: number;
  event_title?: string;
  cover_image?: string;
  venue_name?: string;
  session_id: number;
  jalali_date?: string;
  start_time?: string;
  buyer_name: string;
  buyer_mobile: string;
  buyer_email?: string;
  channel: 'online' | 'representative' | 'box_office';
  payment_method: 'online_gateway' | 'cash' | 'pos_terminal' | 'rep_credit';
  subtotal_toman: number;
  discount_code: string;
  discount_toman: number;
  total_toman: number;
  ticket_count: number;
  status: 'pending_payment' | 'paid' | 'failed' | 'cancelled' | 'refunded' | 'completed';
  payment_ref: string;
  rep_code?: string;
  created_at: string;
  paid_at?: string;
}

export interface SystemStatus {
  version: string;
  needsSuperAdminSetup: boolean;
  installationLocked: boolean;
  hasEnvAdminOverride: boolean;
  todayJalali: string;
}
