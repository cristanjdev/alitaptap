import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { isIsoDate, manilaDay } from '../../shared/dates.ts';
import { locale, useT } from '../i18n.ts';
import { usePresence } from '../lib/hooks.ts';
import { Icon } from './Icon.tsx';

export interface DatePickerProps {
  id?: string;
  /** ISO date string YYYY-MM-DD, or empty string when unset. */
  value: string;
  onChange: (iso: string) => void;
  /** Allow switching to a year-only selection directly inside the popover. */
  allowYearOnly?: boolean;
  /** Whether the current value is a year-only selection. */
  yearOnly?: boolean;
  /** Four-digit year string (e.g. "2022") when `yearOnly` is active. */
  yearValue?: string;
  onSelectYearOnly?: (year: string) => void;
  onClear?: () => void;
  /** Earliest selectable ISO date (inclusive). */
  min?: string;
  /** Latest selectable ISO date (inclusive). */
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

type View = 'days' | 'months' | 'years';
type PickerMode = 'day' | 'year';

interface Parts {
  year: number;
  month: number; // 0-indexed (0..11)
  day: number;
}

function parseIso(iso: string | undefined): Parts | null {
  if (!iso || !isIsoDate(iso)) return null;
  const [year, month, day] = iso.split('-').map(Number);
  return { year: year!, month: month! - 1, day: day! };
}

function toIso(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

function clampIso(iso: string, min?: string, max?: string): string {
  if (min && iso < min) return min;
  if (max && iso > max) return max;
  return iso;
}

function monthRange(year: number, month: number): { start: string; end: string } {
  return {
    start: toIso(year, month, 1),
    end: toIso(year, month, daysInMonth(year, month)),
  };
}

function isMonthDisabled(year: number, month: number, min?: string, max?: string): boolean {
  const { start, end } = monthRange(year, month);
  if (min && end < min) return true;
  if (max && start > max) return true;
  return false;
}

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + month + delta;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

function shiftIsoDays(iso: string, delta: number): string {
  const p = parseIso(iso);
  if (!p) return iso;
  const d = new Date(Date.UTC(p.year, p.month, p.day + delta));
  return d.toISOString().slice(0, 10);
}

interface DayCell {
  iso: string;
  day: number;
  outside: boolean;
  disabled: boolean;
}

function buildCalendarGrid(year: number, month: number, min?: string, max?: string): DayCell[] {
  const firstDow = new Date(Date.UTC(year, month, 1)).getUTCDay(); // 0 = Sun
  const totalDays = daysInMonth(year, month);
  const prev = shiftMonth(year, month, -1);
  const prevDays = daysInMonth(prev.year, prev.month);
  const next = shiftMonth(year, month, 1);

  const cells: DayCell[] = [];

  for (let i = firstDow - 1; i >= 0; i--) {
    const day = prevDays - i;
    const iso = toIso(prev.year, prev.month, day);
    cells.push({
      iso,
      day,
      outside: true,
      disabled: Boolean((min && iso < min) || (max && iso > max)),
    });
  }

  for (let day = 1; day <= totalDays; day++) {
    const iso = toIso(year, month, day);
    cells.push({
      iso,
      day,
      outside: false,
      disabled: Boolean((min && iso < min) || (max && iso > max)),
    });
  }

  const remaining = 42 - cells.length;
  for (let day = 1; day <= remaining; day++) {
    const iso = toIso(next.year, next.month, day);
    cells.push({
      iso,
      day,
      outside: true,
      disabled: Boolean((min && iso < min) || (max && iso > max)),
    });
  }

  return cells;
}

const MOBILE_BREAKPOINT = 600;
const POPOVER_WIDTH = 312;
const POPOVER_EST_HEIGHT = 382;

/**
 * Reusable, responsive custom date picker aligned with Alitaptap's editorial theme.
 * Supports Days / Months / Years quick navigation, dynamic viewport-aware placement
 * on desktop/tablet, centered sheet presentation on phones, and full keyboard navigation.
 */
export function DatePicker({
  id,
  value,
  onChange,
  allowYearOnly = false,
  yearOnly = false,
  yearValue = '',
  onSelectYearOnly,
  onClear,
  min,
  max,
  placeholder,
  disabled = false,
  className,
  ariaLabel,
}: DatePickerProps) {
  const { t, lang } = useT();
  const loc = locale(lang);
  const todayIso = useMemo(() => manilaDay(), []);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const activeYearRef = useRef<HTMLButtonElement>(null);

  const [open, setOpen] = useState(false);
  const { present, state: popoverState } = usePresence(open, 170);
  const [openAbove, setOpenAbove] = useState(false);
  const [mode, setMode] = useState<PickerMode>(allowYearOnly && yearOnly ? 'year' : 'day');
  const [view, setView] = useState<View>('days');
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= MOBILE_BREAKPOINT : false,
  );
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({});

  const initialFocusIso = useMemo(() => {
    if (isIsoDate(value)) return value;
    return clampIso(todayIso, min, max);
  }, [value, todayIso, min, max]);

  const initialParts = useMemo(
    () => parseIso(initialFocusIso) ?? parseIso(todayIso)!,
    [initialFocusIso, todayIso],
  );

  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month);
  const [focusedIso, setFocusedIso] = useState(initialFocusIso);

