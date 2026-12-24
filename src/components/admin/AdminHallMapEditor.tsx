import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlignHorizontalJustifyCenter,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Ban,
  CheckCircle2,
  CheckSquare,
  Copy,
  Eye,
  GitBranch,
  Grid,
  Hand,
  Layers,
  Link2,
  MapPin,
  Maximize2,
  MousePointer2,
  Move,
  Navigation,
  Plus,
  Power,
  RotateCw,
  Save,
  Search,
  SplitSquareHorizontal,
  SplitSquareVertical,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiRequest, formatNumberFa, resolveSafeNeshanUrl } from '../../lib/api';
import type {
  HallMapAisle,
  HallMapRecord,
  HallMapRow,
  HallMapSeat,
  HallMapSection,
} from '../../types/tikama';
import { AdminVenueFormFields, EMPTY_VENUE_FORM, type VenueFormValue } from './AdminVenueFormFields';

const ZONE_LABELS: Record<HallMapSection['zone_type'], string> = {
  standard: 'عادی',
  vip: 'ویژه (VIP)',
  guest: 'مهمان',
  balcony: 'بالکن',
};

const PRESET_COLORS = ['#10B981', '#D97706', '#2563EB', '#7C3AED', '#EC4899', '#0891B2', '#475569'];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function legacyRowLabel(startLabel: string, offset: number): string {
  const code = (startLabel || 'A').toUpperCase().charCodeAt(0);
  if (code >= 65 && code <= 90) {
    return String.fromCharCode(65 + ((code - 65 + offset) % 26));
  }
  return `R${offset + 1}`;
}

function hydrateLegacyMap(
  sections: HallMapSection[],
  disabledSeats: string[]
): { rows: HallMapRow[]; seats: HallMapSeat[] } {
  const rows: HallMapRow[] = [];
  const seats: HallMapSeat[] = [];
  const disabledSet = new Set(disabledSeats);

  sections.forEach((sec, secIdx) => {
    const rowCount = Math.max(1, Number(sec.rows || 1));
    const colCount = Math.max(1, Number(sec.cols || 1));
    const rowGap = Number(sec.row_gap || 40);
    const seatGap = Number(sec.seat_gap || 36);
    const baseX = Number(sec.x || 120);
    const baseY = Number(sec.y || 120);

    for (let r = 0; r < rowCount; r++) {
      const rName = legacyRowLabel(sec.start_row_label || 'A', r);
      const rowId = `row_${sec.id}_${r}`;
      const rowY = baseY + r * rowGap;
      rows.push({
        id: rowId,
        section_id: sec.id,
        name: rName,
        x: baseX,
        y: rowY,
        rotation: 0,
        seat_gap: seatGap,
        seat_size: 28,
        is_active: true,
        sort_order: secIdx * 100 + r,
      });

      for (let c = 1; c <= colCount; c++) {
        const seatNum = sec.numbering_mode === 'reverse' ? colCount - c + 1 : c;
        const aisleShift = sec.aisle_after_col && c > sec.aisle_after_col ? 26 : 0;
        const seatCode = `${rName}-${seatNum}`;
        seats.push({
          id: `seat_${rowId}_${seatNum}`,
          row_id: rowId,
          section_id: sec.id,
          seat_number: seatNum,
          x: baseX + (c - 1) * seatGap + aisleShift,
          y: rowY,
          size: 28,
          rotation: 0,
          color: sec.color,
          is_active: !disabledSet.has(seatCode),
        });
      }
    }
  });

  return { rows, seats };
}

