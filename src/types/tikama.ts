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
  permanent_locked?: string;
}

export interface BestsellersConfig {
  enabled: boolean;
  title: string;
  limit: number;
  mode: 'events' | 'sessions';
  showImage: boolean;
  showCount: boolean;
}

export interface ShowcaseTabsConfig {
  all: boolean;
  featured: boolean;
  popular: boolean;
  special: boolean;
}

export interface PublicSettings {
  serverNowIso: string;
  serverNowMs?: number;
  seatColors: SeatColors;
  cutoffMinutes: number;
  prePaymentWarningText?: string;
  bestsellersConfig: BestsellersConfig;
  showcaseTabs?: ShowcaseTabsConfig;
  enamadConfig?: {
    enabled: boolean;
    code: string;
  };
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
  first_name?: string;
  last_name?: string;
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
  effective_status: 'on_sale' | 'scheduled' | 'sold_out' | 'sales_closed_cutoff' | 'sales_closed' | 'paused' | 'cancelled' | 'reps_only' | 'draft';
  can_buy: boolean;
  reason: string;
  remaining_capacity: number;
  seconds_until_sale: number;
  remaining_ms?: number;
  sale_starts_at_ms?: number | null;
  session_start_ms?: number | null;
  has_started?: boolean;
  cutoff_at_iso: string | null;
  server_now_iso: string;
  server_now_ms?: number;
  rep_allowed?: boolean;
  online_allowed?: boolean;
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
  summary_html?: string;
  summary_style_json?: string;
  description: string;
  description_html?: string;
  description_style_json?: string;
  pre_show_notice_html?: string;
  pre_show_notice_style_json?: string;
  venue_source?: 'saved' | 'manual';
  venue_name: string;
  complex_name?: string;
  province?: string;
  city: string;
  district?: string;
  address: string;
  postal_code?: string;
  venue_phone?: string;
  venue_description?: string;
  neshan_code?: string;
  neshan_url?: string;
  geo_lat?: number | null;
  geo_lng?: number | null;
  venue_snapshot_json?: string;
  neshan_resolved_url?: string;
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
  is_archived?: number;
  archive_override?: 'auto' | 'archived' | 'active';
  archived_at?: string;
  last_session_jalali?: string;
  is_featured: number;
  is_bestseller: number;
  is_recommended: number;
  is_special_offer: number;
  exclude_from_bestsellers?: number;
  hall_map_id?: number | null;
  hall_map_snapshot_json?: string;
  pricing_locked?: number;
  ticket_template_id?: number | null;
  remaining_capacity?: number;
  active_sessions_count?: number;
  session_count?: number;
  sold_total?: number;
  online_tickets_sold?: number;
  issued_tickets_count?: number;
  show_in_slider?: boolean;
  redirect_to?: string;
  sessions?: EventSession[];
}

export interface SessionTag {
  id?: number;
  session_id?: number;
  label: string;
  color: 'violet' | 'rose' | 'amber' | 'emerald' | 'sky' | 'slate' | string;
  sort_order?: number;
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
  pricing_locked?: number;
  site_commission_percent?: number;
  sale_starts_at?: string | null;
  sale_ends_at?: string | null;
  badge_text?: string;
  badge_color?: string;
  badge_active?: number;
  tags?: SessionTag[];
  allow_late_rep_sale?: number;
  discount_enabled?: number;
  discount_percent?: number;
  access_status?: 'draft' | 'reps_only' | 'public';
  rep_access_enabled?: number;
  online_sale_status?: 'disabled' | 'scheduled' | 'active' | 'paused' | 'sold_out';
  timer_enabled?: number;
  status: 'on_sale' | 'paused' | 'sold_out' | 'cancelled' | 'scheduled' | 'closed';
  available_seats?: number;
  issued_tickets_count?: number;
  sold_count_paid?: number;
  capacity_effective?: number;
  fill_percent?: number;
  availability?: SessionAvailability;
}

export interface HallSeat {
  id: number;
  section_name: string;
  section_id?: string;
  row_id?: string;
  row_label: string;
  seat_number: number;
  seat_code: string;
  price_toman: number;
  status: 'available' | 'sold' | 'blocked' | 'guest' | 'permanent_locked';
  display_status?: 'available' | 'sold' | 'blocked' | 'guest' | 'permanent_locked';
  pos_x?: number;
  pos_y?: number;
  seat_size?: number;
  rotation?: number;
  section_color?: string;
  is_mine?: boolean;
  is_permanent_locked?: boolean;
  permanent_lock_reason?: string;
  guest_buyer_name?: string;
  guest_ticket_code?: string;
  owner_rep_code?: string;
  owner_rep_name?: string;
}

