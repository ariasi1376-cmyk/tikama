import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Image as ImageIcon,
  Layers,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  apiRequest,
  formatNumberFa,
  formatToman,
  getAuthToken,
  normalizeCustomSlugClient,
  normalizeMediaUrl,
  toPersianDigits,
  validateCustomSlugClient,
} from '../../lib/api';
import { formatJalaliString, getTodayJalali, jalaliToGregorianIsoDate, tehranLocalToUtcIso } from '../../lib/jalali';
import { extractPosterPalette } from '../../lib/posterColors';
import type { Category, EventPricingRules, HallMapRecord, IssuedTicket, RichTextStyle, SessionTag } from '../../types/tikama';
import { JalaliDateTimePicker } from '../JalaliDateTimePicker';
import { OfficialTicketCard } from '../OfficialTicketCard';
import { AdminVenueFormFields, EMPTY_VENUE_FORM, type VenueFormValue } from './AdminVenueFormFields';
import { RichTextEditor } from './RichTextEditor';
import { SessionTagsEditor } from './SessionTagsEditor';
import { computeSeatPrice, extractVisualHallData, SeatPricingVisualEditor } from './SeatPricingVisualEditor';

interface WizardSessionDraft {
  uid: string;
  title: string;
  session_date: string;
  jalali_date: string;
  start_time: string;
  end_time: string;
  sale_type: 'seated' | 'capacity';
  capacity: number;
  price_toman: number;
  site_commission_percent: number;
  sale_starts_date: string;
  sale_starts_jalali: string;
  sale_starts_time: string;
  sale_starts_utc: string;
  sale_ends_date: string;
  sale_ends_jalali: string;
  sale_ends_time: string;
  access_status: 'draft' | 'reps_only' | 'public';
  rep_access_enabled: boolean;
  online_sale_status: 'disabled' | 'scheduled' | 'active' | 'paused';
  timer_enabled: boolean;
  allow_late_rep_sale: boolean;
  discount_enabled: boolean;
  discount_percent: number;
  tags: SessionTag[];
}

interface Props {
  categories: Category[];
  onDone: () => void;
  onCancel: () => void;
  onCategoryCreated?: (cat: Category) => void;
}

const STEPS = [
  { num: 1, title: 'مشخصات رویداد' },
  { num: 2, title: 'تعریف سانس‌ها' },
  { num: 3, title: 'انتخاب سالن و نقشه' },
  { num: 4, title: 'قیمت‌گذاری و قفل دائمی' },
  { num: 5, title: 'گالری و رسانه' },
  { num: 6, title: 'بازبینی و انتشار' },
] as const;

