import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatYmdToDmy, normalizeExcelDateToYmd } from '../lib/spreadsheetImport';

interface DmyDateInputProps {
  value: string; // YYYY-MM-DD
  onChange: (nextYmd: string) => void;
  onlyFriday?: boolean;
  disablePastDates?: boolean;
  usedDates?: string[];
  onDuplicateDate?: (ymd: string) => void;
  className?: string;
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const WEEKDAY_HEADERS_ID = ['Ahd', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function parseYmdParts(ymd: string): { year: number; month: number; day: number } | null {
  const m = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function toYmd(year: number, monthIndex0: number, day: number): string {
  return `${year}-${String(monthIndex0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isFridayYmd(ymd: string): boolean {
  const parts = parseYmdParts(ymd);
  if (!parts) return false;
  return new Date(parts.year, parts.month - 1, parts.day).getDay() === 5;
}

export function DmyDateInput({
  value,
  onChange,
  onlyFriday = false,
  disablePastDates = false,
  usedDates = [],
  onDuplicateDate,
  className = '',
}: DmyDateInputProps) {
  const [text, setText] = useState<string>(() => formatYmdToDmy(value));
  const [open, setOpen] = useState(false);
  const [invalidFridayHint, setInvalidFridayHint] = useState(false);
  const [pastDateHint, setPastDateHint] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  const usedDateSet = useMemo(() => new Set(usedDates.filter(Boolean)), [usedDates]);

  const initialParts = parseYmdParts(value);
  const now = new Date();
  const [viewYear, setViewYear] = useState<number>(
    initialParts?.year ?? now.getFullYear()
  );
  const [viewMonth, setViewMonth] = useState<number>(
    initialParts ? initialParts.month - 1 : now.getMonth()
  );

  const [popoverCoords, setPopoverCoords] = useState<{
    top: number;
    left: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setText(formatYmdToDmy(value));
  }, [value]);

  const updatePopoverPosition = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popoverWidth = 272;
    const popoverHeight =
      onlyFriday || disablePastDates || duplicateWarning ? 336 : 292;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < popoverHeight + 12 && rect.top > popoverHeight + 12;

    const top = openUpward
      ? Math.max(8, rect.top - popoverHeight - 6)
      : Math.min(window.innerHeight - popoverHeight - 8, rect.bottom + 6);
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - popoverWidth - 8)
    );
    setPopoverCoords({ top, left });
  }, [onlyFriday, disablePastDates, duplicateWarning]);

  function openCalendar() {
    const parts = parseYmdParts(value);
    const fallback = new Date();
    setViewYear(parts?.year ?? fallback.getFullYear());
    setViewMonth(parts ? parts.month - 1 : fallback.getMonth());
    setInvalidFridayHint(false);
    setPastDateHint(false);
    setDuplicateWarning(null);
    setOpen(true);
  }

  useLayoutEffect(() => {
    if (!open) return;
    updatePopoverPosition();
  }, [open, updatePopoverPosition]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    const handleScrollOrResize = () => {
      updatePopoverPosition();
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, updatePopoverPosition]);

  function triggerDuplicateNotice(ymd: string) {
    const dmy = formatYmdToDmy(ymd);
    setDuplicateWarning(`Tanggal ${dmy} sudah ditetapkan.`);
    onDuplicateDate?.(ymd);
  }

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const todayStr = toYmd(now.getFullYear(), now.getMonth(), now.getDate());

  function handleTextChange(raw: string) {
    setText(raw);
    setInvalidFridayHint(false);
    setPastDateHint(false);
    setDuplicateWarning(null);
    const trimmed = raw.trim();
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) {
      const parsed = normalizeExcelDateToYmd(trimmed);
      if (parsed) {
        if (disablePastDates && parsed < todayStr) {
          setPastDateHint(true);
          return;
        }
        if (onlyFriday && !isFridayYmd(parsed)) {
          setInvalidFridayHint(true);
          return;
        }
        if (usedDateSet.has(parsed)) {
          triggerDuplicateNotice(parsed);
          return;
        }
        onChange(parsed);
        const parts = parseYmdParts(parsed);
        if (parts) {
          setViewYear(parts.year);
          setViewMonth(parts.month - 1);
        }
      }
    }
  }

  function handleBlur() {
    const parsed = normalizeExcelDateToYmd(text);
    if (
      parsed &&
      (!disablePastDates || parsed >= todayStr) &&
      (!onlyFriday || isFridayYmd(parsed))
    ) {
      if (usedDateSet.has(parsed)) {
        triggerDuplicateNotice(parsed);
        setText(formatYmdToDmy(value));
        return;
      }
      onChange(parsed);
      setText(formatYmdToDmy(parsed));
      setInvalidFridayHint(false);
      setPastDateHint(false);
      setDuplicateWarning(null);
    } else {
      if (parsed && disablePastDates && parsed < todayStr) {
        setPastDateHint(true);
      } else if (parsed && onlyFriday && !isFridayYmd(parsed)) {
        setInvalidFridayHint(true);
      }
      setText(formatYmdToDmy(value));
    }
  }

  function prevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  const calendarCells: Array<number | null> = [];
  for (let i = 0; i < firstDayOfMonth; i++) {
    calendarCells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    calendarCells.push(d);
  }

  return (
    <div ref={containerRef} className={`relative inline-flex flex-col ${className}`}>
      <div className="relative inline-flex items-center w-full">
        <input
          type="text"
          inputMode="numeric"
          maxLength={10}
          placeholder="DD/MM/YYYY"
          value={text}
          onClick={() => {
            if (!open) openCalendar();
          }}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={handleBlur}
          className={`w-full rounded-lg bg-slate-950 border pl-3 pr-8 py-1.5 text-xs font-mono-tabular text-white ${
            duplicateWarning || invalidFridayHint || pastDateHint
              ? 'border-amber-500'
              : 'border-slate-700'
          }`}
        />
        <button
          type="button"
          onClick={() => (open ? setOpen(false) : openCalendar())}
          title={
            onlyFriday
              ? "Pilih tanggal hari Jum'at dari kalender"
              : 'Pilih tanggal dari kalender'
          }
          aria-label={
            onlyFriday
              ? "Pilih tanggal hari Jum'at dari kalender"
              : 'Pilih tanggal dari kalender'
          }
          className="absolute right-2 text-slate-400 hover:text-emerald-400 cursor-pointer"
        >
          <Calendar className="w-3.5 h-3.5" />
        </button>
      </div>

      {pastDateHint && (
        <span className="text-[11px] text-amber-400 mt-1">
          Tidak dapat memilih tanggal yang sudah terlewat.
        </span>
      )}

      {invalidFridayHint && !pastDateHint && (
        <span className="text-[11px] text-amber-400 mt-1">
          Hanya tanggal hari Jum&apos;at yang diperbolehkan.
        </span>
      )}

      {duplicateWarning && (
        <span className="text-[11px] text-amber-400 mt-1 font-medium">
          {duplicateWarning}
        </span>
      )}

      {open &&
        popoverCoords &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: popoverCoords.top,
              left: popoverCoords.left,
              width: 272,
              zIndex: 9999,
            }}
            className="rounded-xl border border-slate-700 bg-slate-900 shadow-2xl p-3 text-slate-100 select-none"
          >
            {/* Header Month & Year Navigation */}
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <button
                type="button"
                onClick={prevMonth}
                aria-label="Bulan sebelumnya"
                className="p-1.5 rounded-lg border border-slate-800 bg-slate-950/70 hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-xs font-semibold text-white tracking-wide">
                {MONTH_NAMES_ID[viewMonth]} {viewYear}
              </div>
              <button
                type="button"
                onClick={nextMonth}
                aria-label="Bulan berikutnya"
                className="p-1.5 rounded-lg border border-slate-800 bg-slate-950/70 hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Weekday Names */}
            <div className="grid grid-cols-7 gap-1 mb-1.5">
              {WEEKDAY_HEADERS_ID.map((w, idx) => (
                <div
                  key={w}
                  className={`text-center text-[10px] font-semibold uppercase py-1 ${
                    onlyFriday && idx === 5
                      ? 'text-emerald-400'
                      : onlyFriday
                        ? 'text-slate-600'
                        : 'text-slate-400'
                  }`}
                >
                  {w}
                </div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((day, idx) => {
                if (day === null) {
                  return <div key={`empty-${idx}`} className="h-8" />;
                }
                const cellYmd = toYmd(viewYear, viewMonth, day);
                const weekday = new Date(viewYear, viewMonth, day).getDay();
                const isFriday = weekday === 5;
                const isPast = disablePastDates && cellYmd < todayStr;
                const isDisabled = (onlyFriday && !isFriday) || isPast;
                const isSelected = cellYmd === value;
                const isAlreadyUsed = !isSelected && usedDateSet.has(cellYmd);
                const isToday = cellYmd === todayStr;

                return (
                  <button
                    key={cellYmd}
                    type="button"
                    disabled={isDisabled}
                    title={
                      isPast
                        ? 'Tanggal sudah terlewat'
                        : isAlreadyUsed
                          ? `Tanggal ${formatYmdToDmy(cellYmd)} sudah ditetapkan`
                          : undefined
                    }
                    onClick={() => {
                      if (isDisabled) return;
                      if (isAlreadyUsed) {
                        triggerDuplicateNotice(cellYmd);
                        return;
                      }
                      onChange(cellYmd);
                      setText(formatYmdToDmy(cellYmd));
                      setInvalidFridayHint(false);
                      setPastDateHint(false);
                      setDuplicateWarning(null);
                      setOpen(false);
                    }}
                    className={`h-8 w-full rounded-lg text-xs font-mono-tabular flex items-center justify-center transition-colors ${
                      isSelected
                        ? 'bg-emerald-600 text-white font-bold ring-1 ring-emerald-400 cursor-pointer'
                        : isDisabled
                          ? 'text-slate-600 opacity-30 cursor-not-allowed'
                          : isAlreadyUsed
                            ? 'bg-amber-950/50 border border-amber-500/50 text-amber-300 hover:bg-amber-900/60 font-semibold cursor-pointer'
                            : onlyFriday && isFriday
                              ? 'bg-emerald-950/60 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-600 hover:text-white font-semibold cursor-pointer'
                              : isToday
                                ? 'border border-slate-500 text-white hover:bg-slate-800 cursor-pointer'
                                : 'text-slate-200 hover:bg-slate-800 cursor-pointer'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>

            {duplicateWarning ? (
              <div className="mt-2.5 pt-2 border-t border-slate-800 text-[11px] text-amber-400 text-center font-medium">
                {duplicateWarning}
              </div>
            ) : onlyFriday && disablePastDates ? (
              <div className="mt-2.5 pt-2 border-t border-slate-800 text-[11px] text-emerald-400 text-center">
                Hanya hari Jum&apos;at mulai hari ini
              </div>
            ) : onlyFriday ? (
              <div className="mt-2.5 pt-2 border-t border-slate-800 text-[11px] text-emerald-400 text-center">
                Hanya dapat memilih hari Jum&apos;at
              </div>
            ) : disablePastDates ? (
              <div className="mt-2.5 pt-2 border-t border-slate-800 text-[11px] text-slate-400 text-center">
                Tanggal yang sudah terlewat tidak dapat dipilih
              </div>
            ) : null}
          </div>,
          document.body
        )}
    </div>
  );
}