export interface HallMapSection {
  id: string;
  name: string;
  zone_type: 'standard' | 'vip' | 'guest' | 'balcony';
  color: string;
  price_toman?: number;
  x?: number;
  y?: number;
  rows?: number;
  cols?: number;
  start_row_label?: string;
  row_gap?: number;
  seat_gap?: number;
  aisle_after_col?: number;
  numbering_mode?: 'auto' | 'reverse';
}

export interface HallMapRow {
  id: string;
  section_id: string;
  name: string;
  x: number;
  y: number;
  rotation: number;
  seat_gap: number;
  seat_size: number;
  is_active: boolean;
  sort_order: number;
}

export interface HallMapSeat {
  id: string;
  row_id: string;
  section_id: string;
  seat_number: number;
  label?: string;
  x: number;
  y: number;
  size: number;
  rotation?: number;
  color?: string;
  is_active: boolean;
  seat_code?: string;
  row_label?: string;
  section_name?: string;
}

export interface HallMapAisle {
  id: string;
  orientation: 'vertical' | 'horizontal';
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HallMapUsedEvent {
  id: number;
  title: string;
  sale_status: string;
  is_archived?: number;
  issued_tickets_count?: number;
}

export interface HallMapRecord {
  id: number;
  name: string;
  venue_name: string;
  complex_name?: string;
  province?: string;
  city: string;
  district?: string;
  address?: string;
  postal_code?: string;
  phone?: string;
  venue_description?: string;
  neshan_code?: string;
  neshan_url?: string;
  geo_lat?: number | null;
  geo_lng?: number | null;
  neshan_resolved_url?: string;
  canvas_width: number;
  canvas_height: number;
  stage_label: string;
  stage_shape?: 'ellipse' | 'rectangle' | 'square' | 'circle';
  stage_x?: number | null;
  stage_y?: number | null;
  stage_width?: number | null;
  stage_height?: number | null;
  sections_json: string;
  rows_json?: string;
  seats_json?: string;
  aisles_json?: string;
  disabled_seats_json: string;
  custom_seats_json: string;
  total_seats: number;
  version: number;
  is_active?: number;
  usage_count?: number;
  has_issued_tickets?: boolean;
  used_by_events?: HallMapUsedEvent[];
  updated_at: string;
}

export interface EventPricingRules {
  base_price_toman: number;
  section_prices: Record<string, number>;
  row_prices: Record<string, number>;
  seat_prices: Record<string, number>;
  permanent_locked_seats?: string[];
  permanent_lock_reasons?: Record<string, string>;
}

export interface EventAnnouncement {
  id?: number;
  event_id?: number;
  title: string;
  body: string;
  text_color: string;
  bg_color: string;
  font_size: number;
  font_weight: '400' | '500' | '600' | '700' | '800' | string;
  icon: string;
  border_color: string;
  border_width: number;
  border_radius: number;
  layout_mode: 'full' | 'inline';
  sort_order: number;
  is_active: number;
}

export interface EventContentBlock {
  id?: number;
  event_id?: number;
  block_type: string;
  title: string;
  body: string;
  text_color: string;
  bg_color: string;
  font_family: string;
  font_size: number;
  font_weight: string;
  padding_px: number;
  border_color: string;
  border_width: number;
  border_radius: number;
  icon: string;
  image_url: string;
  sort_order: number;
  is_active: number;
}

export interface HeroBanner {
  id: number;
  event_id?: number | null;
  event_title?: string;
  event_slug?: string;
  title: string;
  subtitle: string;
  desktop_image: string;
  mobile_image: string;
  link_url: string;
  cta_label: string;
  display_duration_ms: number;
  focal_x?: number;
  focal_y?: number;
  mobile_focal_x?: number;
  mobile_focal_y?: number;
  starts_at: string | null;
  ends_at: string | null;
  sort_order: number;
  is_active: number;
}

export interface TicketTemplate {
  id?: number;
  event_id?: number | null;
  name: string;
  version?: number;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  bg_color: string;
  text_color: string;
  layout_style: 'classic' | 'modern' | 'cinema' | 'minimal' | string;
  show_poster: number;
  show_logo: number;
  header_note: string;
  footer_note: string;
  poster_url?: string;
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
  ticket_number?: string;
  ticket_code: string;
  reservation_code?: string;
  qr_token: string;
  qrDataUrl?: string;
  order_id: number | null;
  order_number?: string;
  event_id: number;
  event_title?: string;
  poster_image?: string;
  cover_image?: string;
  venue_name?: string;
  complex_name?: string;
  province?: string;
  district?: string;
  city?: string;
  address?: string;
  venue_phone?: string;
  pre_show_notice_html?: string;
  pre_show_notice_style_json?: string;
  session_id: number;
  session_title?: string;
  session_date?: string;
  jalali_date?: string;
  weekday_fa?: string;
  formatted_date_fa?: string;
  start_time?: string;
  seat_label: string;
  section_name: string;
  row_label?: string;
  seat_number?: string;
  sale_type?: 'seated' | 'capacity';
  template_version?: number;
  template_snapshot_json?: string;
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
  ticket_number?: string;
  event_id: number;
  event_title?: string;
  cover_image?: string;
  venue_name?: string;
  session_id: number;
  session_date?: string;
  jalali_date?: string;
  start_time?: string;
  buyer_name: string;
  buyer_first_name?: string;
  buyer_last_name?: string;
  buyer_mobile: string;
  buyer_email?: string;
  channel: 'online' | 'representative' | 'box_office';
  payment_method: 'online_gateway' | 'cash' | 'pos_terminal' | 'rep_credit';
  subtotal_toman: number;
  discount_code: string;
  discount_toman: number;
  discount_type?: 'none' | 'session' | 'promo_code';
  session_discount_percent?: number;
  session_discount_toman?: number;
  promo_discount_toman?: number;
  site_fee_toman?: number;
  total_toman: number;
  ticket_count: number;
  is_guest?: number;
  status: 'pending_payment' | 'paid' | 'failed' | 'cancelled' | 'refunded' | 'completed';
  payment_authority?: string;
  payment_ref: string;
  rep_code?: string;
  created_at: string;
  paid_at?: string;
}

export type SellerPanelSection = 'issue' | 'tickets' | 'online_report' | 'check_in' | 'support';

export interface RepIssuedTicket {
  id: number;
  ticket_number?: string;
  ticket_code: string;
  order_id?: number | null;
  order_number?: string;
  rep_batch_key?: string;
  buyer_name: string;
  buyer_mobile?: string;
  price_toman?: number;
  is_guest?: number;
  venue_name?: string;
  city?: string;
  row_label?: string;
  seat_number?: string;
  seat_label: string;
  section_name?: string;
  sale_type?: 'seated' | 'capacity';
  event_id: number;
  session_id: number;
  event_title?: string;
  session_title?: string;
  session_date?: string;
  jalali_date?: string;
  weekday_fa?: string;
  formatted_date_fa?: string;
  start_time?: string;
  status: 'valid' | 'used' | 'cancelled' | 'refunded';
  created_at?: string;
  qrDataUrl?: string;
}

export interface RepOnlineEventSummary {
  event_id: number;
  event_title: string;
  site_fee_percent: number;
  online_tickets_count: number;
  total_online_sales_toman: number;
  total_site_fee_toman: number;
  net_final_toman: number;
  orders_count: number;
}

export interface RepOnlineSessionBreakdown {
  session_id: number;
  event_id: number;
  event_title: string;
  session_title: string;
  jalali_date: string;
  start_time: string;
  site_fee_percent: number;
  online_tickets_count: number;
  total_online_sales_toman: number;
  total_site_fee_toman: number;
  net_final_toman: number;
  orders_count: number;
}

export interface RepOnlineReportResponse {
  mode: 'overall' | 'session';
  summary: {
    online_tickets_count: number;
    total_online_sales_toman: number;
    total_site_fee_toman: number;
    net_final_toman: number;
  };
  eventsSummary: RepOnlineEventSummary[];
  sessionsBreakdown: RepOnlineSessionBreakdown[];
}

export interface ScannerSessionStats {
  sessionId: number;
  total_issued: number;
  checked_in_count: number;
  remaining_check_in: number;
}

export interface ScannerSeatItem {
  id: number;
  row_label: string;
  seat_number: string;
  seat_label: string;
  section_name: string;
  sale_type: string;
  status: string;
  used_at?: string | null;
}

export interface ScannerVerifyResult {
  valid: boolean;
  outcome: 'valid' | 'already_used' | 'wrong_session' | 'invalid';
  reason?: string;
  error?: string;
  is_legacy?: boolean;
  checks?: {
    exists: boolean;
    notDeleted?: boolean;
    qrIntegrity: boolean;
    eventMatch: boolean;
    sessionMatch: boolean;
    sessionActive: boolean;
    paymentValid: boolean;
    notUsed: boolean;
  };
  ticket?: {
    id: number;
    ticket_number: string;
    ticket_code: string;
    order_number?: string;
    is_legacy?: boolean;
    event_id: number;
    session_id: number;
    event_title: string;
    venue_name?: string;
    city?: string;
    session_title?: string;
    session_date?: string;
    jalali_date?: string;
    weekday_fa?: string;
    formatted_date_fa?: string;
    start_time?: string;
    buyer_name?: string;
    total_tickets_count: number;
    seats: ScannerSeatItem[];
    seat_label?: string;
    section_name?: string;
    row_label?: string;
    seat_number?: string;
    sale_type?: string;
    status: string;
    used_at?: string | null;
    is_guest?: number;
  };
}

export interface SystemStatus {
  version: string;
  needsSuperAdminSetup: boolean;
  installationLocked: boolean;
  hasEnvAdminOverride: boolean;
  todayJalali: string;
}

export interface RichTextStyle {
  text_color?: string;
  bg_color?: string;
  font_family?: string;
  font_size?: number;
  line_height?: number;
  paragraph_gap?: number;
  text_align?: 'right' | 'center' | 'left' | 'justify';
  display_mode?: 'plain' | 'card' | 'bordered' | 'tinted';
}

export interface HomepageIntroSettings {
  id?: number;
  is_active: number;
  use_adaptive_theme?: number;
  title: string;
  description: string;
  title_color: string;
  text_color: string;
  title_size: number;
  text_size: number;
  font_family: string;
  text_align: 'right' | 'center' | 'left';
  bg_color: string;
  bg_image_url: string;
  padding_y: number;
  min_height: number;
  search_enabled: number;
  search_placeholder: string;
  search_bg_color: string;
  search_text_color: string;
  search_font_size: number;
  search_button_text: string;
  search_button_bg: string;
  search_button_text_color: string;
  search_radius: number;
  updated_at?: string;
}

export interface CmsContactInfo {
  phone: string;
  email: string;
  address: string;
  working_hours: string;
  support_info: string;
  intro_text: string;
  socials: { label: string; url: string }[];
}

export interface CmsAboutSection {
  id: string;
  title: string;
  body: string;
  image_url?: string;
}

export interface CmsPageDetail {
  id: number;
  slug: string;
  title: string;
  page_type: 'page' | 'article' | 'news' | 'faq';
  content: string;
  draft_title?: string;
  draft_content?: string;
  content_style_json?: string;
  contact_info_json?: string;
  about_sections_json?: string;
  seo_title?: string;
  seo_description?: string;
  is_published: number;
  current_version: number;
  published_at?: string | null;
  published_by_name?: string;
  updated_at?: string;
  faqItems?: FaqItem[];
  versions?: CmsPageVersion[];
}

export interface CmsPageVersion {
  id: number;
  page_id: number;
  page_slug: string;
  version_number: number;
  title: string;
  content: string;
  meta_json: string;
  status: 'draft' | 'published' | 'archived';
  change_note?: string;
  created_by_user_id?: number | null;
  created_by_name?: string;
  created_at: string;
  published_at?: string | null;
}

export interface FaqItem {
  id: number;
  question: string;
  answer_html: string;
  sort_order: number;
  is_active: number;
  created_at?: string;
  updated_at?: string;
}

export type SupportTicketStatus = 'new' | 'in_progress' | 'waiting_user' | 'answered' | 'closed';

export interface SupportAttachmentItem {
  id: number;
  ticket_id: number;
  message_id: number;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  uploaded_by_user_id: number;
  created_at: string;
}

export interface SupportMessageItem {
  id: number;
  ticket_id: number;
  sender_user_id: number;
  sender_role: 'customer' | 'sales_rep' | 'super_admin' | string;
  sender_name: string;
  body: string;
  created_at: string;
  attachments: SupportAttachmentItem[];
}

export interface SupportStatusHistoryItem {
  id: number;
  ticket_id: number;
  old_status: string;
  new_status: string;
  changed_by_user_id: number | null;
  changed_by_name: string;
  note: string;
  created_at: string;
}

export interface SupportTicketItem {
  id: number;
  ticket_code: string;
  user_id: number;
  sender_role: 'customer' | 'sales_rep' | 'super_admin' | string;
  rep_id?: number | null;
  rep_code?: string | null;
  category: string;
  topic: string;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  assigned_admin_id?: number | null;
  assigned_admin_name?: string | null;
  unread_by_admin: number;
  unread_by_user: number;
  user_full_name?: string;
  user_username?: string;
  user_mobile?: string;
  messages_count?: number;
  attachments_count?: number;
  last_message_at?: string;
  created_at: string;
  updated_at?: string;
  closed_at?: string | null;
}

export interface PaymentGatewayAdminItem {
  id: number;
  name: string;
  provider_code: string;
  adapter_type: 'direct_api' | 'wp_bridge';
  mode: 'live' | 'sandbox';
  currency_mode: 'IRT' | 'IRR';
  merchant_id: string;
  terminal_id: string;
  username: string;
  callback_url: string;
  resolved_callback_url: string;
  endpoint_url: string;
  is_default: boolean;
  is_active: boolean;
  is_verified_adapter: boolean;
  sort_order: number;
  last_status: string;
  last_checked_at: string | null;
  api_key_masked: string;
  has_api_key: boolean;
  has_password: boolean;
  has_sign_key: boolean;
  has_required_credentials: boolean;
  capabilities: {
    supportsVerify: boolean;
    supportsInquiry: boolean;
    supportsReverse: boolean;
    supportsFeeCalculation: boolean;
    supportsSandbox: boolean;
    supportsCurrencySwitch: boolean;
    redirectMethod: 'GET' | 'POST';
    verifyWindowMinutes?: number;
    notes?: string;
  };
}

export interface SmsGatewayAdminItem {
  id: number;
  name: string;
  provider_code: string;
  adapter_type: 'direct_api' | 'wp_bridge';
  api_variant: string;
  username: string;
  sender_number: string;
  endpoint_url: string;
  is_default: boolean;
  is_active: boolean;
  last_status: string;
  last_checked_at: string | null;
  last_credit_amount: number | null;
  last_credit_checked_at: string | null;
  api_key_masked: string;
  has_api_key: boolean;
  has_password: boolean;
  has_required_credentials: boolean;
  capabilities: {
    supportsPattern: boolean;
    supportsWebservice: boolean;
    supportsCredit: boolean;
    supportsNumbers: boolean;
    supportsDeliveryStatus: boolean;
    supportsCancel: boolean;
    supportsPriceCalc: boolean;
    supportsPatternCreate: boolean;
    variants?: string[];
    notes?: string;
  };
}

export interface SmsProviderPatternItem {
  id: number;
  provider_code: string;
  event_key: string;
  template_code: string;
  param_names_json: string;
  is_active: number;
  updated_at?: string;
}

export interface PluginInspectorReportItem {
  id: number;
  filename: string;
  detected_kind: string;
  detected_provider: string;
  endpoints_json: string;
  hooks_json: string;
  warnings_json: string;
  created_at: string;
}

export interface ContactEventDetail {
  event_id: number | null;
  event_title: string;
  session_id: number | null;
  session_title: string;
  jalali_date: string;
  relation_type: string;
}

export interface ContactRecord {
  id: number;
  first_name: string;
  last_name: string;
  full_name: string;
  mobile: string;
  email: string;
  sms_consent: number;
  consent_source: string;
  consent_updated_at?: string;
  source: string;
  notes: string;
  created_at: string;
  updated_at?: string;
  records_count: number;
  event_id?: number | null;
  event_title?: string;
  session_id?: number | null;
  session_title?: string;
  jalali_date?: string;
  relation_type?: string;
  events: ContactEventDetail[];
}

export interface SmsCampaignItem {
  id: number;
  title: string;
  event_id: number | null;
  event_title?: string;
  session_ids_json: string;
  gateway_id: number | null;
  gateway_name?: string;
  gateway_provider?: string;
  sending_type: 'webservice' | 'pattern';
  pattern_code: string;
  pattern_params_json: string;
  message_body: string;
  sender_number: string;
  total_recipients: number;
  queued_count: number;
  sent_count: number;
  delivered_count: number;
  failed_count: number;
  skipped_count: number;
  status: 'draft' | 'queued' | 'running' | 'paused_rate_limit' | 'paused_credit' | 'completed' | 'failed' | 'cancelled';
  last_error: string;
  charge_url: string;
  next_retry_at: string | null;
  confirmed_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface SmsCampaignRecipientItem {
  id: number;
  campaign_id: number;
  contact_id: number | null;
  mobile: string;
  full_name: string;
  event_id: number | null;
  session_id: number | null;
  sms_log_id: number | null;
  provider_message_id: string;
  bulk_id: string;
  status: 'queued' | 'sending' | 'sent' | 'delivered' | 'failed' | 'skipped_no_consent';
  delivery_status: string;
  error_message: string;
  attempts: number;
  sent_at: string | null;
  delivered_at: string | null;
  provider_response?: string;
}