export const AdminEventWizard: React.FC<Props> = ({ categories, onDone, onCancel, onCategoryCreated }) => {
  const today = useMemo(() => getTodayJalali(), []);
  const defaultGreg = useMemo(() => jalaliToGregorianIsoDate(today.jy, today.jm, Math.min(28, today.jd + 2)), [today]);
  const defaultJal = useMemo(() => formatJalaliString(today.jy, today.jm, Math.min(28, today.jd + 2)), [today]);

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [draftId, setDraftId] = useState<number | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState('');
  const [hallMaps, setHallMaps] = useState<HallMapRecord[]>([]);
  const [mediaLibrary, setMediaLibrary] = useState<{ id: number; title: string; url: string }[]>([]);
  const [extraCategories, setExtraCategories] = useState<Category[]>([]);
  const [showInlineCat, setShowInlineCat] = useState(false);
  const [inlineCatName, setInlineCatName] = useState('');
  const [savingInlineCat, setSavingInlineCat] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [customSlug, setCustomSlug] = useState('');
  const [slugCheck, setSlugCheck] = useState<{ checking: boolean; available: boolean | null; message: string }>({
    checking: false,
    available: null,
    message: '',
  });
  const [showInSlider, setShowInSlider] = useState(false);

  const mergedCategories = useMemo(() => {
    const map = new Map<number, Category>();
    for (const c of categories) map.set(c.id, c);
    for (const c of extraCategories) map.set(c.id, c);
    return Array.from(map.values());
  }, [categories, extraCategories]);

  // Step 1: Event details + Venue Mode (Saved vs Manual Snapshot)
  const [venueSource, setVenueSource] = useState<'saved' | 'manual'>('saved');
  const [venueHallMapId, setVenueHallMapId] = useState<number | null>(null);
  const [venueSearch, setVenueSearch] = useState('');
  const [venueInfo, setVenueInfo] = useState<VenueFormValue>({ ...EMPTY_VENUE_FORM });
  const [eventForm, setEventForm] = useState({
    title: '',
    category_id: categories[0]?.id || 1,
    duration_minutes: 90,
    age_limit: 'مناسب بالای ۱۲ سال',
    base_price_toman: 350000,
    summary_html: '',
    description_html: '',
    pre_show_notice_html: '',
    rules: 'حضور ۳۰ دقیقه پیش از شروع برنامه الزامی است.',
    contact_info: '',
    is_featured: false,
    is_bestseller: false,
    is_recommended: false,
    is_special_offer: false,
  });
  const [summaryStyle, setSummaryStyle] = useState<RichTextStyle>({
    text_color: '#1e293b',
    bg_color: 'transparent',
    font_size: 15,
    font_family: 'Vazirmatn, sans-serif',
    line_height: 1.9,
    paragraph_gap: 10,
    text_align: 'right',
    display_mode: 'plain',
  });
  const [descriptionStyle, setDescriptionStyle] = useState<RichTextStyle>({
    text_color: '#334155',
    bg_color: 'transparent',
    font_size: 15,
    font_family: 'Vazirmatn, sans-serif',
    line_height: 1.95,
    paragraph_gap: 12,
    text_align: 'right',
    display_mode: 'plain',
  });
  const [preShowNoticeStyle, setPreShowNoticeStyle] = useState<RichTextStyle>({
    text_color: '#334155',
    bg_color: 'transparent',
    font_size: 13,
    font_family: 'Vazirmatn, sans-serif',
    line_height: 1.8,
    paragraph_gap: 8,
    text_align: 'right',
    display_mode: 'plain',
  });

  // Step 2: Sessions (NO per-session hall map — hall map is chosen ONCE at event level!)
  const [sessions, setSessions] = useState<WizardSessionDraft[]>([
    {
      uid: `sess_${Date.now()}`,
      title: 'سانس اول',
      session_date: defaultGreg,
      jalali_date: defaultJal,
      start_time: '20:00',
      end_time: '22:00',
      sale_type: 'seated',
      capacity: 120,
      price_toman: 350000,
      site_commission_percent: 5,
      sale_starts_date: '',
      sale_starts_jalali: '',
      sale_starts_time: '10:00',
      sale_starts_utc: '',
      sale_ends_date: '',
      sale_ends_jalali: '',
      sale_ends_time: '20:00',
      access_status: 'public',
      rep_access_enabled: true,
      online_sale_status: 'active',
      timer_enabled: false,
      allow_late_rep_sale: false,
      discount_enabled: false,
      discount_percent: 0,
      tags: [],
    },
  ]);

  // Step 3: Event-level Hall Map (selected ONCE for the entire event!)
  const [eventHallMapId, setEventHallMapId] = useState<number | null>(null);

  // Step 4: Event-level Pricing Rules & Permanent Seat Locks (Seat > Row > Section > Base)
  const [pricingRules, setPricingRules] = useState<EventPricingRules>({
    base_price_toman: 350000,
    section_prices: {},
    row_prices: {},
    seat_prices: {},
    permanent_locked_seats: [],
    permanent_lock_reasons: {},
  });

  // Step 5: Media & Optional Custom Ticket Template
  const [posterImage, setPosterImage] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [promoVideoUrl, setPromoVideoUrl] = useState('');
  const [createCustomTicketTemplate, setCreateCustomTicketTemplate] = useState(true);
  const [ticketPrimaryColor, setTicketPrimaryColor] = useState('#D97706');
  const [ticketAccentColor, setTicketAccentColor] = useState('#0F172A');

  const applySavedVenue = (hm: HallMapRecord) => {
    setVenueSource('saved');
    setVenueHallMapId(hm.id);
    if (!eventHallMapId || venueHallMapId === eventHallMapId) {
      setEventHallMapId(hm.id);
    }
    setVenueInfo({
      venue_name: hm.venue_name || hm.name || '',
      complex_name: hm.complex_name || '',
      province: hm.province || '',
      city: hm.city || 'تهران',
      district: hm.district || '',
      address: hm.address || '',
      postal_code: hm.postal_code || '',
      phone: hm.phone || '',
      venue_description: hm.venue_description || '',
      neshan_code: hm.neshan_code || '',
      neshan_url: hm.neshan_url || '',
      geo_lat: hm.geo_lat ?? null,
      geo_lng: hm.geo_lng ?? null,
    });
    if (!eventForm.contact_info && hm.phone) {
      setEventForm((prev) => ({ ...prev, contact_info: hm.phone || prev.contact_info }));
    }
  };

  useEffect(() => {
    Promise.all([
      apiRequest<{ maps: HallMapRecord[] }>('/api/admin/hall-maps?activeOnly=1'),
      apiRequest<{ items: { id: number; title: string; url: string }[] }>('/api/admin/media'),
    ])
      .then(([hmRes, mRes]) => {
        setHallMaps(hmRes.maps);
        setMediaLibrary(mRes.items);
        if (hmRes.maps.length > 0 && !eventHallMapId) {
          applySavedVenue(hmRes.maps[0]);
          setEventHallMapId(hmRes.maps[0].id);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const cleaned = customSlug.trim();
    if (!cleaned) {
      setSlugCheck({ checking: false, available: null, message: '' });
      return;
    }
    const clientErr = validateCustomSlugClient(cleaned);
    if (clientErr) {
      setSlugCheck({ checking: false, available: false, message: clientErr });
      return;
    }
    let active = true;
    setSlugCheck({ checking: true, available: null, message: 'در حال بررسی در دسترس بودن نشانی...' });
    const t = window.setTimeout(() => {
      apiRequest<{ available: boolean; reason?: string; slug?: string }>(
        `/api/admin/events/check-slug?slug=${encodeURIComponent(cleaned)}`
      )
        .then((res) => {
          if (!active) return;
          if (res.available) {
            setSlugCheck({ checking: false, available: true, message: 'این نشانی آزاد و قابل ثبت است.' });
          } else {
            setSlugCheck({
              checking: false,
              available: false,
              message: res.reason || 'این نشانی قبلاً استفاده شده یا رزروشده است.',
            });
          }
        })
        .catch((err: any) => {
          if (active) setSlugCheck({ checking: false, available: null, message: err?.message || '' });
        });
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [customSlug]);

  const filteredSavedVenues = useMemo(() => {
    const q = venueSearch.trim().toLowerCase();
    return hallMaps.filter((m) => {
      if (m.is_active === 0) return false;
      if (!q) return true;
      return (
        String(m.name || '').toLowerCase().includes(q) ||
        String(m.venue_name || '').toLowerCase().includes(q) ||
        String(m.complex_name || '').toLowerCase().includes(q) ||
        String(m.city || '').toLowerCase().includes(q) ||
        String(m.province || '').toLowerCase().includes(q)
      );
    });
  }, [hallMaps, venueSearch]);

  const hasAnySeatedSession = useMemo(() => sessions.some((s) => s.sale_type === 'seated'), [sessions]);
  const selectedHallMap = useMemo(
    () => hallMaps.find((m) => m.id === eventHallMapId) || null,
    [hallMaps, eventHallMapId]
  );

  const pricingPreviewRange = useMemo(() => {
    if (!hasAnySeatedSession || !selectedHallMap) {
      return { min: pricingRules.base_price_toman, max: pricingRules.base_price_toman, seatCount: 0 };
    }
    const vis = extractVisualHallData(selectedHallMap);
    if (vis.seats.length === 0) return { min: pricingRules.base_price_toman, max: pricingRules.base_price_toman, seatCount: 0 };
    const prices = vis.seats.map((s) => computeSeatPrice(s, pricingRules).price);
    return {
      min: Math.min(...prices),
      max: Math.max(...prices),
      seatCount: vis.seats.length,
    };
  }, [hasAnySeatedSession, selectedHallMap, pricingRules]);

  const saveDraftToServer = async (nextStep: number) => {
    try {
      const res = await apiRequest<{ id: number }>('/api/admin/event-drafts', {
        method: 'POST',
        body: JSON.stringify({
          id: draftId,
          title: eventForm.title || 'پیش‌نویس رویداد جدید',
          current_step: nextStep,
          payload: {
            eventForm,
            customSlug,
            showInSlider,
            sessions,
            eventHallMapId,
            pricingRules,
            posterImage,
            coverImage,
            galleryImages,
            promoVideoUrl,
          },
        }),
      });
      setDraftId(res.id);
      setDraftSavedAt(toPersianDigits(new Date().toLocaleTimeString('fa-IR')));
    } catch {
      // non-blocking auto-save
    }
  };

  const goToStep = async (target: 1 | 2 | 3 | 4 | 5 | 6) => {
    setError('');
    if (target > 1 && (!eventForm.title.trim() || !venueInfo.venue_name.trim() || !venueInfo.city.trim())) {
      setError('عنوان رویداد، نام سالن و شهر در مرحله ۱ الزامی هستند.');
      return;
    }
    if (target > 1 && customSlug.trim()) {
      const slugErr = validateCustomSlugClient(customSlug.trim());
      if (slugErr) {
        setError(slugErr);
        return;
      }
      if (slugCheck.available === false) {
        setError(slugCheck.message || 'نشانی اختصاصی انتخاب‌شده در دسترس نیست.');
        return;
      }
    }
    if (target > 2 && sessions.length === 0) {
      setError('حداقل یک سانس تعریف کنید.');
      return;
    }
    if (target > 3 && hasAnySeatedSession && !eventHallMapId) {
      setError('برای سانس‌های دارای انتخاب صندلی، انتخاب نقشه سالن در مرحله ۳ الزامی است.');
      return;
    }
    if (target === 4 && pricingRules.base_price_toman === 0 && eventForm.base_price_toman > 0) {
      setPricingRules((prev) => ({ ...prev, base_price_toman: eventForm.base_price_toman }));
    }
    setStep(target);
    await saveDraftToServer(target);
  };

  const addSession = () => {
    const last = sessions[sessions.length - 1];
    setSessions((prev) => [
      ...prev,
      {
        uid: `sess_${Date.now()}_${prev.length}`,
        title: `سانس ${formatNumberFa(prev.length + 1)}`,
        session_date: last?.session_date || defaultGreg,
        jalali_date: last?.jalali_date || defaultJal,
        start_time: last?.start_time || '21:00',
        end_time: last?.end_time || '23:00',
        sale_type: last?.sale_type || 'seated',
        capacity: last?.capacity || 120,
        price_toman: eventForm.base_price_toman || 350000,
        site_commission_percent: last?.site_commission_percent ?? 5,
        sale_starts_date: '',
        sale_starts_jalali: '',
        sale_starts_time: '10:00',
        sale_starts_utc: '',
        sale_ends_date: '',
        sale_ends_jalali: '',
        sale_ends_time: '20:00',
        access_status: last?.access_status || 'public',
        rep_access_enabled: last?.rep_access_enabled ?? true,
        online_sale_status: last?.online_sale_status || 'active',
        timer_enabled: last?.timer_enabled ?? false,
        allow_late_rep_sale: last?.allow_late_rep_sale ?? false,
        discount_enabled: false,
        discount_percent: 0,
        tags: [],
      },
    ]);
  };

  const duplicateSession = (idx: number) => {
    const src = sessions[idx];
    setSessions((prev) => [
      ...prev,
      {
        ...src,
        uid: `sess_${Date.now()}_copy`,
        title: `سانس ${src.jalali_date} ساعت ${src.start_time}`,
        tags: (src.tags || []).map((t) => ({ ...t })),
      },
    ]);
  };

  const handleQuickCreateCategory = async () => {
    const name = inlineCatName.trim();
    if (!name) return;
    setError('');
    setSavingInlineCat(true);
    try {
      const res = await apiRequest<{ ok: boolean; category?: Category }>('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      if (res.category) {
        setExtraCategories((prev) => [...prev, res.category!]);
        setEventForm((prev) => ({ ...prev, category_id: res.category!.id }));
        onCategoryCreated?.(res.category);
      }
      setInlineCatName('');
      setShowInlineCat(false);
    } catch (err: any) {
      setError(err?.message || 'خطا در ایجاد دسته‌بندی جدید');
    } finally {
      setSavingInlineCat(false);
    }
  };

  const updateSession = (uid: string, patch: Partial<WizardSessionDraft>) => {
    setSessions((prev) => prev.map((s) => (s.uid === uid ? { ...s, ...patch } : s)));
  };

  const removeSession = (uid: string) => {
    if (sessions.length <= 1) return;
    setSessions((prev) => prev.filter((s) => s.uid !== uid));
  };

  const handleUploadImage = async (file: File, target: 'poster' | 'cover' | 'gallery') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('title', file.name);
    fd.append('folder', 'events');
    try {
      const res = await apiRequest<{ url: string }>('/api/admin/media/upload', {
        method: 'POST',
        body: fd,
      });
      if (target === 'poster') {
        setPosterImage(res.url);
        extractPosterPalette(res.url).then((palette) => {
          if (palette) {
            setTicketPrimaryColor(palette.primary_color);
            setTicketAccentColor(palette.secondary_color);
          }
        });
      } else if (target === 'cover') setCoverImage(res.url);
      else setGalleryImages((prev) => [...prev, res.url]);
      const mRes = await apiRequest<{ items: { id: number; title: string; url: string }[] }>('/api/admin/media');
      setMediaLibrary(mRes.items);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCommit = async (publish: boolean) => {
    setError('');
    setSuccessMsg('');
    if (!eventForm.title.trim() || !venueInfo.venue_name.trim() || !venueInfo.city.trim()) {
      setError('عنوان رویداد، نام سالن و شهر الزامی هستند.');
      return;
    }
    if (customSlug.trim()) {
      const slugErr = validateCustomSlugClient(customSlug.trim());
      if (slugErr) {
        setError(slugErr);
        return;
      }
      if (slugCheck.available === false) {
        setError(slugCheck.message || 'نشانی اختصاصی انتخاب‌شده معتبر یا آزاد نیست.');
        return;
      }
    }
    if (hasAnySeatedSession && !eventHallMapId) {
      setError('برای سانس‌های صندلی‌دار انتخاب نقشه سالن الزامی است.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        draftId,
        publish,
        publishMode: publish ? 'publish' : 'draft',
        event: {
          ...eventForm,
          slug: customSlug.trim() || undefined,
          show_in_slider: showInSlider && Boolean(posterImage.trim() || coverImage.trim()),
          venue_source: venueSource,
          venue_hall_map_id: venueSource === 'saved' ? venueHallMapId : null,
          venue_name: venueInfo.venue_name.trim(),
          complex_name: venueInfo.complex_name.trim(),
          province: venueInfo.province.trim(),
          city: venueInfo.city.trim() || 'تهران',
          district: venueInfo.district.trim(),
          address: venueInfo.address.trim(),
          postal_code: venueInfo.postal_code.trim(),
          venue_phone: venueInfo.phone.trim(),
          venue_description: venueInfo.venue_description.trim(),
          neshan_code: venueInfo.neshan_code.trim(),
          neshan_url: venueInfo.neshan_url.trim(),
          geo_lat: venueInfo.geo_lat,
          geo_lng: venueInfo.geo_lng,
          summary_style: summaryStyle,
          description_style: descriptionStyle,
          pre_show_notice_style: preShowNoticeStyle,
          base_price_toman: pricingRules.base_price_toman || eventForm.base_price_toman,
          has_seat_map: hasAnySeatedSession,
          hall_map_id: hasAnySeatedSession ? eventHallMapId : null,
          poster_image: posterImage || coverImage,
          cover_image: coverImage || posterImage,
          gallery: galleryImages,
          gallery_images: galleryImages,
          promo_video_url: promoVideoUrl,
        },
        pricing: {
          base_price_toman: pricingRules.base_price_toman || eventForm.base_price_toman,
          section_prices: pricingRules.section_prices,
          row_prices: pricingRules.row_prices,
          seat_prices: pricingRules.seat_prices,
          permanent_locked_seats: pricingRules.permanent_locked_seats || [],
          permanent_lock_reasons: pricingRules.permanent_lock_reasons || {},
        },
        sessions: sessions.map((s) => {
          const saleStartsIso = s.sale_starts_utc
            ? s.sale_starts_utc
            : s.sale_starts_date
              ? tehranLocalToUtcIso(s.sale_starts_date, s.sale_starts_time || '00:00')
              : null;
          return {
            title: `سانس ${s.jalali_date} ساعت ${s.start_time}`,
            session_date: s.session_date,
            jalali_date: s.jalali_date,
            start_time: s.start_time,
            end_time: s.end_time,
            sale_type: s.sale_type,
            capacity: s.sale_type === 'seated' && selectedHallMap ? selectedHallMap.total_seats : s.capacity,
            price_toman: s.sale_type === 'capacity' ? s.price_toman : pricingRules.base_price_toman || eventForm.base_price_toman,
            site_commission_percent: s.site_commission_percent,
            sale_starts_at: saleStartsIso,
            sale_ends_at: s.sale_ends_date ? tehranLocalToUtcIso(s.sale_ends_date, s.sale_ends_time || '23:59') : null,
            access_status: s.access_status,
            rep_access_enabled: s.rep_access_enabled,
            online_sale_status: s.online_sale_status,
            timer_enabled: s.timer_enabled || (s.online_sale_status === 'scheduled' && Boolean(saleStartsIso)),
            allow_late_rep_sale: s.allow_late_rep_sale,
            discount_enabled: s.discount_enabled && Number(s.discount_percent || 0) > 0,
            discount_percent: s.discount_enabled ? Math.min(100, Math.max(0, Number(s.discount_percent || 0))) : 0,
            tags: (s.tags || []).map((t, i) => ({ label: t.label.trim(), color: t.color || 'violet', sort_order: i })).filter((t) => t.label),
          };
        }),
        ticketTemplate: createCustomTicketTemplate
          ? {
              enabled: true,
              name: `قالب اختصاصی ${eventForm.title.trim()}`,
              primary_color: ticketPrimaryColor,
              secondary_color: ticketAccentColor,
              accent_color: '#10B981',
              bg_color: '#FFFFFF',
              text_color: '#0F172A',
              layout_style: 'modern',
              show_poster: 1,
              show_logo: 1,
              header_note: 'بلیت رسمی و معتبر سامانه تیکاما',
              footer_note: eventForm.rules || 'ارائه QR Code هنگام ورود الزامی است.',
            }
          : null,
      };

      const res = await apiRequest<{ ok: boolean; eventId: number; slug: string }>('/api/admin/events/wizard-commit', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setSuccessMsg(
        publish
          ? `رویداد با موفقیت منتشر شد! نشانی اختصاصی: /shows/${res.slug}`
          : 'رویداد به‌عنوان پیش‌نویس در دیتابیس ذخیره شد.'
      );
      window.setTimeout(() => onDone(), 900);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
      {/* Header + 6-Step Progress Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-500" />
            ویزارد ۶ مرحله‌ای ایجاد رویداد حرفه‌ای
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            انتخاب نقشه سالن یک‌بار در سطح رویداد · قیمت‌گذاری مستقل از نقشه سالن · ذخیره خودکار پیش‌نویس
            {draftSavedAt && <span className="text-emerald-600 dark:text-emerald-400 mr-2">· آخرین ذخیره: {draftSavedAt}</span>}
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          انصراف و بازگشت
        </button>
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
        {STEPS.map((st) => {
          const active = step === st.num;
          const completed = step > st.num;
          return (
            <button
              key={st.num}
              type="button"
              onClick={() => goToStep(st.num as any)}
              className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-right transition-all ${
                active
                  ? 'bg-amber-500 text-slate-950 border-amber-500 font-extrabold'
                  : completed
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400 font-bold'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${
                  active
                    ? 'bg-slate-950 text-amber-400'
                    : completed
                      ? 'bg-emerald-500 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {completed ? <Check className="w-3.5 h-3.5" /> : formatNumberFa(st.num)}
              </span>
              <span className="text-xs truncate">{st.title}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {successMsg}
        </div>
      )}

      {/* STEP 1: Event Metadata + Venue Selection (Saved Venue or Manual Entry) */}
      {step === 1 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان رویداد *</label>
              <input
                value={eventForm.title}
                onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}
                placeholder="مثلاً: نمایش «ملاقات» یا کنسرت ارکستر ملی"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">دسته‌بندی (ژانر) *</label>
                <button
                  type="button"
                  onClick={() => setShowInlineCat((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#3B6BFF] hover:underline cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  {showInlineCat ? 'بستن' : 'ایجاد دسته جدید'}
                </button>
              </div>
              <select
                value={eventForm.category_id}
                onChange={(e) => setEventForm({ ...eventForm, category_id: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              >
                {mergedCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {showInlineCat && (
                <div className="mt-2 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={inlineCatName}
                    onChange={(e) => setInlineCatName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleQuickCreateCategory();
                      }
                    }}
                    placeholder="نام دسته جدید (مثلاً: نمایشنامه خوانی)..."
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                  <button
                    type="button"
                    disabled={savingInlineCat || !inlineCatName.trim()}
                    onClick={handleQuickCreateCategory}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {savingInlineCat ? '...' : 'ثبت'}
                  </button>
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">قیمت پایه پیش‌فرض (تومان)</label>
              <input
                type="number"
                min={0}
                step={10000}
                value={eventForm.base_price_toman}
                onChange={(e) => {
                  const v = Math.max(0, Number(e.target.value));
                  setEventForm({ ...eventForm, base_price_toman: v });
                  setPricingRules((prev) => ({ ...prev, base_price_toman: v }));
                }}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">مدت اجرا (دقیقه) / رده سنی</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={10}
                  value={eventForm.duration_minutes}
                  onChange={(e) => setEventForm({ ...eventForm, duration_minutes: Number(e.target.value) })}
                  className="w-24 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm tabular-nums"
                />
                <input
                  value={eventForm.age_limit}
                  onChange={(e) => setEventForm({ ...eventForm, age_limit: e.target.value })}
                  className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">اطلاعات تماس پشتیبانی رویداد</label>
              <input
                value={eventForm.contact_info}
                onChange={(e) => setEventForm({ ...eventForm, contact_info: e.target.value })}
                placeholder="021-88901234"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                آدرس اختصاصی رویداد (اختیاری)
              </label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div
                  dir="ltr"
                  className="flex-1 flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 overflow-hidden focus-within:border-[#3B6BFF]"
                >
                  <span className="px-3 py-2.5 bg-slate-100 dark:bg-white/5 border-r border-slate-200 dark:border-slate-700 text-xs font-data font-bold text-slate-500 select-none shrink-0">
                    /shows/
                  </span>
                  <input
                    dir="ltr"
                    value={customSlug}
                    onChange={(e) => setCustomSlug(normalizeCustomSlugClient(e.target.value))}
                    placeholder="my-concert-2026"
                    className="flex-1 px-3 py-2 bg-transparent text-sm font-data text-slate-900 dark:text-white focus:outline-none min-w-0"
                  />
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  خالی = ساخت خودکار از عنوان رویداد
                </span>
              </div>
              {customSlug.trim() && slugCheck.message && (
                <div
                  className={`mt-1 text-[11px] font-bold ${
                    slugCheck.checking
                      ? 'text-slate-500'
                      : slugCheck.available
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {slugCheck.message}
                </div>
              )}
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">قوانین و نکات حضور در رویداد</label>
              <input
                value={eventForm.rules}
                onChange={(e) => setEventForm({ ...eventForm, rules: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          {/* Venue Mode Selector: Saved Venue vs Manual Entry */}
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#0B0D14] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#3B6BFF]" />
                  تعیین محل اجرا و سالن رویداد (Snapshot اختصاصی رویداد)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  اطلاعات محل اجرا در لحظه ثبت روی خود رویداد فریز می‌شود تا تغییرات بعدی فهرست سالن‌ها روی رویداد و بلیت‌ها اثر نگذارد.
                </p>
              </div>
              <div className="flex items-center gap-1.5 bg-white dark:bg-[#121524] p-1 rounded-xl border border-slate-200 dark:border-white/10 text-xs">
                <button
                  type="button"
                  onClick={() => setVenueSource('saved')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                    venueSource === 'saved'
                      ? 'bg-[#3B6BFF] text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  انتخاب از سالن‌های ثبت‌شده
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVenueSource('manual');
                    setVenueHallMapId(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                    venueSource === 'manual'
                      ? 'bg-[#3B6BFF] text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  ثبت دستی محل اجرا
                </button>
              </div>
            </div>

            {venueSource === 'saved' && (
              <div className="space-y-3">
                <div className="relative max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={venueSearch}
                    onChange={(e) => setVenueSearch(e.target.value)}
                    placeholder="جست‌وجوی سالن ثبت‌شده (نام، مجموعه، استان، شهر)..."
                    className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121524] text-xs"
                  />
                </div>
                {filteredSavedVenues.length === 0 ? (
                  <div className="p-3 rounded-xl border border-dashed border-slate-300 dark:border-white/15 text-xs text-slate-500">
                    سالن فعالی با این مشخصات یافت نشد. می‌توانید از گزینه «ثبت دستی محل اجرا» استفاده کنید.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-52 overflow-y-auto pl-1">
                    {filteredSavedVenues.map((hm) => {
                      const picked = venueHallMapId === hm.id;
                      return (
                        <button
                          key={hm.id}
                          type="button"
                          onClick={() => applySavedVenue(hm)}
                          className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                            picked
                              ? 'border-[#3B6BFF] bg-[#3B6BFF]/10 ring-2 ring-[#3B6BFF]/25'
                              : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#121524] hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-extrabold text-xs text-slate-900 dark:text-white truncate">{hm.venue_name || hm.name}</div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {[hm.complex_name, hm.province, hm.city].filter(Boolean).join(' · ') || hm.city}
                              </div>
                            </div>
                            {picked && <CheckCircle2 className="w-4 h-4 text-[#3B6BFF] shrink-0" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <AdminVenueFormFields
              value={venueInfo}
              onChange={setVenueInfo}
              compact
              title={venueSource === 'saved' ? 'جزئیات محل اجرا (تکمیل‌شده از سالن منتخب — قابل سفارشی‌سازی برای این رویداد)' : 'ورود دستی اطلاعات محل اجرا (بدون افزودن به فهرست سالن‌ها)'}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-3">
            <RichTextEditor
              label="خلاصه کوتاه رویداد"
              helperText="متن معرفی کوتاه رویداد با امکان خط جدید، رنگ، اندازه، ترازبندی و پیش‌نمایش زنده."
              value={eventForm.summary_html}
              onChange={(html) => setEventForm((prev) => ({ ...prev, summary_html: html }))}
              styleConfig={summaryStyle}
              onStyleChange={setSummaryStyle}
              showStyleControls
              minHeight={130}
              token={getAuthToken() || undefined}
            />
          </div>
          <div className="md:col-span-3">
            <RichTextEditor
              label="توضیحات کامل رویداد"
              helperText="معرفی کامل، جزئیات برنامه، لیست نکات، تصاویر و تنظیمات ظاهری مستقل بدون نیاز به کدنویسی."
              value={eventForm.description_html}
              onChange={(html) => setEventForm((prev) => ({ ...prev, description_html: html }))}
              styleConfig={descriptionStyle}
              onStyleChange={setDescriptionStyle}
              showStyleControls
              minHeight={220}
              token={getAuthToken() || undefined}
            />
          </div>
          <div className="md:col-span-3 flex flex-wrap gap-4 pt-1">
            {[
              ['is_featured', 'نمایش در بخش ویژه'],
              ['is_recommended', 'پیشنهاد تیکاما'],
              ['is_special_offer', 'پیشنهاد شگفت‌انگیز'],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={(eventForm as any)[key]}
                  onChange={(e) => setEventForm({ ...eventForm, [key]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>
          </div>
        </div>
      )}

      {/* STEP 2: Sessions */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">
              سانس‌های اجرا را تعریف کنید. در مرحله بعدی نقشه سالن به‌صورت یکپارچه به تمام سانس‌های صندلی‌دار متصل می‌شود (با وضعیت صندلی مستقل برای هر سانس).
            </p>
            <button
              type="button"
              onClick={addSession}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              افزودن سانس جدید
            </button>
          </div>

          <div className="space-y-4">
            {sessions.map((s, idx) => (
              <div
                key={s.uid}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-amber-600 dark:text-amber-400">
                    سانس #{formatNumberFa(idx + 1)}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => duplicateSession(idx)}
                      className="text-xs text-sky-600 dark:text-sky-400 flex items-center gap-1 font-bold"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      کپی سانس
                    </button>
                    {sessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeSession(s.uid)}
                        className="text-xs text-rose-500 flex items-center gap-1 font-bold"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        حذف
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">نوع فروش بلیت</label>
                    <select
                      value={s.sale_type}
                      onChange={(e) => updateSession(s.uid, { sale_type: e.target.value as 'seated' | 'capacity' })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                    >
                      <option value="seated">با انتخاب صندلی (متصل به نقشه سالن رویداد)</option>
                      <option value="capacity">ظرفیت‌آزاد (بدون صندلی)</option>
                    </select>
                  </div>
                  {s.sale_type === 'capacity' && (
                    <>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">ظرفیت کل بلیت</label>
                        <input
                          type="number"
                          min={1}
                          value={s.capacity}
                          onChange={(e) => updateSession(s.uid, { capacity: Math.max(1, Number(e.target.value)) })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">قیمت بلیت (تومان)</label>
                        <input
                          type="number"
                          min={0}
                          step={10000}
                          value={s.price_toman}
                          onChange={(e) => updateSession(s.uid, { price_toman: Math.max(0, Number(e.target.value)) })}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold tabular-nums"
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">کارمزد سایت (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={s.site_commission_percent}
                      onChange={(e) => updateSession(s.uid, { site_commission_percent: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <JalaliDateTimePicker
                    label="تاریخ و ساعت اجرای سانس *"
                    gregorianDate={s.session_date}
                    jalaliDate={s.jalali_date}
                    time={s.start_time}
                    onChange={({ gregorianDate, jalaliDate, time }) =>
                      updateSession(s.uid, { session_date: gregorianDate, jalali_date: jalaliDate, start_time: time })
                    }
                  />
                  <JalaliDateTimePicker
                    label="زمان شروع فروش اینترنتی (شمسی — اختیاری)"
                    gregorianDate={s.sale_starts_date}
                    jalaliDate={s.sale_starts_jalali}
                    time={s.sale_starts_time}
                    optional
                    onChange={({ gregorianDate, jalaliDate, time, utcIso }) =>
                      updateSession(s.uid, {
                        sale_starts_date: gregorianDate,
                        sale_starts_jalali: jalaliDate,
                        sale_starts_time: time,
                        sale_starts_utc: utcIso,
                        online_sale_status: gregorianDate ? 'scheduled' : 'active',
                        timer_enabled: Boolean(gregorianDate),
                      })
                    }
                  />
                  <JalaliDateTimePicker
                    label="زمان پایان فروش اینترنتی (شمسی — اختیاری)"
                    gregorianDate={s.sale_ends_date}
                    jalaliDate={s.sale_ends_jalali}
                    time={s.sale_ends_time || '23:59'}
                    optional
                    onChange={({ gregorianDate, jalaliDate, time }) =>
                      updateSession(s.uid, {
                        sale_ends_date: gregorianDate,
                        sale_ends_jalali: jalaliDate,
                        sale_ends_time: time,
                      })
                    }
                  />
                </div>

                {/* Independent 3-Axis Session Controls */}
                <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">۱. نوع انتشار و دسترسی سانس</label>
                      <select
                        value={s.access_status}
                        onChange={(e) => {
                          const val = e.target.value as 'draft' | 'reps_only' | 'public';
                          updateSession(s.uid, {
                            access_status: val,
                            rep_access_enabled: val === 'reps_only' ? true : s.rep_access_enabled,
                          });
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold"
                      >
                        <option value="public">عمومی (سایت و نمایندگان فروش)</option>
                        <option value="reps_only">اختصاصی نمایندگان (مخفی از سایت عمومی)</option>
                        <option value="draft">پیش‌نویس (مخفی تا زمان انتشار)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">۳. وضعیت فروش اینترنتی (عمومی)</label>
                      <select
                        value={s.online_sale_status}
                        onChange={(e) => {
                          const val = e.target.value as 'disabled' | 'scheduled' | 'active' | 'paused';
                          updateSession(s.uid, {
                            online_sale_status: val,
                            timer_enabled: val === 'scheduled',
                          });
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold"
                      >
                        <option value="active">فروش اینترنتی فعال (فوری)</option>
                        <option value="scheduled">زمان‌بندی‌شده (دارای شمارش معکوس)</option>
                        <option value="paused">توقف موقت فروش اینترنتی</option>
                        <option value="disabled">فروش اینترنتی غیرفعال</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-5 pt-1">
                    <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={s.rep_access_enabled}
                        onChange={(e) => updateSession(s.uid, { rep_access_enabled: e.target.checked })}
                      />
                      ۲. دسترسی فروش / صدور بلیت برای نماینده فعال باشد (مستقل از شمارش معکوس سایت)
                    </label>
                    <label className="flex items-center gap-2 font-semibold text-slate-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={s.allow_late_rep_sale}
                        onChange={(e) => updateSession(s.uid, { allow_late_rep_sale: e.target.checked })}
                      />
                      مجوز صدور نماینده پس از مهلت ۲۰ دقیقه
                    </label>
                  </div>
                </div>

                {/* Permanent Per-Session Discount */}
                <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(s.discount_enabled)}
                      onChange={(e) =>
                        updateSession(s.uid, {
                          discount_enabled: e.target.checked,
                          discount_percent: e.target.checked && !s.discount_percent ? 10 : s.discount_percent,
                        })
                      }
                    />
                    تخفیف دائمی و اختصاصی برای این سانس
                  </label>
                  {s.discount_enabled && (
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] font-semibold text-slate-500">درصد تخفیف:</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={s.discount_percent || 0}
                        onChange={(e) =>
                          updateSession(s.uid, {
                            discount_percent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-data tabular-nums text-center"
                      />
                      <span className="font-bold text-[var(--tikama-primary)]">٪</span>
                      <button
                        type="button"
                        onClick={() => updateSession(s.uid, { discount_enabled: false, discount_percent: 0 })}
                        className="text-[11px] text-rose-500 hover:underline cursor-pointer"
                      >
                        حذف تخفیف
                      </button>
                    </div>
                  )}
                </div>

                {/* Independent Unlimited Session Tags */}
                <SessionTagsEditor
                  tags={s.tags || []}
                  onChange={(nextTags) => updateSession(s.uid, { tags: nextTags })}
                  compact
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* STEP 3: Single Event-Level Hall Map Selection */}
      {step === 3 && (
        <div className="space-y-4">
          {!hasAnySeatedSession ? (
            <div className="p-8 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <Layers className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                همه سانس‌های این رویداد به‌صورت «ظرفیت‌آزاد» تعریف شده‌اند
              </h3>
              <p className="text-xs text-slate-500">
                نیازی به انتخاب نقشه سالن نیست؛ می‌توانید مستقیم به مرحله بعدی بروید.
              </p>
            </div>
          ) : (
            <>
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300">
                نقشه سالن فقط <strong>یک‌بار در سطح رویداد</strong> انتخاب می‌شود و به‌طور خودکار به تمام سانس‌های صندلی‌دار این رویداد متصل می‌گردد. هر سانس وضعیت صندلی‌های مستقل خود را دارد و قیمت‌گذاری این رویداد کاملاً مستقل از سایر رویدادهای همین سالن است.
              </div>

              {hallMaps.length === 0 ? (
                <div className="p-8 rounded-2xl border border-rose-500/30 bg-rose-500/5 text-center text-sm text-rose-600 dark:text-rose-400">
                  هنوز هیچ نقشه سالنی طراحی نشده است! ابتدا از منوی «نقشه سالن‌ها» یک نقشه بسازید.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {hallMaps.filter((hm) => hm.is_active !== 0 || hm.id === eventHallMapId).map((hm) => {
                    const selected = eventHallMapId === hm.id;
                    return (
                      <button
                        key={hm.id}
                        type="button"
                        onClick={() => {
                          setEventHallMapId(hm.id);
                          if (!venueInfo.venue_name && hm.venue_name) {
                            applySavedVenue(hm);
                          }
                        }}
                        className={`p-4 rounded-2xl border text-right transition-all ${
                          selected
                            ? 'border-amber-500 bg-amber-500/10 ring-2 ring-amber-500/25'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-extrabold text-sm text-slate-900 dark:text-white">{hm.name}</div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {hm.venue_name || 'سالن'} · {hm.city}
                            </div>
                          </div>
                          {selected && <CheckCircle2 className="w-5 h-5 text-amber-500 shrink-0" />}
                        </div>
                        <div className="mt-3 pt-2.5 border-t border-slate-200/60 dark:border-slate-800 flex items-center justify-between text-xs">
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {formatNumberFa(hm.total_seats)} صندلی واقعی
                          </span>
                          <span className="text-slate-500 tabular-nums">نسخه {formatNumberFa(hm.version)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* STEP 4: Visual Seat Pricing (Event-level, independent of hall map) */}
      {step === 4 && (
        <div className="space-y-4">
          {hasAnySeatedSession && selectedHallMap ? (
            <SeatPricingVisualEditor hallMap={selectedHallMap} rules={pricingRules} onChange={setPricingRules} />
          ) : (
            <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <h4 className="font-bold text-sm text-slate-900 dark:text-white">قیمت‌گذاری بلیت‌های ظرفیت‌آزاد</h4>
              <p className="text-xs text-slate-500">
                قیمت هر سانس ظرفیت‌آزاد در مرحله ۲ تنظیم شده است. در اینجا می‌توانید قیمت پایه پیش‌فرض رویداد را نیز تعیین کنید:
              </p>
              <input
                type="number"
                min={0}
                step={10000}
                value={pricingRules.base_price_toman}
                onChange={(e) => setPricingRules({ ...pricingRules, base_price_toman: Math.max(0, Number(e.target.value)) })}
                className="w-64 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold tabular-nums text-sm"
              />
            </div>
          )}
        </div>
      )}

      {/* STEP 5: Gallery, Media & Ticket Style */}
      {step === 5 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Poster Upload */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">پوستر اصلی رویداد (عمودی / نمایش در کارت و بلیت)</span>
                <label className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold cursor-pointer flex items-center gap-1">
                  <Upload className="w-3.5 h-3.5" />
                  آپلود پوستر
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleUploadImage(e.target.files[0], 'poster')}
                  />
                </label>
              </div>
              <input
                value={posterImage}
                onChange={(e) => setPosterImage(e.target.value)}
                placeholder="/uploads/... یا آدرس تصویر"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
              {posterImage && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900/60 p-2 inline-flex">
                  <img src={posterImage} alt="پوستر" className="max-h-56 w-auto max-w-full object-contain rounded-lg" />
                </div>
              )}
            </div>

            {/* Cover Upload */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">تصویر کاور عریض (صفحه اختصاصی)</span>
                <label className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold cursor-pointer flex items-center gap-1">
                  <Upload className="w-3.5 h-3.5" />
                  آپلود کاور
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleUploadImage(e.target.files[0], 'cover')}
                  />
                </label>
              </div>
              <input
                value={coverImage}
                onChange={(e) => setCoverImage(e.target.value)}
                placeholder="/uploads/... یا آدرس تصویر"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
              {coverImage && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900/60 p-2">
                  <img src={normalizeMediaUrl(coverImage)} alt="کاور" className="max-h-44 w-full object-contain rounded-lg" />
                </div>
              )}
            </div>
          </div>

          {(posterImage.trim() || coverImage.trim()) && (
            <div className="p-4 rounded-2xl bg-[#3B6BFF]/5 border border-[#3B6BFF]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="flex items-center gap-2.5 text-xs font-extrabold text-slate-900 dark:text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInSlider}
                  onChange={(e) => setShowInSlider(e.target.checked)}
                />
                <span>نمایش در اسلایدر صفحه اصلی</span>
              </label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                در صورت فعال‌سازی، بنر این رویداد به‌صورت خودکار در اسلایدر بالای صفحه اصلی با لینک اختصاصی منتشر می‌شود.
              </span>
            </div>
          )}

          {/* Gallery + Promo Video */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-amber-500" />
                گالری تصاویر ({formatNumberFa(galleryImages.length)}) و ویدیو معرفی
              </span>
              <label className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" />
                افزودن به گالری
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && handleUploadImage(e.target.files[0], 'gallery')}
                />
              </label>
            </div>
            {galleryImages.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {galleryImages.map((img, i) => (
                  <div key={`${img}_${i}`} className="relative group">
                    <img src={img} alt="" className="w-20 h-20 object-cover rounded-xl border border-slate-200 dark:border-slate-700" />
                    <button
                      type="button"
                      onClick={() => setGalleryImages((prev) => prev.filter((_, idx) => idx !== i))}
                      className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-rose-500 text-white text-xs flex items-center justify-center"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <input
              value={promoVideoUrl}
              onChange={(e) => setPromoVideoUrl(e.target.value)}
              placeholder="لینک ویدیو معرفی / تیزر (اختیاری)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
          </div>

          {/* Media Library quick picker */}
          {mediaLibrary.length > 0 && (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-xs font-bold text-slate-600 dark:text-slate-400">انتخاب سریع از کتابخانه رسانه:</div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {mediaLibrary.slice(0, 12).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (!posterImage) setPosterImage(m.url);
                      else if (!coverImage) setCoverImage(m.url);
                      else setGalleryImages((prev) => [...prev, m.url]);
                    }}
                    className="shrink-0 w-16 h-16 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 hover:border-amber-500"
                    title={m.title}
                  >
                    <img src={m.url} alt={m.title} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Per-Event Pre-Show Notice («پیش از اجرا بخوانید») on Ticket & PDF */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <RichTextEditor
              label="بخش «پیش از اجرا بخوانید» (اختصاصی روی بلیت و PDF)"
              helperText="متن راهنمای پیش از اجرا (پاراگراف، رنگ، اندازه فونت و فاصله خطوط). اگر خالی رها شود، این بخش روی بلیت نمایش داده نمی‌شود."
              value={eventForm.pre_show_notice_html}
              onChange={(html) => setEventForm((prev) => ({ ...prev, pre_show_notice_html: html }))}
              styleConfig={preShowNoticeStyle}
              onStyleChange={setPreShowNoticeStyle}
              showStyleControls
              minHeight={130}
              token={getAuthToken() || undefined}
            />
          </div>

          {/* Quick Custom Ticket Template + Poster Color Sync + Live Fixed-Layout Preview */}
          <div className="p-4 rounded-2xl bg-amber-500/5 border border-amber-500/30 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createCustomTicketTemplate}
                  onChange={(e) => setCreateCustomTicketTemplate(e.target.checked)}
                />
                ساخت خودکار قالب بلیت اختصاصی هماهنگ با پوستر این رویداد
              </label>
              {(posterImage || coverImage) && createCustomTicketTemplate && (
                <button
                  type="button"
                  onClick={async () => {
                    const pal = await extractPosterPalette(posterImage || coverImage);
                    if (pal) {
                      setTicketPrimaryColor(pal.primary_color);
                      setTicketAccentColor(pal.secondary_color);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-bold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>هماهنگ‌سازی رنگ با پوستر</span>
                </button>
              )}
            </div>
            {createCustomTicketTemplate && (
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2">
                  رنگ اصلی بلیت:
                  <input type="color" value={ticketPrimaryColor} onChange={(e) => setTicketPrimaryColor(e.target.value)} className="w-7 h-7 rounded cursor-pointer" />
                </label>
                <label className="flex items-center gap-2">
                  رنگ تیترها:
                  <input type="color" value={ticketAccentColor} onChange={(e) => setTicketAccentColor(e.target.value)} className="w-7 h-7 rounded cursor-pointer" />
                </label>
              </div>
            )}

            <div className="space-y-2 pt-2 border-t border-amber-500/20">
              <div className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                پیش‌نمایش زنده بلیت اختصاصی این رویداد (مطابق نسخه موبایل، دسکتاپ و PDF):
              </div>
              <div className="max-w-[780px] mx-auto">
                <OfficialTicketCard
                  isPreview
                  templateOverride={
                    createCustomTicketTemplate
                      ? {
                          primary_color: ticketPrimaryColor,
                          secondary_color: ticketAccentColor,
                          show_poster: 1,
                          show_logo: 1,
                        }
                      : undefined
                  }
                  preShowNoticeHtmlOverride={eventForm.pre_show_notice_html}
                  preShowNoticeStyleOverride={preShowNoticeStyle}
                  ticket={
                    {
                      id: 0,
                      ticket_number: '48291053',
                      ticket_code: '48291053',
                      qr_token: 'TKM8.48291053.PREVIEW0000.0000000000000000',
                      order_id: 0,
                      event_id: 0,
                      event_title: eventForm.title || 'عنوان نمایش / رویداد جدید',
                      poster_image: posterImage || coverImage,
                      cover_image: coverImage || posterImage,
                      venue_name: venueInfo.venue_name || selectedHallMap?.venue_name || 'نام سالن اجرا',
                      complex_name: venueInfo.complex_name,
                      province: venueInfo.province,
                      city: venueInfo.city || 'تهران',
                      district: venueInfo.district,
                      address: venueInfo.address || venueInfo.venue_name || 'نشانی کامل سالن اجرا',
                      venue_phone: venueInfo.phone,
                      session_id: 0,
                      session_title: sessions[0] ? `${sessions[0].jalali_date} · ساعت ${sessions[0].start_time}` : 'سانس اول',
                      session_date: sessions[0]?.session_date || '2027-01-16',
                      jalali_date: sessions[0]?.jalali_date || defaultJal,
                      start_time: sessions[0]?.start_time || '20:00',
                      seat_label: hasAnySeatedSession ? 'الف-12' : 'پذیرش آزاد',
                      section_name: hasAnySeatedSession ? 'همکف اصلی' : 'ورودی آزاد',
                      row_label: hasAnySeatedSession ? 'الف' : '',
                      seat_number: hasAnySeatedSession ? '12' : '',
                      sale_type: hasAnySeatedSession ? 'seated' : 'capacity',
                      buyer_name: 'خریدار نمونه تیکاما',
                      buyer_mobile: '09120000000',
                      price_toman: pricingRules.base_price_toman || eventForm.base_price_toman || 350000,
                      status: 'valid',
                      used_at: null,
                    } as IssuedTicket
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 6: Final Review & Publish */}
      {step === 6 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="font-extrabold text-slate-900 dark:text-white text-sm">{eventForm.title}</div>
              <div className="text-slate-500">
                سالن: {venueInfo.venue_name || '—'}
                {venueInfo.complex_name ? ` (${venueInfo.complex_name})` : ''} · شهر: {venueInfo.city}
              </div>
              <div className="text-slate-500">
                مدت اجرا: {formatNumberFa(eventForm.duration_minutes)} دقیقه · {eventForm.age_limit}
              </div>
              <div className="text-slate-500">
                نقشه سالن: {selectedHallMap ? `${selectedHallMap.name} (${formatNumberFa(selectedHallMap.total_seats)} صندلی)` : 'ظرفیت‌آزاد'}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="font-extrabold text-slate-900 dark:text-white text-sm">
                سانس‌ها ({formatNumberFa(sessions.length)} سانس)
              </div>
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {sessions.map((s, idx) => (
                  <div key={s.uid} className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                    <span className="tabular-nums font-bold">
                      سانس {formatNumberFa(idx + 1)} · {toPersianDigits(s.jalali_date)} · ساعت {toPersianDigits(s.start_time)}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {(s.tags || []).length > 0 ? (s.tags || []).map((t) => t.label).join('، ') : s.sale_type === 'seated' ? 'انتخاب صندلی' : 'ظرفیت آزاد'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="font-extrabold text-slate-900 dark:text-white text-sm">خلاصه قیمت‌گذاری اختصاصی</div>
              <div className="text-slate-600 dark:text-slate-300 tabular-nums">
                حداقل قیمت: <strong className="text-emerald-600 dark:text-emerald-400">{formatToman(pricingPreviewRange.min)}</strong>
              </div>
              <div className="text-slate-600 dark:text-slate-300 tabular-nums">
                حداکثر قیمت: <strong className="text-amber-600 dark:text-amber-400">{formatToman(pricingPreviewRange.max)}</strong>
              </div>
              {(pricingRules.permanent_locked_seats?.length || 0) > 0 && (
                <div className="text-zinc-900 dark:text-zinc-200 font-bold tabular-nums">
                  صندلی‌های قفل دائمی (مشکی): {formatNumberFa(pricingRules.permanent_locked_seats!.length)} صندلی
                </div>
              )}
              <div className="text-slate-500 text-[11px]">
                بازه قیمت صرفاً در صفحه خرید و انتخاب صندلی (/shows/slug) نمایش داده می‌شود و روی کارت‌های صفحه اصلی نمایش داده نخواهد شد.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleCommit(false)}
              className="px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              ذخیره به‌عنوان پیش‌نویس
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleCommit(true)}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'در حال ثبت در دیتابیس...' : 'انتشار نهایی رویداد'}
            </button>
          </div>
        </div>
      )}

      {/* Navigation Footer */}
      <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          disabled={step === 1}
          onClick={() => goToStep((step - 1) as any)}
          className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-40 text-xs font-bold flex items-center gap-1"
        >
          <ChevronRight className="w-4 h-4" />
          مرحله قبل
        </button>

        {step < 6 && (
          <button
            type="button"
            onClick={() => goToStep((step + 1) as any)}
            className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold flex items-center gap-1"
          >
            مرحله بعد
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