function layoutRowSeatsCoords(
  row: HallMapRow,
  rowSeats: HallMapSeat[],
  rtlOrder = false
): HallMapSeat[] {
  const rad = ((row.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const gap = Math.max(20, Number(row.seat_gap || 36));
  const size = Math.max(18, Number(row.seat_size || 28));
  const ordered = [...rowSeats];
  if (rtlOrder) ordered.reverse();
  return ordered.map((s, idx) => {
    const dist = idx * gap;
    return {
      ...s,
      size,
      rotation: row.rotation || 0,
      x: Math.round(row.x + dist * cos),
      y: Math.round(row.y + dist * sin),
    };
  });
}

export const AdminHallMapEditor: React.FC = () => {
  const [maps, setMaps] = useState<HallMapRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Directory filters
  const [dirSearch, setDirSearch] = useState('');
  const [dirFilter, setDirFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [expandedDepsId, setExpandedDepsId] = useState<number | null>(null);

  // Map & Venue metadata
  const [name, setName] = useState('');
  const [venueInfo, setVenueInfo] = useState<VenueFormValue>({ ...EMPTY_VENUE_FORM });
  const [stageLabel, setStageLabel] = useState('صحنه اجرا / STAGE');
  const [stageShape, setStageShape] = useState<'rectangle' | 'square' | 'ellipse' | 'circle'>('rectangle');
  const [stageX, setStageX] = useState<number | null>(null);
  const [stageY, setStageY] = useState<number | null>(12);
  const [stageWidth, setStageWidth] = useState<number>(300);
  const [stageHeight, setStageHeight] = useState<number>(44);
  const [canvasWidth, setCanvasWidth] = useState(960);
  const [canvasHeight, setCanvasHeight] = useState(640);

  // Structural elements (v3: sections + unlimited custom rows + unlimited real seats + unlimited independent aisles)
  const [sections, setSections] = useState<HallMapSection[]>([]);
  const [rows, setRows] = useState<HallMapRow[]>([]);
  const [seats, setSeats] = useState<HallMapSeat[]>([]);
  const [aisles, setAisles] = useState<HallMapAisle[]>([]);

  // Selection & Canvas Tools (Desktop + Mobile Touch)
  const [toolMode, setToolMode] = useState<'select' | 'multi' | 'pan'>('select');
  const [mobileTab, setMobileTab] = useState<'canvas' | 'create' | 'inspector' | 'sections'>('canvas');
  const [nudgeStep, setNudgeStep] = useState<4 | 16>(4);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([]);
  const [selectedAisleId, setSelectedAisleId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [searchQuery, setSearchQuery] = useState('');

  // Quick Add Row modal/panel fields (no artificial seat/row caps!)
  const [newRowName, setNewRowName] = useState('');
  const [newRowSeatCount, setNewRowSeatCount] = useState(12);
  const [newRowStartNum, setNewRowStartNum] = useState(1);
  const [newRowGap, setNewRowGap] = useState(36);
  const [newRowSize, setNewRowSize] = useState(28);
  const [newRowRotation, setNewRowRotation] = useState(0);
  const [newRowDirection, setNewRowDirection] = useState<'ltr' | 'rtl'>('ltr');
  const [bulkColor, setBulkColor] = useState('#10B981');
  const [bulkSize, setBulkSize] = useState(28);
  const [bulkGap, setBulkGap] = useState(36);

  // Canvas viewport & Pointer/Pinch refs
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    origZoom: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);

  // Unified Pointer Dragging ref
  const dragRef = useRef<
    | { type: 'pan'; pointerId: number; startX: number; startY: number; origX: number; origY: number }
    | { type: 'stage'; pointerId: number; startX: number; startY: number; origX: number; origY: number }
    | { type: 'aisle'; pointerId: number; id: string; startX: number; startY: number; origX: number; origY: number }
    | {
        type: 'row';
        pointerId: number;
        id: string;
        startX: number;
        startY: number;
        origRowX: number;
        origRowY: number;
        origSeats: Record<string, { x: number; y: number }>;
      }
    | {
        type: 'seats';
        pointerId: number;
        ids: string[];
        startX: number;
        startY: number;
        origSeats: Record<string, { x: number; y: number }>;
      }
    | null
  >(null);

  const loadMaps = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ maps: HallMapRecord[] }>('/api/admin/hall-maps');
      setMaps(res.maps);
    } catch (err: any) {
      setMessage({ type: 'err', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMaps();
  }, []);

  const sectionMap = useMemo(() => {
    const m = new Map<string, HallMapSection>();
    sections.forEach((s) => m.set(s.id, s));
    return m;
  }, [sections]);

  const rowMap = useMemo(() => {
    const m = new Map<string, HallMapRow>();
    rows.forEach((r) => m.set(r.id, r));
    return m;
  }, [rows]);

  const filteredMaps = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return maps.filter((m) => {
      const active = m.is_active !== 0;
      if (dirFilter === 'active' && !active) return false;
      if (dirFilter === 'inactive' && active) return false;
      if (!q) return true;
      return (
        String(m.name || '').toLowerCase().includes(q) ||
        String(m.venue_name || '').toLowerCase().includes(q) ||
        String(m.complex_name || '').toLowerCase().includes(q) ||
        String(m.city || '').toLowerCase().includes(q) ||
        String(m.province || '').toLowerCase().includes(q)
      );
    });
  }, [maps, dirSearch, dirFilter]);

  const activeSeatCount = useMemo(
    () => seats.filter((s) => s.is_active && Number(s.seat_number) >= 1 && rowMap.get(s.row_id)?.is_active !== false).length,
    [seats, rowMap]
  );

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    const set = new Set<string>();
    seats.forEach((s) => {
      const r = rowMap.get(s.row_id);
      const sec = sectionMap.get(s.section_id);
      const code = `${r?.name || ''}-${s.seat_number}`.toLowerCase();
      if (
        code.includes(q) ||
        (r?.name || '').toLowerCase().includes(q) ||
        String(s.seat_number) === q ||
        (sec?.name || '').toLowerCase().includes(q)
      ) {
        set.add(s.id);
      }
    });
    return set;
  }, [searchQuery, seats, rowMap, sectionMap]);

  const startNewMap = () => {
    const defaultSecId = makeId('sec');
    const defaultRowId = makeId('row');
    const defaultSec: HallMapSection = {
      id: defaultSecId,
      name: 'همکف اصلی',
      zone_type: 'standard',
      color: '#10B981',
    };
    const defaultRow: HallMapRow = {
      id: defaultRowId,
      section_id: defaultSecId,
      name: 'ردیف ۱',
      x: 180,
      y: 130,
      rotation: 0,
      seat_gap: 38,
      seat_size: 30,
      is_active: true,
      sort_order: 0,
    };
    const initialSeats: HallMapSeat[] = Array.from({ length: 12 }, (_, idx) => ({
      id: makeId('seat'),
      row_id: defaultRowId,
      section_id: defaultSecId,
      seat_number: idx + 1,
      x: 180 + idx * 38,
      y: 130,
      size: 30,
      rotation: 0,
      color: '#10B981',
      is_active: true,
    }));

    setEditingId(0);
    setName('');
    setVenueInfo({ ...EMPTY_VENUE_FORM });
    setStageLabel('صحنه اجرا / STAGE');
    setStageShape('rectangle');
    setStageWidth(300);
    setStageHeight(44);
    setStageX(null);
    setStageY(12);
    setCanvasWidth(960);
    setCanvasHeight(640);
    setSections([defaultSec]);
    setRows([defaultRow]);
    setSeats(initialSeats);
    setAisles([]);
    setSelectedSectionId(defaultSecId);
    setSelectedRowId(defaultRowId);
    setSelectedSeatIds([]);
    setSelectedAisleId(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setPreviewMode(false);
    setMessage(null);
  };

  const openMap = (m: HallMapRecord) => {
    const parsedSections: HallMapSection[] = JSON.parse(m.sections_json || '[]');
    let parsedRows: HallMapRow[] = JSON.parse(m.rows_json || '[]');
    let parsedSeats: HallMapSeat[] = JSON.parse(m.seats_json || '[]');
    const parsedAisles: HallMapAisle[] = JSON.parse(m.aisles_json || '[]');
    const parsedDisabled: string[] = JSON.parse(m.disabled_seats_json || '[]');

    if (parsedRows.length === 0 && parsedSeats.length === 0 && parsedSections.length > 0) {
      const hydrated = hydrateLegacyMap(parsedSections, parsedDisabled);
      parsedRows = hydrated.rows;
      parsedSeats = hydrated.seats;
    }

    // Strict guard: never allow seat_number <= 0
    parsedSeats = parsedSeats.filter((s) => Number(s.seat_number) >= 1);

    setEditingId(m.id);
    setName(m.name);
    setVenueInfo({
      venue_name: m.venue_name || '',
      complex_name: m.complex_name || '',
      province: m.province || '',
      city: m.city || 'تهران',
      district: m.district || '',
      address: m.address || '',
      postal_code: m.postal_code || '',
      phone: m.phone || '',
      venue_description: m.venue_description || '',
      neshan_code: m.neshan_code || '',
      neshan_url: m.neshan_url || '',
      geo_lat: m.geo_lat ?? null,
      geo_lng: m.geo_lng ?? null,
    });
    setStageLabel(m.stage_label || 'صحنه اجرا / STAGE');
    const loadedShape =
      m.stage_shape === 'ellipse' || m.stage_shape === 'square' || m.stage_shape === 'circle' || m.stage_shape === 'rectangle'
        ? m.stage_shape
        : 'rectangle';
    const defStageW = loadedShape === 'square' || loadedShape === 'circle' ? 140 : 300;
    const defStageH = loadedShape === 'square' || loadedShape === 'circle' ? 140 : 44;
    setStageShape(loadedShape);
    setStageWidth(m.stage_width != null && Number(m.stage_width) > 0 ? Number(m.stage_width) : defStageW);
    setStageHeight(
      loadedShape === 'square' || loadedShape === 'circle'
        ? m.stage_width != null && Number(m.stage_width) > 0
          ? Number(m.stage_width)
          : defStageW
        : m.stage_height != null && Number(m.stage_height) > 0
          ? Number(m.stage_height)
          : defStageH
    );
    setStageX(m.stage_x != null ? Number(m.stage_x) : null);
    setStageY(m.stage_y != null ? Number(m.stage_y) : 12);
    setCanvasWidth(Math.max(600, m.canvas_width || 960));
    setCanvasHeight(Math.max(420, m.canvas_height || 640));
    setSections(parsedSections);
    setRows(parsedRows);
    setSeats(parsedSeats);
    setAisles(parsedAisles);
    setSelectedSectionId(parsedSections[0]?.id || null);
    setSelectedRowId(parsedRows[0]?.id || null);
    setSelectedSeatIds([]);
    setSelectedAisleId(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setPreviewMode(false);
    setMessage(null);
  };

  // --- Section actions ---
  const addSection = () => {
    const secId = makeId('sec');
    const color = PRESET_COLORS[sections.length % PRESET_COLORS.length];
    const sec: HallMapSection = {
      id: secId,
      name: `بخش ${sections.length + 1}`,
      zone_type: sections.length === 1 ? 'vip' : sections.length === 2 ? 'balcony' : 'standard',
      color,
    };
    setSections((prev) => [...prev, sec]);
    setSelectedSectionId(secId);
  };

  const updateSection = (id: string, patch: Partial<HallMapSection>) => {
    setSections((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    if (patch.color) {
      setSeats((prev) => prev.map((st) => (st.section_id === id ? { ...st, color: patch.color } : st)));
    }
  };

  const deleteSection = (id: string) => {
    setSections((prev) => prev.filter((s) => s.id !== id));
    const removedRowIds = new Set(rows.filter((r) => r.section_id === id).map((r) => r.id));
    setRows((prev) => prev.filter((r) => r.section_id !== id));
    setSeats((prev) => prev.filter((s) => s.section_id !== id && !removedRowIds.has(s.row_id)));
    if (selectedSectionId === id) setSelectedSectionId(null);
  };

  const selectAllSeatsInSection = (secId: string) => {
    setSelectedSectionId(secId);
    setSelectedRowId(null);
    setSelectedAisleId(null);
    setSelectedSeatIds(seats.filter((s) => s.section_id === secId).map((s) => s.id));
  };

  // --- Row actions ---
  const addCustomRow = () => {
    let secId = selectedSectionId || sections[0]?.id;
    let secColor = sections.find((s) => s.id === secId)?.color || '#10B981';
    if (!secId) {
      secId = makeId('sec');
      const newSec: HallMapSection = { id: secId, name: 'بخش اصلی', zone_type: 'standard', color: '#10B981' };
      setSections([newSec]);
      setSelectedSectionId(secId);
      secColor = '#10B981';
    }

    const cleanRowName = newRowName.trim() || `ردیف ${rows.length + 1}`;
    const count = Math.max(1, Math.round(Number(newRowSeatCount) || 1)); // Unlimited seats per row
    const startNum = Math.max(1, Math.round(Number(newRowStartNum) || 1)); // STRICT: >= 1, NEVER 0
    const gap = Math.max(20, Math.round(Number(newRowGap) || 36));
    const size = Math.max(18, Math.round(Number(newRowSize) || 28));
    const rot = Number(newRowRotation) || 0;

    const lastRow = rows[rows.length - 1];
    const baseX = lastRow ? lastRow.x : 160;
    const baseY = lastRow ? lastRow.y + Math.max(42, size + 14) : 130;

    const rowId = makeId('row');
    const rowObj: HallMapRow = {
      id: rowId,
      section_id: secId,
      name: cleanRowName,
      x: baseX,
      y: baseY,
      rotation: rot,
      seat_gap: gap,
      seat_size: size,
      is_active: true,
      sort_order: rows.length,
    };

    const rawSeats: HallMapSeat[] = Array.from({ length: count }, (_, idx) => ({
      id: makeId('seat'),
      row_id: rowId,
      section_id: secId!,
      seat_number: startNum + idx,
      x: baseX,
      y: baseY,
      size,
      rotation: rot,
      color: secColor,
      is_active: true,
    }));

    const positioned = layoutRowSeatsCoords(rowObj, rawSeats, newRowDirection === 'rtl');

    // Auto-expand canvas bounds cleanly if the new row exceeds current dimensions
    const maxX = positioned.reduce((m, s) => Math.max(m, s.x + s.size + 80), canvasWidth);
    const maxY = positioned.reduce((m, s) => Math.max(m, s.y + s.size + 80), canvasHeight);
    if (maxX > canvasWidth) setCanvasWidth(maxX);
    if (maxY > canvasHeight) setCanvasHeight(maxY);

    setRows((prev) => [...prev, rowObj]);
    setSeats((prev) => [...prev, ...positioned]);
    setSelectedRowId(rowId);
    setSelectedSeatIds([]);
    setSelectedAisleId(null);
    setNewRowName('');
  };

  const duplicateRow = (rowId: string) => {
    const srcRow = rowMap.get(rowId);
    if (!srcRow) return;
    const srcSeats = seats.filter((s) => s.row_id === rowId);
    const newRowId = makeId('row');
    const offsetY = Math.max(44, (srcRow.seat_size || 28) + 16);
    const nextRow: HallMapRow = {
      ...srcRow,
      id: newRowId,
      name: `${srcRow.name} (کپی)`,
      y: srcRow.y + offsetY,
      sort_order: rows.length,
    };
    const nextSeats: HallMapSeat[] = srcSeats.map((s) => ({
      ...s,
      id: makeId('seat'),
      row_id: newRowId,
      y: s.y + offsetY,
    }));
    const maxY = nextSeats.reduce((m, s) => Math.max(m, s.y + s.size + 80), canvasHeight);
    if (maxY > canvasHeight) setCanvasHeight(maxY);
    setRows((prev) => [...prev, nextRow]);
    setSeats((prev) => [...prev, ...nextSeats]);
    setSelectedRowId(newRowId);
    setSelectedSeatIds([]);
    setSelectedAisleId(null);
  };

  const updateRowAndReflow = (rowId: string, patch: Partial<HallMapRow>, reflowSeats = false) => {
    setRows((prev) => {
      const updated = prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r));
      if (reflowSeats) {
        const target = updated.find((r) => r.id === rowId);
        if (target) {
          setSeats((prevSeats) => {
            const thisRowSeats = prevSeats.filter((s) => s.row_id === rowId);
            const others = prevSeats.filter((s) => s.row_id !== rowId);
            return [...others, ...layoutRowSeatsCoords(target, thisRowSeats)];
          });
        }
      }
      return updated;
    });
  };

  const addSeatToRow = (rowId: string) => {
    const row = rowMap.get(rowId);
    if (!row) return;
    const rowSeats = seats.filter((s) => s.row_id === rowId);
    const maxNum = rowSeats.reduce((m, s) => Math.max(m, s.seat_number), 0);
    const nextNum = Math.max(1, maxNum + 1);
    const lastSeat = rowSeats[rowSeats.length - 1];
    const rad = ((row.rotation || 0) * Math.PI) / 180;
    const x = lastSeat ? Math.round(lastSeat.x + row.seat_gap * Math.cos(rad)) : row.x;
    const y = lastSeat ? Math.round(lastSeat.y + row.seat_gap * Math.sin(rad)) : row.y;
    const secColor = sectionMap.get(row.section_id)?.color || '#10B981';

    const newSeat: HallMapSeat = {
      id: makeId('seat'),
      row_id: rowId,
      section_id: row.section_id,
      seat_number: nextNum,
      x,
      y,
      size: row.seat_size || 28,
      rotation: row.rotation || 0,
      color: secColor,
      is_active: true,
    };
    if (x + newSeat.size + 60 > canvasWidth) setCanvasWidth(x + newSeat.size + 80);
    if (y + newSeat.size + 60 > canvasHeight) setCanvasHeight(y + newSeat.size + 80);
    setSeats((prev) => [...prev, newSeat]);
    setSelectedSeatIds([newSeat.id]);
  };

  const renumberRowSeats = (rowId: string, startAt = 1, reverse = false) => {
    const startNum = Math.max(1, Math.round(startAt));
    const rowSeats = seats
      .filter((s) => s.row_id === rowId)
      .sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
    if (reverse) rowSeats.reverse();
    const numById = new Map<string, number>();
    rowSeats.forEach((s, idx) => numById.set(s.id, startNum + idx));
    setSeats((prev) => prev.map((s) => (numById.has(s.id) ? { ...s, seat_number: numById.get(s.id)! } : s)));
  };

  const deleteRow = (rowId: string) => {
    setRows((prev) => prev.filter((r) => r.id !== rowId));
    setSeats((prev) => prev.filter((s) => s.row_id !== rowId));
    if (selectedRowId === rowId) setSelectedRowId(null);
    setSelectedSeatIds((prev) => prev.filter((id) => seats.find((s) => s.id === id)?.row_id !== rowId));
  };

  const selectAllSeatsInRow = (rowId: string) => {
    setSelectedRowId(rowId);
    setSelectedAisleId(null);
    setSelectedSeatIds(seats.filter((s) => s.row_id === rowId).map((s) => s.id));
  };

  // --- Seat actions ---
  const updateSingleSeat = (seatId: string, patch: Partial<HallMapSeat>) => {
    if (patch.seat_number !== undefined) {
      const n = Math.round(Number(patch.seat_number));
      if (!Number.isFinite(n) || n < 1) return; // Strict rule: never allow seat #0
      patch.seat_number = n;
    }
    setSeats((prev) => prev.map((s) => (s.id === seatId ? { ...s, ...patch } : s)));
  };

  const applyBulkToSelectedSeats = (patch: Partial<HallMapSeat>) => {
    const idSet = new Set(selectedSeatIds);
    setSeats((prev) => prev.map((s) => (idSet.has(s.id) ? { ...s, ...patch } : s)));
  };

  const deleteSelectedSeats = () => {
    const idSet = new Set(selectedSeatIds);
    setSeats((prev) => prev.filter((s) => !idSet.has(s.id)));
    setSelectedSeatIds([]);
  };

  // --- Aisle actions (independent, never seat #0) ---
  const addAisle = (orientation: 'vertical' | 'horizontal') => {
    const id = makeId('aisle');
    const aisle: HallMapAisle =
      orientation === 'vertical'
        ? {
            id,
            orientation: 'vertical',
            label: `راهرو عمودی ${aisles.length + 1}`,
            x: Math.round(canvasWidth / 2) - 24,
            y: 110,
            width: 48,
            height: 360,
          }
        : {
            id,
            orientation: 'horizontal',
            label: `راهرو افقی ${aisles.length + 1}`,
            x: 120,
            y: 280,
            width: 680,
            height: 44,
          };
    setAisles((prev) => [...prev, aisle]);
    setSelectedAisleId(id);
    setSelectedRowId(null);
    setSelectedSeatIds([]);
  };

  const updateAisle = (id: string, patch: Partial<HallMapAisle>) => {
    setAisles((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const deleteAisle = (id: string) => {
    setAisles((prev) => prev.filter((a) => a.id !== id));
    if (selectedAisleId === id) setSelectedAisleId(null);
  };

  const applyBulkSpacingAndAlign = (mode: 'align-y' | 'distribute-x') => {
    if (selectedSeatIds.length < 2) return;
    const idSet = new Set(selectedSeatIds);
    const chosen = seats.filter((s) => idSet.has(s.id)).sort((a, b) => a.x - b.x);
    if (chosen.length < 2) return;
    const baseY = chosen[0].y;
    const startX = chosen[0].x;
    const gap = Math.max(20, Math.round(bulkGap || 36));
    const coords = new Map<string, { x: number; y: number }>();
    chosen.forEach((s, idx) => {
      coords.set(s.id, {
        x: mode === 'distribute-x' ? startX + idx * gap : s.x,
        y: baseY,
      });
    });
    setSeats((prev) =>
      prev.map((s) => (coords.has(s.id) ? { ...s, x: coords.get(s.id)!.x, y: coords.get(s.id)!.y } : s))
    );
  };

  const deleteAllAisles = () => {
    setAisles([]);
    setSelectedAisleId(null);
  };

  // Directional Nudge for Touch/Mobile precision editing
  const nudgeSelection = (dx: number, dy: number) => {
    if (previewMode) return;
    if (selectedSeatIds.length > 0) {
      const idSet = new Set(selectedSeatIds);
      setSeats((prev) =>
        prev.map((s) => (idSet.has(s.id) ? { ...s, x: Math.max(10, s.x + dx), y: Math.max(60, s.y + dy) } : s))
      );
      return;
    }
    if (selectedRowId) {
      setRows((prev) =>
        prev.map((r) => (r.id === selectedRowId ? { ...r, x: Math.max(10, r.x + dx), y: Math.max(60, r.y + dy) } : r))
      );
      setSeats((prev) =>
        prev.map((s) => (s.row_id === selectedRowId ? { ...s, x: Math.max(10, s.x + dx), y: Math.max(60, s.y + dy) } : s))
      );
      return;
    }
    if (selectedAisleId) {
      setAisles((prev) =>
        prev.map((a) => (a.id === selectedAisleId ? { ...a, x: Math.max(0, a.x + dx), y: Math.max(40, a.y + dy) } : a))
      );
    }
  };

  const fitCanvasToViewport = () => {
    const vp = viewportRef.current;
    if (!vp) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const availW = Math.max(260, vp.clientWidth - 20);
    const availH = Math.max(300, vp.clientHeight - 20);
    const fitScale = Math.min(1.1, Math.max(0.35, Math.min(availW / canvasWidth, availH / canvasHeight)));
    setZoom(Number(fitScale.toFixed(2)));
    setPan({ x: 0, y: 0 });
  };

  // --- Unified Pointer + Touch 2-Finger Pinch-Zoom & Pan ---
  const onCanvasPointerDown = (e: React.PointerEvent) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Start 2-finger pinch zoom / pan automatically on touchscreens
    if (pointersRef.current.size === 2) {
      dragRef.current = null;
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      pinchRef.current = {
        dist,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
        origZoom: zoom,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      return;
    }

    if (toolMode === 'pan' || e.button === 1 || previewMode) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      dragRef.current = {
        type: 'pan',
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y,
      };
    } else if (e.target === e.currentTarget && toolMode !== 'multi') {
      setSelectedSeatIds([]);
      setSelectedAisleId(null);
    }
  };

  const onCanvasPointerMove = (e: React.PointerEvent) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Handle 2-finger pinch-zoom + pan
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const nextZoom = Math.min(2.5, Math.max(0.3, Number((pinchRef.current.origZoom * (dist / pinchRef.current.dist)).toFixed(2))));
      setZoom(nextZoom);
      setPan({
        x: Math.round(pinchRef.current.origPanX + (midX - pinchRef.current.midX)),
        y: Math.round(pinchRef.current.origPanY + (midY - pinchRef.current.midY)),
      });
      return;
    }

    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (d.type === 'pan') {
      setPan({ x: Math.round(d.origX + (e.clientX - d.startX)), y: Math.round(d.origY + (e.clientY - d.startY)) });
      return;
    }
    const dx = Math.round((e.clientX - d.startX) / zoom);
    const dy = Math.round((e.clientY - d.startY) / zoom);

    if (d.type === 'stage') {
      const effectiveW = stageShape === 'square' || stageShape === 'circle' ? stageWidth : stageWidth;
      const effectiveH = stageShape === 'square' || stageShape === 'circle' ? stageWidth : stageHeight;
      setStageX(Math.max(0, Math.min(Math.max(0, canvasWidth - effectiveW), Math.round(d.origX + dx))));
      setStageY(Math.max(0, Math.min(Math.max(0, canvasHeight - effectiveH), Math.round(d.origY + dy))));
    } else if (d.type === 'aisle') {
      setAisles((prev) =>
        prev.map((a) => (a.id === d.id ? { ...a, x: Math.max(0, d.origX + dx), y: Math.max(40, d.origY + dy) } : a))
      );
    } else if (d.type === 'row') {
      setRows((prev) =>
        prev.map((r) => (r.id === d.id ? { ...r, x: Math.max(10, d.origRowX + dx), y: Math.max(60, d.origRowY + dy) } : r))
      );
      setSeats((prev) =>
        prev.map((s) =>
          d.origSeats[s.id]
            ? { ...s, x: Math.max(10, d.origSeats[s.id].x + dx), y: Math.max(60, d.origSeats[s.id].y + dy) }
            : s
        )
      );
    } else if (d.type === 'seats') {
      setSeats((prev) =>
        prev.map((s) =>
          d.origSeats[s.id]
            ? { ...s, x: Math.max(10, d.origSeats[s.id].x + dx), y: Math.max(60, d.origSeats[s.id].y + dy) }
            : s
        )
      );
    }
  };

  const onCanvasPointerUp = (e: React.PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  // --- Save / Clone / Version ---
  const saveMap = async (createNewVersion = false) => {
    if (!name.trim()) {
      setMessage({ type: 'err', text: 'عنوان نقشه سالن الزامی است.' });
      return;
    }
    if (seats.filter((s) => s.seat_number >= 1).length === 0) {
      setMessage({ type: 'err', text: 'حداقل یک ردیف با صندلی معتبر تعریف کنید.' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      // Strictly strip any invalid seat <= 0 before sending
      const cleanSeats = seats.filter((s) => Number(s.seat_number) >= 1);
      const payload = {
        name: name.trim(),
        venue_name: venueInfo.venue_name.trim() || name.trim(),
        complex_name: venueInfo.complex_name.trim(),
        province: venueInfo.province.trim(),
        city: venueInfo.city.trim() || 'تهران',
        district: venueInfo.district.trim(),
        address: venueInfo.address.trim(),
        postal_code: venueInfo.postal_code.trim(),
        phone: venueInfo.phone.trim(),
        venue_description: venueInfo.venue_description.trim(),
        neshan_code: venueInfo.neshan_code.trim(),
        neshan_url: venueInfo.neshan_url.trim(),
        geo_lat: venueInfo.geo_lat,
        geo_lng: venueInfo.geo_lng,
        stage_label: stageLabel.trim() || 'صحنه اجرا / STAGE',
        stage_shape: stageShape,
        stage_x: stageX,
        stage_y: stageY ?? 12,
        stage_width: Math.max(40, stageWidth),
        stage_height: stageShape === 'square' || stageShape === 'circle' ? Math.max(40, stageWidth) : Math.max(28, stageHeight),
        canvas_width: canvasWidth,
        canvas_height: canvasHeight,
        sections,
        rows,
        seats: cleanSeats,
        aisles,
        disabled_seats: [],
        createNewVersion,
      };
      if (editingId && editingId > 0) {
        await apiRequest(`/api/admin/hall-maps/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setMessage({
          type: 'ok',
          text: createNewVersion
            ? 'نسخه جدید نقشه و شناسنامه سالن ذخیره شد.'
            : 'تغییرات سالن و نقشه صندلی ذخیره شد (رویدادهای منتشرشده قبلی دست‌نخورده باقی ماندند).',
        });
      } else {
        const res = await apiRequest<{ id: number }>('/api/admin/hall-maps', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setEditingId(res.id);
        setMessage({ type: 'ok', text: 'سالن و نقشه جدید با اطلاعات کامل محل اجرا ایجاد شد.' });
      }
      await loadMaps();
    } catch (err: any) {
      setMessage({ type: 'err', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const toggleMapActive = async (m: HallMapRecord) => {
    setMessage(null);
    try {
      const nextActive = m.is_active === 0 ? 1 : 0;
      await apiRequest(`/api/admin/hall-maps/${m.id}/toggle-active`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: Boolean(nextActive) }),
      });
      setMessage({
        type: 'ok',
        text: nextActive
          ? `سالن «${m.name}» فعال شد و در فهرست ساخت رویداد نمایش داده می‌شود.`
          : `سالن «${m.name}» غیرفعال شد (رویدادها و بلیت‌های قبلی همچنان سالم و قابل مشاهده هستند).`,
      });
      await loadMaps();
    } catch (err: any) {
      setMessage({ type: 'err', text: err.message });
    }
  };

  const cloneMap = async (id: number) => {
    try {
      await apiRequest(`/api/admin/hall-maps/${id}/clone`, { method: 'POST' });
      setMessage({ type: 'ok', text: 'کپی جدید از نقشه و اطلاعات سالن ساخته شد.' });
      await loadMaps();
    } catch (err: any) {
      setMessage({ type: 'err', text: err.message });
    }
  };

  const deleteMap = async (id: number) => {
    setMessage(null);
    try {
      await apiRequest(`/api/admin/hall-maps/${id}`, { method: 'DELETE' });
      if (editingId === id) setEditingId(null);
      setMessage({ type: 'ok', text: 'سالن و نقشه با موفقیت حذف شد.' });
      await loadMaps();
    } catch (err: any) {
      setMessage({ type: 'err', text: err.message });
    }
  };

  const selectedRow = rows.find((r) => r.id === selectedRowId) || null;
  const selectedAisle = aisles.find((a) => a.id === selectedAisleId) || null;
  const singleSelectedSeat =
    selectedSeatIds.length === 1 ? seats.find((s) => s.id === selectedSeatIds[0]) || null : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Grid className="w-6 h-6 text-amber-500" />
            طراح حرفه‌ای نقشه سالن‌ها
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            تعریف نامحدود ردیف با نام دلخواه، چرخش ردیف، صندلی‌های واقعی بدون صندلی شماره ۰، و راهروهای مستقل افقی و عمودی
          </p>
        </div>
        <button
          type="button"
          onClick={startNewMap}
          className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm flex items-center gap-2 transition-colors"
        >
          <Plus className="w-4 h-4" />
          ساخت نقشه سالن جدید
        </button>
      </div>

      {message && (
        <div
          className={`p-3.5 rounded-xl text-sm flex items-center gap-2 border ${
            message.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
          }`}
        >
          {message.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          {message.text}
        </div>
      )}

      {/* Directory Search & Active Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            value={dirSearch}
            onChange={(e) => setDirSearch(e.target.value)}
            placeholder="جست‌وجوی سالن بر اساس نام، مجموعه، استان یا شهر..."
            className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
          />
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          {[
            { id: 'all' as const, label: `همه (${formatNumberFa(maps.length)})` },
            { id: 'active' as const, label: `فعال (${formatNumberFa(maps.filter((x) => x.is_active !== 0).length)})` },
            { id: 'inactive' as const, label: `غیرفعال (${formatNumberFa(maps.filter((x) => x.is_active === 0).length)})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDirFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                dirFilter === tab.id
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Saved Maps List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading ? (
          <div className="col-span-full py-10 text-center text-slate-400 text-sm">در حال بارگذاری سالن‌ها و نقشه‌ها...</div>
        ) : filteredMaps.length === 0 ? (
          <div className="col-span-full py-10 text-center text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-sm">
            {maps.length === 0
              ? 'هنوز سالنی در سیستم ثبت نشده است. با دکمه «ساخت نقشه سالن جدید» اولین سالن را طراحی کنید.'
              : 'سالنی با این عبارت یا فیلتر پیدا نشد.'}
          </div>
        ) : (
          filteredMaps.map((m) => {
            const isActive = m.is_active !== 0;
            const neshanLink = resolveSafeNeshanUrl(m);
            const usageCount = Number(m.usage_count || 0);
            const usedEvents = m.used_by_events || [];
            const showDeps = expandedDepsId === m.id;
            return (
              <div
                key={m.id}
                className={`p-4 rounded-2xl border transition-all bg-white dark:bg-slate-900 space-y-2.5 ${
                  editingId === m.id
                    ? 'border-amber-500 ring-2 ring-amber-500/20'
                    : !isActive
                      ? 'border-slate-200/60 dark:border-slate-800/60 opacity-75'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-slate-900 dark:text-white text-sm truncate">{m.name}</h3>
                      {!isActive && (
                        <span className="text-[10px] font-bold text-rose-500 shrink-0">غیرفعال</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      {m.venue_name || 'سالن عمومی'}
                      {m.complex_name ? ` · ${m.complex_name}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {[m.province, m.city, m.district].filter(Boolean).join(' · ') || 'تهران'}
                    </p>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                    نسخه {formatNumberFa(m.version)}
                  </span>
                </div>

                {m.address && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 flex items-center gap-1">
                    <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
                    <span>{m.address}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatNumberFa(m.total_seats)} صندلی
                    </span>
                    {neshanLink && (
                      <a
                        href={neshanLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#3B6BFF] font-bold hover:underline"
                      >
                        <Navigation className="w-3 h-3" />
                        نشان
                      </a>
                    )}
                  </div>
                  {usageCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setExpandedDepsId(showDeps ? null : m.id)}
                      className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold hover:underline cursor-pointer tabular-nums"
                    >
                      <Link2 className="w-3 h-3" />
                      {formatNumberFa(usageCount)} رویداد متصل
                    </button>
                  ) : (
                    <span className="text-slate-400">بدون وابستگی</span>
                  )}
                </div>

                {showDeps && usedEvents.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 text-[11px]">
                    <div className="font-bold text-slate-600 dark:text-slate-300">رویدادهای متصل به این سالن:</div>
                    {usedEvents.map((ev) => (
                      <div key={ev.id} className="flex items-center justify-between text-slate-500">
                        <span className="truncate">{ev.title}</span>
                        <span className="tabular-nums shrink-0">{formatNumberFa(ev.issued_tickets_count || 0)} بلیت</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleMapActive(m)}
                    title={isActive ? 'غیرفعال‌سازی سالن' : 'فعال‌سازی سالن'}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      isActive
                        ? 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-amber-600'
                        : 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    <Power className="w-3 h-3" />
                    {isActive ? 'فعال' : 'غیرفعال'}
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openMap(m)}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-bold cursor-pointer"
                    >
                      ویرایش
                    </button>
                    <button
                      type="button"
                      onClick={() => cloneMap(m.id)}
                      title="کپی‌برداری از نقشه"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-amber-500 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMap(m.id)}
                      title={usageCount > 0 ? 'دارای رویداد متصل (مسدود در سرور)' : 'حذف سالن'}
                      className={`p-1.5 rounded-lg border cursor-pointer ${
                        usageCount > 0
                          ? 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-60'
                          : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Visual Canvas Workspace */}
      {editingId !== null && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
          {/* Map Header Meta & Canvas Size */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-500 mb-1">عنوان مرجع نقشه سالن در مدیریت *</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثلاً: تالار وحدت — چیدمان اصلی"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">برچسب صحنه</label>
              <input
                value={stageLabel}
                onChange={(e) => setStageLabel(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">ابعاد بوم (W×H)</label>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={600}
                  value={canvasWidth}
                  onChange={(e) => setCanvasWidth(Math.max(600, Number(e.target.value)))}
                  className="w-1/2 px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={420}
                  value={canvasHeight}
                  onChange={(e) => setCanvasHeight(Math.max(420, Number(e.target.value)))}
                  className="w-1/2 px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Stage Shape, Size & Position Controls (Draggable Directly on Canvas) */}
          <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/25 flex flex-wrap items-end gap-3 text-xs">
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-amber-700 dark:text-amber-300">شکل صحنه (Stage)</label>
              <div className="flex flex-wrap items-center gap-1">
                {([
                  { id: 'rectangle', label: 'مستطیل' },
                  { id: 'square', label: 'مربع' },
                  { id: 'ellipse', label: 'بیضی' },
                  { id: 'circle', label: 'دایره' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setStageShape(opt.id);
                      if (opt.id === 'square' || opt.id === 'circle') {
                        const side = Math.min(240, Math.max(60, stageHeight > 60 ? stageHeight : 140));
                        setStageWidth(side);
                        setStageHeight(side);
                      } else if (stageWidth === stageHeight && stageHeight >= 100) {
                        setStageWidth(300);
                        setStageHeight(44);
                      }
                    }}
                    className={`px-2.5 py-1.5 rounded-lg font-bold border transition cursor-pointer ${
                      stageShape === opt.id
                        ? 'bg-amber-500 text-slate-950 border-amber-500'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                {stageShape === 'square' || stageShape === 'circle' ? 'اندازه (px)' : 'عرض (px)'}
              </label>
              <input
                type="number"
                min={40}
                max={canvasWidth}
                value={stageWidth}
                onChange={(e) => {
                  const val = Math.max(40, Math.min(canvasWidth, Number(e.target.value) || 40));
                  setStageWidth(val);
                  if (stageShape === 'square' || stageShape === 'circle') setStageHeight(val);
                }}
                className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
              />
            </div>
            {stageShape !== 'square' && stageShape !== 'circle' && (
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">ارتفاع (px)</label>
                <input
                  type="number"
                  min={28}
                  max={canvasHeight}
                  value={stageHeight}
                  onChange={(e) => setStageHeight(Math.max(28, Math.min(canvasHeight, Number(e.target.value) || 28)))}
                  className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                />
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setStageX(null);
                setStageY(12);
              }}
              className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 font-bold cursor-pointer hover:bg-amber-500/10"
            >
              تراز وسط بالا
            </button>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-auto">
              برای جابه‌جایی موقعیت صحنه، آن را مستقیم روی بوم نقشه بکشید و رها کنید (Drag &amp; Drop).
            </span>
          </div>

          {/* Full Structured Venue Metadata & Neshan Navigation */}
          <AdminVenueFormFields
            value={venueInfo}
            onChange={setVenueInfo}
            title="اطلاعات کامل محل اجرا و مسیریابی نشان (ذخیره در شناسنامه سالن)"
            readOnlyHint="تغییرات اطلاعات یا چیدمان سالن فقط برای رویدادهای جدید استفاده می‌شود؛ Snapshot رویدادهای منتشرشده قبلی و بلیت‌های صادرشده بدون تغییر باقی می‌ماند."
          />

          {/* Primary Toolbar (Touch-Friendly >= 40px targets) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 py-3 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setToolMode('select')}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  toolMode === 'select'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <MousePointer2 className="w-3.5 h-3.5" />
                انتخاب و جابه‌جایی
              </button>
              <button
                type="button"
                onClick={() => setToolMode(toolMode === 'multi' ? 'select' : 'multi')}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  toolMode === 'multi'
                    ? 'bg-amber-500 text-slate-950'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                انتخاب چندتایی (لمسی)
              </button>
              <button
                type="button"
                onClick={() => setToolMode('pan')}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  toolMode === 'pan'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
                پیمایش نقشه
              </button>
              <div className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-slate-800 mx-0.5" />
              <button
                type="button"
                onClick={() => addAisle('vertical')}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-300 text-xs font-bold flex items-center gap-1.5 hover:bg-sky-500/25"
              >
                <SplitSquareHorizontal className="w-3.5 h-3.5" />
                راهرو عمودی
              </button>
              <button
                type="button"
                onClick={() => addAisle('horizontal')}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-700 dark:text-sky-300 text-xs font-bold flex items-center gap-1.5 hover:bg-sky-500/25"
              >
                <SplitSquareVertical className="w-3.5 h-3.5" />
                راهرو افقی
              </button>
              {aisles.length > 0 && (
                <button
                  type="button"
                  onClick={deleteAllAisles}
                  title="حذف همه راهروها (طراحی سالن بدون راهرو)"
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-bold flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  بدون راهرو
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewMode((p) => !p)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
                  previewMode
                    ? 'bg-emerald-500 text-white'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                {previewMode ? 'خروج از پیش‌نمایش' : 'پیش‌نمایش نقشه'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Search row or seat */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی ردیف یا صندلی..."
                  className="pr-8 pl-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-40 sm:w-44 text-slate-900 dark:text-white"
                />
              </div>

              {/* Touch-Friendly Zoom & Fit Controls */}
              <div className="flex items-center gap-1 border border-slate-200 dark:border-slate-700 rounded-lg px-1.5 py-1 bg-white dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.3, +(z - 0.15).toFixed(2)))}
                  title="کوچک‌نمایی"
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  className="text-[11px] font-bold w-10 text-center text-slate-700 dark:text-slate-300 tabular-nums"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.15).toFixed(2)))}
                  title="بزرگ‌نمایی"
                  className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={fitCanvasToViewport}
                  title="تناسب خودکار با صفحه"
                  className="p-1.5 border-r border-slate-200 dark:border-slate-700 text-amber-600 dark:text-amber-400 hover:text-amber-500"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <span className="text-xs text-slate-500 font-bold tabular-nums px-1">
                {formatNumberFa(rows.length)} ردیف · {formatNumberFa(activeSeatCount)} صندلی · {formatNumberFa(aisles.length)} راهرو
              </span>

              {editingId > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => saveMap(true)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 text-xs font-bold flex items-center gap-1"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  نسخه جدید
                </button>
              )}

              <button
                type="button"
                disabled={saving}
                onClick={() => saveMap(false)}
                className="min-h-[38px] px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'در حال ذخیره...' : 'ذخیره نقشه'}
              </button>
            </div>
          </div>

          {/* Mobile Responsive Segmented Tabs (< lg only) — keeps canvas large & comfortable on phones */}
          <div className="grid grid-cols-4 gap-1.5 lg:hidden bg-slate-100 dark:bg-slate-950 p-1.5 rounded-xl border border-slate-200 dark:border-slate-800">
            {[
              { id: 'canvas', label: 'بوم نقشه' },
              { id: 'create', label: 'ردیف جدید' },
              {
                id: 'inspector',
                label:
                  selectedSeatIds.length > 0
                    ? `ویرایش (${formatNumberFa(selectedSeatIds.length)})`
                    : selectedRow
                      ? `ردیف ${selectedRow.name}`
                      : selectedAisle
                        ? 'راهرو'
                        : 'تنظیمات',
              },
              { id: 'sections', label: `بخش‌ها (${formatNumberFa(sections.length)})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMobileTab(t.id as any)}
                className={`min-h-[40px] px-2 py-1.5 rounded-lg text-[11px] font-extrabold transition-colors truncate ${
                  mobileTab === t.id
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Sidebar Inspector (Always visible on desktop; tabbed on mobile) */}
            <div
              className={`lg:col-span-4 space-y-4 lg:max-h-[680px] lg:overflow-y-auto pl-1 ${
                mobileTab === 'canvas' ? 'hidden lg:block' : 'block'
              }`}
            >
              {/* 1. Sections Manager */}
              <div
                className={`p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 ${
                  mobileTab !== 'sections' ? 'hidden lg:block' : 'block'
                }`}
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-amber-500" />
                    بخش‌های سالن ({formatNumberFa(sections.length)})
                  </h4>
                  <button
                    type="button"
                    onClick={addSection}
                    className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    بخش جدید
                  </button>
                </div>
                <div className="space-y-2">
                  {sections.map((sec) => {
                    const secSeatCount = seats.filter((s) => s.section_id === sec.id && s.is_active).length;
                    return (
                      <div
                        key={sec.id}
                        className={`p-2.5 rounded-xl border text-xs space-y-2 ${
                          selectedSectionId === sec.id
                            ? 'border-amber-500 bg-white dark:bg-slate-900'
                            : 'border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={sec.color}
                            onChange={(e) => updateSection(sec.id, { color: e.target.value })}
                            className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent shrink-0"
                          />
                          <input
                            value={sec.name}
                            onClick={() => setSelectedSectionId(sec.id)}
                            onChange={(e) => updateSection(sec.id, { name: e.target.value })}
                            className="flex-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-bold text-slate-900 dark:text-white"
                          />
                          <select
                            value={sec.zone_type}
                            onChange={(e) => updateSection(sec.id, { zone_type: e.target.value as any })}
                            className="px-1.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                          >
                            {Object.entries(ZONE_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="tabular-nums">{formatNumberFa(secSeatCount)} صندلی</span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => selectAllSeatsInSection(sec.id)}
                              className="text-sky-600 dark:text-sky-400 hover:underline font-semibold"
                            >
                              انتخاب صندلی‌ها
                            </button>
                            {sections.length > 1 && (
                              <button
                                type="button"
                                onClick={() => deleteSection(sec.id)}
                                className="text-rose-500 hover:underline"
                              >
                                حذف
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 2. Add Custom Row Creator */}
              <div
                className={`p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 ${
                  mobileTab !== 'create' ? 'hidden lg:block' : 'block'
                }`}
              >
                <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-200">افزودن ردیف با نام اختصاصی</h4>
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-1">نام ردیف (دلخواه: A، VIP، همکف، بالکن...)</label>
                    <input
                      value={newRowName}
                      onChange={(e) => setNewRowName(e.target.value)}
                      placeholder="مثلاً: VIP یا همکف ۱ یا A"
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">تعداد صندلی (نامحدود)</label>
                    <input
                      type="number"
                      min={1}
                      value={newRowSeatCount}
                      onChange={(e) => setNewRowSeatCount(Math.max(1, Number(e.target.value)))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">شروع شماره‌گذاری (≥ ۱)</label>
                    <input
                      type="number"
                      min={1}
                      value={newRowStartNum}
                      onChange={(e) => setNewRowStartNum(Math.max(1, Number(e.target.value)))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">فاصله صندلی‌ها</label>
                    <input
                      type="number"
                      min={20}
                      max={100}
                      value={newRowGap}
                      onChange={(e) => setNewRowGap(Math.max(20, Number(e.target.value)))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">اندازه / زاویه (°)</label>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        min={18}
                        max={64}
                        value={newRowSize}
                        onChange={(e) => setNewRowSize(Math.max(18, Number(e.target.value)))}
                        title="اندازه صندلی"
                        className="w-1/2 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                      />
                      <input
                        type="number"
                        min={-180}
                        max={180}
                        value={newRowRotation}
                        onChange={(e) => setNewRowRotation(Number(e.target.value))}
                        title="زاویه چرخش ردیف"
                        className="w-1/2 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-1">جهت چینش صندلی</label>
                    <select
                      value={newRowDirection}
                      onChange={(e) => setNewRowDirection(e.target.value as 'ltr' | 'rtl')}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      <option value="ltr">چپ به راست (۱ ← N)</option>
                      <option value="rtl">راست به چپ (N ← ۱)</option>
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={addCustomRow}
                  className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  افزودن ردیف به نقشه
                </button>
              </div>

              {/* 3. Selected Row Inspector */}
              <div className={`space-y-4 ${mobileTab !== 'inspector' ? 'hidden lg:block' : 'block'}`}>
              {selectedRow && (
                <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-extrabold text-amber-700 dark:text-amber-400">
                      تنظیمات ردیف انتخاب‌شده: {selectedRow.name}
                    </h4>
                    <button
                      type="button"
                      onClick={() => deleteRow(selectedRow.id)}
                      className="text-xs text-rose-500 hover:underline flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف ردیف
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">نام اختصاصی ردیف</label>
                      <input
                        value={selectedRow.name}
                        onChange={(e) => updateRowAndReflow(selectedRow.id, { name: e.target.value }, false)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">فاصله صندلی‌ها</label>
                      <input
                        type="number"
                        min={20}
                        max={100}
                        value={selectedRow.seat_gap}
                        onChange={(e) => updateRowAndReflow(selectedRow.id, { seat_gap: Number(e.target.value) }, true)}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">اندازه صندلی</label>
                      <input
                        type="number"
                        min={18}
                        max={64}
                        value={selectedRow.seat_size}
                        onChange={(e) => updateRowAndReflow(selectedRow.id, { seat_size: Number(e.target.value) }, true)}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1 flex items-center gap-1">
                        <RotateCw className="w-3 h-3" /> زاویه چرخش (°)
                      </label>
                      <input
                        type="number"
                        min={-180}
                        max={180}
                        value={selectedRow.rotation}
                        onChange={(e) => updateRowAndReflow(selectedRow.id, { rotation: Number(e.target.value) }, true)}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs tabular-nums"
                      />
                    </div>
                    <div className="flex items-end">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer pb-1.5">
                        <input
                          type="checkbox"
                          checked={selectedRow.is_active}
                          onChange={(e) => updateRowAndReflow(selectedRow.id, { is_active: e.target.checked }, false)}
                        />
                        ردیف فعال
                      </label>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => addSeatToRow(selectedRow.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      افزودن صندلی
                    </button>
                    <button
                      type="button"
                      onClick={() => selectAllSeatsInRow(selectedRow.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold"
                    >
                      انتخاب کل ردیف
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateRow(selectedRow.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-amber-700 dark:text-amber-300 text-[11px] font-bold flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      کپی ردیف
                    </button>
                    <button
                      type="button"
                      onClick={() => renumberRowSeats(selectedRow.id, 1, false)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold"
                    >
                      شماره‌گذاری ۱..N
                    </button>
                    <button
                      type="button"
                      onClick={() => renumberRowSeats(selectedRow.id, 1, true)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold"
                    >
                      معکوس N..۱
                    </button>
                  </div>
                </div>
              )}

              {/* 4. Selected Seat(s) Inspector */}
              {selectedSeatIds.length > 0 && (
                <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                      {singleSelectedSeat
                        ? `صندلی انتخاب‌شده: ${rowMap.get(singleSelectedSeat.row_id)?.name || ''}-${singleSelectedSeat.seat_number}`
                        : `ویرایش گروهی ${formatNumberFa(selectedSeatIds.length)} صندلی`}
                    </h4>
                    <button
                      type="button"
                      onClick={deleteSelectedSeats}
                      className="text-xs text-rose-500 hover:underline flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف صندلی
                    </button>
                  </div>

                  {singleSelectedSeat ? (
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">شماره صندلی (مستقل از مکان، ≥ ۱)</label>
                        <input
                          type="number"
                          min={1}
                          value={singleSelectedSeat.seat_number}
                          onChange={(e) => updateSingleSeat(singleSelectedSeat.id, { seat_number: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">اندازه صندلی</label>
                        <input
                          type="number"
                          min={18}
                          max={64}
                          value={singleSelectedSeat.size}
                          onChange={(e) => updateSingleSeat(singleSelectedSeat.id, { size: Math.max(18, Number(e.target.value)) })}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">رنگ صندلی</label>
                        <input
                          type="color"
                          value={singleSelectedSeat.color || sectionMap.get(singleSelectedSeat.section_id)?.color || '#10B981'}
                          onChange={(e) => updateSingleSeat(singleSelectedSeat.id, { color: e.target.value })}
                          className="w-full h-8 rounded cursor-pointer border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => updateSingleSeat(singleSelectedSeat.id, { is_active: !singleSelectedSeat.is_active })}
                          className={`w-full py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1 ${
                            singleSelectedSeat.is_active
                              ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          <Ban className="w-3.5 h-3.5" />
                          {singleSelectedSeat.is_active ? 'غیرفعال کردن' : 'فعال کردن'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={bulkColor}
                          onChange={(e) => setBulkColor(e.target.value)}
                          className="w-8 h-8 rounded cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => applyBulkToSelectedSeats({ color: bulkColor })}
                          className="flex-1 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-bold"
                        >
                          اعمال رنگ به انتخاب‌شده‌ها
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={18}
                          max={64}
                          value={bulkSize}
                          onChange={(e) => setBulkSize(Number(e.target.value))}
                          className="w-20 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => applyBulkToSelectedSeats({ size: Math.max(18, bulkSize) })}
                          className="flex-1 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-bold"
                        >
                          اعمال اندازه
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={20}
                          max={120}
                          value={bulkGap}
                          onChange={(e) => setBulkGap(Math.max(20, Number(e.target.value)))}
                          className="w-20 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => applyBulkSpacingAndAlign('distribute-x')}
                          className="flex-1 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-bold flex items-center justify-center gap-1"
                        >
                          <AlignHorizontalJustifyCenter className="w-3.5 h-3.5" />
                          چینش با فاصله یکنواخت
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => applyBulkToSelectedSeats({ is_active: true })}
                          className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                        >
                          فعال‌سازی همه
                        </button>
                        <button
                          type="button"
                          onClick={() => applyBulkToSelectedSeats({ is_active: false })}
                          className="flex-1 py-1.5 rounded-lg bg-slate-600 text-white font-bold"
                        >
                          غیرفعال‌سازی همه
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 5. Selected Aisle Inspector */}
              {selectedAisle && (
                <div className="p-4 rounded-xl bg-sky-500/5 border border-sky-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-extrabold text-sky-700 dark:text-sky-400">
                      تنظیمات راهرو ({selectedAisle.orientation === 'vertical' ? 'عمودی' : 'افقی'})
                    </h4>
                    <button
                      type="button"
                      onClick={() => deleteAisle(selectedAisle.id)}
                      className="text-xs text-rose-500 hover:underline flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف راهرو
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">عنوان راهرو</label>
                      <input
                        value={selectedAisle.label}
                        onChange={(e) => updateAisle(selectedAisle.id, { label: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">عرض (px)</label>
                      <input
                        type="number"
                        min={16}
                        max={1200}
                        value={selectedAisle.width}
                        onChange={(e) => updateAisle(selectedAisle.id, { width: Math.max(16, Number(e.target.value)) })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">ارتفاع (px)</label>
                      <input
                        type="number"
                        min={16}
                        max={1200}
                        value={selectedAisle.height}
                        onChange={(e) => updateAisle(selectedAisle.id, { height: Math.max(16, Number(e.target.value)) })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Row Directory Quick List */}
              {rows.length > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-[11px] font-bold text-slate-500">فهرست ردیف‌ها ({formatNumberFa(rows.length)})</div>
                  <div className="flex flex-wrap gap-1.5">
                    {rows.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setSelectedRowId(r.id);
                          setSelectedAisleId(null);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                          selectedRowId === r.id
                            ? 'bg-amber-500 text-slate-950 border-amber-500'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {r.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              </div>
            </div>

            {/* Interactive Canvas Area (Unified Pointer Events + Touch Pinch-Zoom & Pan) */}
            <div className={`lg:col-span-8 ${mobileTab !== 'canvas' ? 'hidden lg:block' : 'block'}`}>
              <div
                ref={viewportRef}
                onPointerDown={onCanvasPointerDown}
                onPointerMove={onCanvasPointerMove}
                onPointerUp={onCanvasPointerUp}
                onPointerCancel={onCanvasPointerUp}
                className={`relative overflow-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-950 select-none touch-none ${
                  toolMode === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
                }`}
                style={{ minHeight: 500, maxHeight: 680 }}
              >
                <div
                  className="relative origin-top-left transition-transform duration-75"
                  style={{
                    width: canvasWidth,
                    height: canvasHeight,
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    backgroundImage: previewMode
                      ? 'none'
                      : 'radial-gradient(rgba(148,163,184,0.16) 1px, transparent 1px)',
                    backgroundSize: '20px 20px',
                  }}
                >
                  {/* Interactive Draggable Stage (exact same coordinate system as customer view) */}
                  {(() => {
                    const effectiveW = Math.max(40, stageWidth);
                    const effectiveH = stageShape === 'square' || stageShape === 'circle' ? effectiveW : Math.max(28, stageHeight);
                    const effectiveX = stageX != null ? stageX : Math.round((canvasWidth - effectiveW) / 2);
                    const effectiveY = stageY != null ? stageY : 12;
                    const borderRadius =
                      stageShape === 'circle'
                        ? '9999px'
                        : stageShape === 'ellipse'
                          ? '50% / 50%'
                          : stageShape === 'square'
                            ? '16px'
                            : '10px 10px 28px 28px';
                    return (
                      <div
                        onPointerDown={(e) => {
                          if (previewMode || toolMode === 'pan') return;
                          e.stopPropagation();
                          pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                          if (pointersRef.current.size > 1) return;
                          e.currentTarget.setPointerCapture?.(e.pointerId);
                          dragRef.current = {
                            type: 'stage',
                            pointerId: e.pointerId,
                            startX: e.clientX,
                            startY: e.clientY,
                            origX: effectiveX,
                            origY: effectiveY,
                          };
                        }}
                        title={previewMode ? stageLabel : 'برای جابه‌جایی صحنه بکشید و رها کنید'}
                        className={`absolute bg-gradient-to-b from-amber-500/30 to-amber-500/10 border-2 border-amber-500/50 text-amber-300 font-extrabold text-xs tracking-wide flex items-center justify-center text-center px-3 shadow-md select-none ${
                          previewMode || toolMode === 'pan' ? 'pointer-events-none' : 'cursor-move hover:ring-2 hover:ring-amber-400/60'
                        }`}
                        style={{
                          left: effectiveX,
                          top: effectiveY,
                          width: effectiveW,
                          height: effectiveH,
                          borderRadius,
                        }}
                      >
                        <span className="leading-snug pointer-events-none">{stageLabel}</span>
                      </div>
                    );
                  })()}

                  {/* Independent Aisles (never clickable as seats, never seat #0) */}
                  {aisles.map((aisle) => {
                    const isSel = selectedAisleId === aisle.id && !previewMode;
                    return (
                      <div
                        key={aisle.id}
                        onPointerDown={(e) => {
                          if (previewMode || toolMode === 'pan') return;
                          e.stopPropagation();
                          pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                          if (pointersRef.current.size > 1) return;
                          setSelectedAisleId(aisle.id);
                          setSelectedRowId(null);
                          setSelectedSeatIds([]);
                          dragRef.current = {
                            type: 'aisle',
                            pointerId: e.pointerId,
                            id: aisle.id,
                            startX: e.clientX,
                            startY: e.clientY,
                            origX: aisle.x,
                            origY: aisle.y,
                          };
                        }}
                        className={`absolute rounded-xl flex items-center justify-center border border-dashed transition-colors ${
                          isSel
                            ? 'bg-sky-500/20 border-sky-400 ring-2 ring-sky-400/40 cursor-move'
                            : 'bg-slate-800/35 border-slate-600/50 hover:border-sky-400/60'
                        }`}
                        style={{
                          left: aisle.x,
                          top: aisle.y,
                          width: aisle.width,
                          height: aisle.height,
                        }}
                      >
                        <span
                          className="text-[10px] font-bold text-slate-400 select-none pointer-events-none whitespace-nowrap"
                          style={{
                            transform: aisle.orientation === 'vertical' ? 'rotate(-90deg)' : 'none',
                          }}
                        >
                          {aisle.label || 'راهرو'}
                        </span>
                      </div>
                    );
                  })}

                  {/* Row Drag Handles & Custom Row Names */}
                  {rows.map((row) => {
                    const isRowSel = selectedRowId === row.id && !previewMode;
                    return (
                      <div
                        key={row.id}
                        onPointerDown={(e) => {
                          if (previewMode || toolMode === 'pan') return;
                          e.stopPropagation();
                          pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                          if (pointersRef.current.size > 1) return;
                          setSelectedRowId(row.id);
                          setSelectedAisleId(null);
                          if (toolMode === 'multi') {
                            selectAllSeatsInRow(row.id);
                            return;
                          }
                          const origSeats: Record<string, { x: number; y: number }> = {};
                          seats
                            .filter((s) => s.row_id === row.id)
                            .forEach((s) => {
                              origSeats[s.id] = { x: s.x, y: s.y };
                            });
                          dragRef.current = {
                            type: 'row',
                            pointerId: e.pointerId,
                            id: row.id,
                            startX: e.clientX,
                            startY: e.clientY,
                            origRowX: row.x,
                            origRowY: row.y,
                            origSeats,
                          };
                        }}
                        title={`ردیف ${row.name} — برای جابه‌جایی کل ردیف بکشید (در حالت چندتایی: انتخاب کل ردیف)`}
                        className={`absolute -translate-x-full pr-2.5 flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                          previewMode
                            ? 'text-slate-400'
                            : isRowSel
                              ? 'bg-amber-500 text-slate-950 cursor-move shadow-lg'
                              : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700 cursor-move'
                        } ${!row.is_active ? 'opacity-40 line-through' : ''}`}
                        style={{
                          left: Math.max(68, row.x - 10),
                          top: row.y + 1,
                        }}
                      >
                        {!previewMode && <Move className="w-3 h-3 shrink-0" />}
                        <span className="whitespace-nowrap">{row.name}</span>
                      </div>
                    );
                  })}

                  {/* Individual Real Seats (Strictly >= 1, NEVER 0) */}
                  {seats.map((seat) => {
                    const row = rowMap.get(seat.row_id);
                    const sec = sectionMap.get(seat.section_id);
                    const isSel = selectedSeatIds.includes(seat.id) && !previewMode;
                    const isSearchMatch = searchMatches.has(seat.id);
                    const active = seat.is_active && row?.is_active !== false;
                    const bgColor = seat.color || sec?.color || '#10B981';

                    return (
                      <div
                        key={seat.id}
                        onPointerDown={(e) => {
                          if (previewMode || toolMode === 'pan') return;
                          e.stopPropagation();
                          pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                          if (pointersRef.current.size > 1) return;
                          setSelectedAisleId(null);
                          setSelectedRowId(seat.row_id);
                          let nextSelected: string[];
                          if (toolMode === 'multi' || e.shiftKey || e.metaKey || e.ctrlKey) {
                            nextSelected = selectedSeatIds.includes(seat.id)
                              ? selectedSeatIds.filter((id) => id !== seat.id)
                              : [...selectedSeatIds, seat.id];
                            setSelectedSeatIds(nextSelected);
                            if (toolMode === 'multi') return; // In multi-select touch mode, tap toggles selection without accidental drag
                          } else if (selectedSeatIds.includes(seat.id)) {
                            nextSelected = selectedSeatIds;
                          } else {
                            nextSelected = [seat.id];
                          }
                          setSelectedSeatIds(nextSelected);

                          const origSeats: Record<string, { x: number; y: number }> = {};
                          seats
                            .filter((s) => nextSelected.includes(s.id))
                            .forEach((s) => {
                              origSeats[s.id] = { x: s.x, y: s.y };
                            });
                          dragRef.current = {
                            type: 'seats',
                            pointerId: e.pointerId,
                            ids: nextSelected,
                            startX: e.clientX,
                            startY: e.clientY,
                            origSeats,
                          };
                        }}
                        title={`${sec?.name || ''} · ردیف ${row?.name || ''} · صندلی ${seat.seat_number}`}
                        className={`absolute rounded-lg flex items-center justify-center font-extrabold text-[10px] tabular-nums transition-shadow ${
                          previewMode ? 'cursor-default' : toolMode === 'multi' ? 'cursor-pointer' : 'cursor-move'
                        } ${isSel ? 'ring-2 ring-white shadow-lg z-20 scale-105' : 'z-10'} ${
                          isSearchMatch ? 'ring-2 ring-amber-400 animate-pulse z-30' : ''
                        }`}
                        style={{
                          left: seat.x,
                          top: seat.y,
                          width: seat.size || 28,
                          height: seat.size || 28,
                          transform: seat.rotation ? `rotate(${seat.rotation}deg)` : undefined,
                          backgroundColor: active ? bgColor : '#1E293B',
                          color: active ? '#FFFFFF' : '#64748B',
                          opacity: active ? 1 : 0.45,
                        }}
                      >
                        {seat.seat_number}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Touch-Friendly Directional Nudge Bar (Visible when any seat, row, or aisle is selected) */}
              {!previewMode && (selectedSeatIds.length > 0 || selectedRowId || selectedAisleId) && (
                <div className="mt-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                    <span>جابه‌جایی دقیق:</span>
                    <button
                      type="button"
                      onClick={() => nudgeSelection(0, -nudgeStep)}
                      className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:border-amber-500"
                      title="بالا"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeSelection(0, nudgeStep)}
                      className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:border-amber-500"
                      title="پایین"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeSelection(nudgeStep, 0)}
                      className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:border-amber-500"
                      title="راست"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeSelection(-nudgeStep, 0)}
                      className="w-9 h-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:border-amber-500"
                      title="چپ"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setNudgeStep((s) => (s === 4 ? 16 : 4))}
                      className="px-2.5 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold tabular-nums"
                    >
                      گام {formatNumberFa(nudgeStep)}px
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedRowId && (
                      <button
                        type="button"
                        onClick={() => selectAllSeatsInRow(selectedRowId)}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-bold"
                      >
                        انتخاب کل ردیف
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMobileTab('inspector')}
                      className="lg:hidden px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-[11px] font-bold"
                    >
                      ویرایش ویژگی‌ها
                    </button>
                  </div>
                </div>
              )}

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>
                  در موبایل و تبلت با دو انگشت زوم و حرکت کنید یا از دکمه‌های «انتخاب چندتایی (لمسی)» و «پیمایش نقشه» استفاده نمایید. در دسکتاپ نیز Shift+کلیک و Drag & Drop فعال است.
                </span>
                <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                  قیمت‌گذاری و قفل دائمی صندلی‌ها به صورت مستقل در هر رویداد انجام می‌شود
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
