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

export interface SeatColors {
  available: string;
  sold: string;
  guest: string;
  locked: string;
  held: string;
}

export interface BestsellersConfig {
  enabled: boolean;
  title: string;
  limit: number;
  mode: 'events' | 'sessions';
  showImage: boolean;
  showCount: boolean;
}

export interface PublicSettings {
  serverNowIso: string;
  seatColors: SeatColors;
  cutoffMinutes: number;
  maxRepLockMinutes: number;
  bestsellersConfig: BestsellersConfig;
}

export interface BestsellerItem {
  event_id: number;
  session_id?: number;
  event_title: string;
  session_title?: string;
  event_slug: string;
  cover_image: string;
  city: string;
  venue_name: string;
  jalali_date?: string;
  start_time?: string;
  jalali_date_label?: string;
  next_session_label?: string;
  online_tickets_sold: number;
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

export interface SessionAvailability {
  effective_status: 'on_sale' | 'scheduled' | 'sold_out' | 'sales_closed_cutoff' | 'sales_closed' | 'paused' | 'cancelled';
  can_buy: boolean;
  reason: string;
  remaining_capacity: number;
  seconds_until_sale: number;
  cutoff_at_iso: string | null;
  server_now_iso: string;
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
  poster_image?: string;
  gallery_json?: string;
  promo_video_url?: string;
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
  exclude_from_bestsellers?: number;
  remaining_capacity?: number;
  active_sessions_count?: number;
  session_count?: number;
  sold_total?: number;
  sessions?: EventSession[];
}

export interface EventSession {
  id: number;
  event_id: number;
  event_title?: string;
  title: string;
  session_date: string;
  jalali_date: string;
  start_time: string;
  end_time?: string;
  capacity: number;
  sold_count: number;
  guest_count?: number;
  price_toman: number;
  sale_type?: 'seated' | 'capacity';
  hall_map_id?: number | null;
  hall_map_name?: string;
  site_commission_percent?: number;
  sale_starts_at?: string | null;
  sale_ends_at?: string | null;
  badge_text?: string;
  badge_color?: string;
  badge_active?: number;
  allow_late_rep_sale?: number;
  status: 'on_sale' | 'paused' | 'sold_out' | 'cancelled';
  available_seats?: number;
  availability?: SessionAvailability;
}

export interface HallSeat {
  id: number;
  section_name: string;
  row_label: string;
  seat_number: number;
  seat_code: string;
  price_toman: number;
  status: 'available' | 'held' | 'sold' | 'blocked' | 'guest' | 'locked';
  display_status?: 'available' | 'held' | 'sold' | 'blocked' | 'guest' | 'locked';
  held_by_session?: string | null;
  held_until?: string | null;
  pos_x?: number;
  pos_y?: number;
  section_color?: string;
  is_mine?: boolean;
  can_unlock?: boolean;
  guest_buyer_name?: string;
  guest_ticket_code?: string;
  lock_id?: number | null;
  lock_expires_at?: string | null;
  lock_note?: string;
  owner_rep_code?: string;
  owner_rep_name?: string;
}

export interface HallMapSection {
  id: string;
  name: string;
  zone_type: 'standard' | 'vip' | 'guest' | 'balcony';
  color: string;
  price_toman: number;
  x: number;
  y: number;
  rows: number;
  cols: number;
  start_row_label: string;
  row_gap: number;
  seat_gap: number;
  aisle_after_col?: number;
  numbering_mode?: 'auto' | 'reverse';
}

export interface HallMapRecord {
  id: number;
  name: string;
  venue_name: string;
  city: string;
  canvas_width: number;
  canvas_height: number;
  stage_label: string;
  sections_json: string;
  disabled_seats_json: string;
  custom_seats_json: string;
  total_seats: number;
  version: number;
  updated_at: string;
}

export interface ReviewItem {
  id: number;
  event_id: number;
  event_title?: string;
  user_id: number;
  author_name: string;
  author_mobile?: string;
  rating: number;
  comment: string;
  status: 'pending' | 'approved' | 'rejected';
  is_verified_buyer: number;
  rejection_reason?: string;
  created_at: string;
}

export interface IssuedTicket {
  id: number;
  ticket_code: string;
  qr_token: string;
  qrDataUrl?: string;
  order_id: number | null;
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
  is_guest?: number;
  rep_code?: string;
  status: 'valid' | 'used' | 'cancelled' | 'refunded';
  used_at: string | null;
  created_at?: string;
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
  site_fee_toman?: number;
  total_toman: number;
  ticket_count: number;
  is_guest?: number;
  status: 'pending_payment' | 'paid' | 'failed' | 'cancelled' | 'refunded' | 'completed';
  payment_ref: string;
  rep_code?: string;
  created_at: string;
  paid_at?: string;
}

export interface SeatLockRecord {
  id: number;
  event_id: number;
  event_title?: string;
  session_id: number;
  session_title?: string;
  jalali_date?: string;
  start_time?: string;
  seat_id: number;
  seat_code: string;
  rep_id: number;
  rep_code?: string;
  rep_name?: string;
  duration_minutes: number;
  expires_at: string;
  status: 'active' | 'expired' | 'released';
  note?: string;
  created_at: string;
}

export interface SystemStatus {
  version: string;
  needsSuperAdminSetup: boolean;
  installationLocked: boolean;
  hasEnvAdminOverride: boolean;
  todayJalali: string;
}