  const minParts = useMemo(() => parseIso(min), [min]);
  const maxParts = useMemo(() => parseIso(max), [max]);
  const minYear = minParts?.year ?? 1900;
  const maxYear = maxParts?.year ?? Math.max(initialParts.year + 20, Number(todayIso.slice(0, 4)) + 10);

  const years = useMemo(() => {
    const list: number[] = [];
    for (let y = maxYear; y >= minYear; y--) list.push(y);
    return list;
  }, [minYear, maxYear]);

  const weekdays = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(loc, { weekday: 'short', timeZone: 'UTC' });
    return Array.from({ length: 7 }, (_, i) => {
      const label = fmt.format(new Date(Date.UTC(2024, 0, 7 + i)));
      return label.slice(0, 2);
    });
  }, [loc]);

  const monthNames = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(loc, { month: 'short', timeZone: 'UTC' });
    return Array.from({ length: 12 }, (_, m) => fmt.format(new Date(Date.UTC(2024, m, 1))));
  }, [loc]);

  const monthHeading = useMemo(
    () =>
      new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(Date.UTC(viewYear, viewMonth, 1)),
      ),
    [loc, viewYear, viewMonth],
  );

  const formattedValue = useMemo(() => {
    if (allowYearOnly && yearOnly) return yearValue;
    if (!isIsoDate(value)) return '';
    return new Intl.DateTimeFormat(loc, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${value}T00:00:00Z`));
  }, [allowYearOnly, yearOnly, yearValue, value, loc]);

  const hasValue = Boolean(allowYearOnly && yearOnly ? yearValue : value);

  const cells = useMemo(
    () => buildCalendarGrid(viewYear, viewMonth, min, max),
    [viewYear, viewMonth, min, max],
  );

  const prevMonthTarget = shiftMonth(viewYear, viewMonth, -1);
  const nextMonthTarget = shiftMonth(viewYear, viewMonth, 1);
  const canPrevMonth = !isMonthDisabled(prevMonthTarget.year, prevMonthTarget.month, min, max);
  const canNextMonth = !isMonthDisabled(nextMonthTarget.year, nextMonthTarget.month, min, max);
  const canPrevYear = viewYear > minYear;
  const canNextYear = viewYear < maxYear;
  const todayDisabled = Boolean((min && todayIso < min) || (max && todayIso > max));

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const mobile = window.innerWidth <= MOBILE_BREAKPOINT;
    setIsMobile(mobile);
    if (mobile || !triggerRef.current) {
      setPopoverStyle({});
      return;
    }

    const rect = triggerRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(POPOVER_WIDTH, vw - 24);
    const height = dialogRef.current?.offsetHeight || POPOVER_EST_HEIGHT;

    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const above = spaceBelow < height && spaceAbove >= Math.min(height, spaceBelow + 40);
    setOpenAbove(above);

    const left = Math.max(12, Math.min(rect.left, vw - width - 12));
    if (above) {
      setPopoverStyle({
        width,
        left,
        bottom: Math.max(12, vh - rect.top + 8),
        top: 'auto',
      });
    } else {
      const top = Math.min(rect.bottom + 8, Math.max(12, vh - height - 12));
      setPopoverStyle({
        width,
        left,
        top,
        bottom: 'auto',
      });
    }
  }, []);

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const openPicker = useCallback(() => {
    if (disabled) return;
    const targetIso = isIsoDate(value) ? value : clampIso(todayIso, min, max);
    const parts = parseIso(targetIso) ?? parseIso(todayIso)!;
    const parsedYearOnly = allowYearOnly && yearOnly && /^\d{4}$/.test(yearValue) ? Number(yearValue) : null;
    setViewYear(parsedYearOnly ?? parts.year);
    setViewMonth(parts.month);
    setFocusedIso(targetIso);
    setMode(allowYearOnly && yearOnly ? 'year' : 'day');
    setView('days');
    setOpen(true);
  }, [disabled, value, todayIso, min, max, allowYearOnly, yearOnly, yearValue]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, view, mode, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => updatePosition();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (dialogRef.current?.contains(target)) return;
      close(false);
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
      }
    };
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close, updatePosition]);

  useEffect(() => {
    if (open && (mode === 'year' || view === 'years')) {
      requestAnimationFrame(() => {
        activeYearRef.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
      });
    }
  }, [open, view, mode]);

  const selectDate = (iso: string) => {
    if ((min && iso < min) || (max && iso > max)) return;
    onChange(iso);
    close(true);
  };

  const selectYearOnly = (y: number) => {
    if (onSelectYearOnly) onSelectYearOnly(String(y));
    close(true);
  };

  const moveDayFocus = (deltaDays: number) => {
    const nextIso = clampIso(shiftIsoDays(focusedIso, deltaDays), min, max);
    const parts = parseIso(nextIso);
    if (!parts) return;
    setFocusedIso(nextIso);
    setViewYear(parts.year);
    setViewMonth(parts.month);
    requestAnimationFrame(() => {
      const btn = dialogRef.current?.querySelector<HTMLButtonElement>(`[data-iso="${nextIso}"]`);
      btn?.focus();
    });
  };

  const onGridKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (view !== 'days') return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveDayFocus(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveDayFocus(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveDayFocus(-7);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveDayFocus(7);
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      if (canPrevMonth) {
        setViewYear(prevMonthTarget.year);
        setViewMonth(prevMonthTarget.month);
      }
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      if (canNextMonth) {
        setViewYear(nextMonthTarget.year);
        setViewMonth(nextMonthTarget.month);
      }
    }
  };

  const popover = present ? (
    <>
      {isMobile && (
        <div
          className="date-picker-backdrop"
          data-state={popoverState}
          aria-hidden="true"
          onClick={() => close(false)}
        />
      )}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal={isMobile ? 'true' : undefined}
        aria-label={ariaLabel || t('datePicker.dialogLabel')}
        className={isMobile ? 'date-picker-popover mobile' : 'date-picker-popover'}
        data-state={popoverState}
        data-side={openAbove ? 'top' : 'bottom'}
        style={isMobile ? undefined : popoverStyle}
      >
        {allowYearOnly && (
          <div className="date-picker-mode" role="tablist" aria-label={t('datePicker.dialogLabel')}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'day'}
              className={mode === 'day' ? 'date-picker-mode-btn active' : 'date-picker-mode-btn'}
              onClick={() => {
                setMode('day');
                setView('days');
              }}
            >
              {t('datePicker.exactDay')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'year'}
              className={mode === 'year' ? 'date-picker-mode-btn active' : 'date-picker-mode-btn'}
              onClick={() => setMode('year')}
            >
              {t('datePicker.yearOnly')}
            </button>
          </div>
        )}

        <div key={`${mode}-${view}`} className="date-picker-view">
        {mode === 'year' ? (
          <>
            <div className="date-picker-head">
              <span className="date-picker-year-heading">{t('datePicker.chooseYear')}</span>
              <span className="date-picker-range-hint">
                {minYear}–{maxYear}
              </span>
            </div>
            <div className="date-picker-years">
              {years.map((y) => {
                const isSelectedYear = yearOnly && yearValue === String(y);
                const isScrollTarget = isSelectedYear || (!yearOnly && y === viewYear);
                return (
                  <button
                    key={y}
                    ref={isScrollTarget ? activeYearRef : undefined}
                    type="button"
                    className={isSelectedYear ? 'date-picker-cell active' : 'date-picker-cell'}
                    aria-pressed={isSelectedYear}
                    onClick={() => selectYearOnly(y)}
                  >
                    {y}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div className="date-picker-head">
              {view === 'days' && (
                <>
                  <button
                    type="button"
                    className="date-picker-title-btn"
                    onClick={() => setView('months')}
                    aria-label={t('datePicker.chooseMonthYear')}
                  >
                    <span>{monthHeading}</span>
                    <Icon name="chevron-down" size={15} />
                  </button>
                  <div className="date-picker-nav">
                    <button
                      type="button"
                      className="date-picker-nav-btn"
                      aria-label={t('datePicker.prevMonth')}
                      disabled={!canPrevMonth}
                      onClick={() => {
                        setViewYear(prevMonthTarget.year);
                        setViewMonth(prevMonthTarget.month);
                      }}
                    >
                      <Icon name="chevron-left" size={16} />
                    </button>
                    <button
                      type="button"
                      className="date-picker-nav-btn"
                      aria-label={t('datePicker.nextMonth')}
                      disabled={!canNextMonth}
                      onClick={() => {
                        setViewYear(nextMonthTarget.year);
                        setViewMonth(nextMonthTarget.month);
                      }}
                    >
                      <Icon name="chevron-right" size={16} />
                    </button>
                  </div>
                </>
              )}

              {view === 'months' && (
                <>
                  <button
                    type="button"
                    className="date-picker-title-btn"
                    onClick={() => setView('years')}
                    aria-label={t('datePicker.chooseYear')}
                  >
                    <span>{viewYear}</span>
                    <Icon name="chevron-down" size={15} />
                  </button>
                  <div className="date-picker-nav">
                    <button
                      type="button"
                      className="date-picker-nav-btn"
                      aria-label={t('datePicker.prevYear')}
                      disabled={!canPrevYear}
                      onClick={() => setViewYear((y) => Math.max(minYear, y - 1))}
                    >
                      <Icon name="chevron-left" size={16} />
                    </button>
                    <button
                      type="button"
                      className="date-picker-nav-btn"
                      aria-label={t('datePicker.nextYear')}
                      disabled={!canNextYear}
                      onClick={() => setViewYear((y) => Math.min(maxYear, y + 1))}
                    >
                      <Icon name="chevron-right" size={16} />
                    </button>
                  </div>
                </>
              )}

              {view === 'years' && (
                <>
                  <button
                    type="button"
                    className="date-picker-title-btn"
                    onClick={() => setView('days')}
                    aria-label={t('datePicker.backToDays')}
                  >
                    <Icon name="chevron-left" size={15} />
                    <span>{monthHeading}</span>
                  </button>
                  <span className="date-picker-range-hint">
                    {minYear}–{maxYear}
                  </span>
                </>
              )}
            </div>

            {view === 'days' && (
              <div className="date-picker-calendar" onKeyDown={onGridKeyDown}>
                <div className="date-picker-weekdays" aria-hidden="true">
                  {weekdays.map((wd, i) => (
                    <span key={i}>{wd}</span>
                  ))}
                </div>
                <div className="date-picker-days" role="grid">
                  {cells.map((cell) => {
                    const isSelected = !yearOnly && cell.iso === value;
                    const isToday = cell.iso === todayIso;
                    const isTabbable = cell.iso === focusedIso;
                    const cls = [
                      'date-picker-day',
                      cell.outside ? 'outside' : '',
                      isSelected ? 'selected' : '',
                      isToday ? 'today' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        data-iso={cell.iso}
                        className={cls}
                        disabled={cell.disabled}
                        tabIndex={isTabbable ? 0 : -1}
                        aria-pressed={isSelected}
                        aria-current={isToday ? 'date' : undefined}
                        onClick={() => selectDate(cell.iso)}
                        onFocus={() => setFocusedIso(cell.iso)}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {view === 'months' && (
              <div className="date-picker-months">
                {monthNames.map((label, m) => {
                  const disabledMonth = isMonthDisabled(viewYear, m, min, max);
                  const isCurrent = m === viewMonth;
                  return (
                    <button
                      key={m}
                      type="button"
                      className={isCurrent ? 'date-picker-cell active' : 'date-picker-cell'}
                      disabled={disabledMonth}
                      onClick={() => {
                        setViewMonth(m);
                        setView('days');
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            {view === 'years' && (
              <div className="date-picker-years">
                {years.map((y) => {
                  const isCurrent = y === viewYear;
                  return (
                    <button
                      key={y}
                      ref={isCurrent ? activeYearRef : undefined}
                      type="button"
                      className={isCurrent ? 'date-picker-cell active' : 'date-picker-cell'}
                      onClick={() => {
                        setViewYear(y);
                        // Keep viewMonth within valid bounds for the newly selected year.
                        if (isMonthDisabled(y, viewMonth, min, max)) {
                          const firstValid = Array.from({ length: 12 }, (_, m) => m).find(
                            (m) => !isMonthDisabled(y, m, min, max),
                          );
                          if (firstValid !== undefined) setViewMonth(firstValid);
                        }
                        setView('months');
                      }}
                    >
                      {y}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
        </div>

        <div className="date-picker-foot">
          <button
            type="button"
            className="date-picker-foot-btn"
            disabled={!hasValue}
            onClick={() => {
              if (onClear) onClear();
              else onChange('');
              close(true);
            }}
          >
            {t('datePicker.clear')}
          </button>
          {mode === 'day' && (
            <button
              type="button"
              className="date-picker-foot-btn primary"
              disabled={todayDisabled}
              onClick={() => selectDate(todayIso)}
            >
              {t('datePicker.today')}
            </button>
          )}
        </div>
      </div>
    </>
  ) : null;

  return (
    <div className={className ? `date-picker ${className}` : 'date-picker'}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        data-field-control="true"
        className={open ? 'date-picker-trigger open' : 'date-picker-trigger'}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openPicker())}
      >
        <span className={formattedValue ? 'date-picker-value' : 'date-picker-placeholder'}>
          {formattedValue || placeholder || t('datePicker.placeholder')}
        </span>
        <Icon name="calendar" size={18} className="date-picker-icon" />
      </button>
      {popover && typeof document !== 'undefined' ? createPortal(popover, document.body) : null}
    </div>
  );
}
