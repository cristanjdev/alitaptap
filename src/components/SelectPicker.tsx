import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { usePresence } from '../lib/hooks.ts';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectOptionGroup {
  label: string;
  options: readonly SelectOption[];
}

export interface SelectPickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** Flat options (rendered above any groups). */
  options?: readonly SelectOption[];
  /** Grouped options rendered under labelled sections. */
  groups?: readonly SelectOptionGroup[];
  placeholder?: string;
  disabled?: boolean;
  /** Enables a filter input inside the dropdown. Defaults to true when there are 12+ options. */
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  ariaLabel?: string;
}

const MOBILE_BREAKPOINT = 600;
const POPOVER_MAX_HEIGHT = 320;

interface FlatEntry {
  option: SelectOption;
  group?: string;
}

/**
 * Reusable, responsive custom select picker shared across public and admin pages.
 * Supports flat and grouped options, dynamic viewport-aware portal placement on desktop,
 * modal sheet presentation on mobile, optional search filtering, and full keyboard navigation.
 */
export function SelectPicker({
  id,
  value,
  onChange,
  options = [],
  groups = [],
  placeholder = 'Choose…',
  disabled = false,
  searchable,
  searchPlaceholder = 'Search…',
  emptyText = 'No matches',
  className,
  ariaLabel,
}: SelectPickerProps) {
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const { present, state: popoverState } = usePresence(open, 170);
  const [openAbove, setOpenAbove] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= MOBILE_BREAKPOINT : false,
  );
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({});

  const allEntries = useMemo<FlatEntry[]>(() => {
    const flat: FlatEntry[] = options.map((option) => ({ option }));
    for (const g of groups) {
      for (const option of g.options) {
        flat.push({ option, group: g.label });
      }
    }
    return flat;
  }, [options, groups]);

  const showSearch = searchable ?? allEntries.length >= 12;

  const selectedOption = useMemo(
    () => allEntries.find((entry) => entry.option.value === value)?.option ?? null,
    [allEntries, value],
  );

  const normalizedQuery = query.trim().toLowerCase();

  const filteredStandalone = useMemo(() => {
    if (!normalizedQuery) return options;
    return options.filter((o) => o.label.toLowerCase().includes(normalizedQuery));
  }, [options, normalizedQuery]);

  const filteredGroups = useMemo(() => {
    if (!normalizedQuery) return groups;
    return groups
      .map((g) => ({
        label: g.label,
        options: g.options.filter(
          (o) =>
            o.label.toLowerCase().includes(normalizedQuery) ||
            g.label.toLowerCase().includes(normalizedQuery),
        ),
      }))
      .filter((g) => g.options.length > 0);
  }, [groups, normalizedQuery]);

  const visibleOptions = useMemo<SelectOption[]>(() => {
    const out: SelectOption[] = [...filteredStandalone];
    for (const g of filteredGroups) out.push(...g.options);
    return out;
  }, [filteredStandalone, filteredGroups]);

  const optionIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    visibleOptions.forEach((o, i) => map.set(o.value, i));
    return map;
  }, [visibleOptions]);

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
    const width = Math.min(Math.max(rect.width, 220), vw - 24);
    const estHeight = Math.min(
      popoverRef.current?.offsetHeight || POPOVER_MAX_HEIGHT + (showSearch ? 52 : 0),
      POPOVER_MAX_HEIGHT + 64,
    );

    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const above = spaceBelow < Math.min(estHeight, 240) && spaceAbove > spaceBelow;
    setOpenAbove(above);
    const left = Math.max(12, Math.min(rect.left, vw - width - 12));

    if (above) {
      setPopoverStyle({
        width,
        left,
        bottom: Math.max(12, vh - rect.top + 6),
        top: 'auto',
        maxHeight: Math.min(POPOVER_MAX_HEIGHT + 64, Math.max(160, spaceAbove - 8)),
      });
    } else {
      setPopoverStyle({
        width,
        left,
        top: rect.bottom + 6,
        bottom: 'auto',
        maxHeight: Math.min(POPOVER_MAX_HEIGHT + 64, Math.max(160, spaceBelow - 8)),
      });
    }
  }, [showSearch]);

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const openMenu = useCallback(() => {
    if (disabled) return;
    setQuery('');
    const currentIdx = allEntries.findIndex((e) => e.option.value === value && !e.option.disabled);
    const firstEnabled = allEntries.findIndex((e) => !e.option.disabled);
    setActiveIndex(currentIdx >= 0 ? currentIdx : firstEnabled);
    setOpen(true);
  }, [disabled, allEntries, value]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, query, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => updatePosition();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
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

  // Focus search input on desktop or scroll active item into view when menu opens.
  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      if (showSearch && !isMobile) {
        searchRef.current?.focus();
      }
      const selectedEl = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
      selectedEl?.scrollIntoView({ block: 'nearest' });
    });
  }, [open, showSearch, isMobile]);

  // Keep activeIndex valid when filtering.
  useEffect(() => {
    if (!open) return;
    setActiveIndex((prev) => {
      if (prev >= 0 && prev < visibleOptions.length && !visibleOptions[prev]?.disabled) return prev;
      return visibleOptions.findIndex((o) => !o.disabled);
    });
  }, [open, visibleOptions]);

  // Scroll keyboard-highlighted option into view.
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-opt-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const choose = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    close(true);
  };

  const stepActive = (dir: 1 | -1) => {
    if (visibleOptions.length === 0) return;
    let idx = activeIndex;
    for (let tries = 0; tries < visibleOptions.length; tries++) {
      idx = (idx + dir + visibleOptions.length) % visibleOptions.length;
      if (!visibleOptions[idx]?.disabled) {
        setActiveIndex(idx);
        return;
      }
    }
  };

  const handleNavigationKey = (e: KeyboardEvent<HTMLElement>, fromSearch = false) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) openMenu();
      else stepActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) openMenu();
      else stepActive(-1);
    } else if (e.key === 'Home' && !fromSearch) {
      e.preventDefault();
      const first = visibleOptions.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
    } else if (e.key === 'End' && !fromSearch) {
      e.preventDefault();
      for (let i = visibleOptions.length - 1; i >= 0; i--) {
        if (!visibleOptions[i]?.disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (e.key === 'Enter') {
      if (open) {
        e.preventDefault();
        const opt = visibleOptions[activeIndex];
        if (opt && !opt.disabled) choose(opt);
      }
    } else if (e.key === ' ' && !fromSearch) {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        const opt = visibleOptions[activeIndex];
        if (opt && !opt.disabled) choose(opt);
      }
    } else if (!fromSearch && !showSearch && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const ch = e.key.toLowerCase();
      const start = activeIndex >= 0 ? activeIndex + 1 : 0;
      for (let offset = 0; offset < visibleOptions.length; offset++) {
        const idx = (start + offset) % visibleOptions.length;
        const opt = visibleOptions[idx];
        if (opt && !opt.disabled && opt.label.toLowerCase().startsWith(ch)) {
          if (!open) onChange(opt.value);
          setActiveIndex(idx);
          break;
        }
      }
    }
  };

  const renderOption = (opt: SelectOption) => {
    const idx = optionIndexMap.get(opt.value) ?? -1;
    const isSelected = opt.value === value;
    const isActive = idx === activeIndex;
    const cls = [
      'select-picker-option',
      opt.value === '' ? 'wide' : '',
      isSelected ? 'selected' : '',
      isActive ? 'active' : '',
      opt.disabled ? 'disabled' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <button
        key={opt.value}
        type="button"
        role="option"
        aria-selected={isSelected}
        disabled={opt.disabled}
        data-opt-index={idx}
        className={cls}
        onMouseEnter={() => {
          if (!opt.disabled && idx >= 0) setActiveIndex(idx);
        }}
        onClick={() => choose(opt)}
      >
        <span className="select-picker-option-label">{opt.label}</span>
        {isSelected && (
          <svg
            className="select-picker-check"
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 13l4 4L19 7" />
          </svg>
        )}
      </button>
    );
  };

  const popover = present ? (
    <>
      {isMobile && (
        <div
          className="select-picker-backdrop"
          data-state={popoverState}
          aria-hidden="true"
          onClick={() => close(false)}
        />
      )}
      <div
        ref={popoverRef}
        className={isMobile ? 'select-picker-popover mobile' : 'select-picker-popover'}
        data-state={popoverState}
        data-side={openAbove ? 'top' : 'bottom'}
        style={isMobile ? undefined : popoverStyle}
      >
        {showSearch && (
          <div className="select-picker-search">
            <svg
              className="select-picker-search-icon"
              width={16}
              height={16}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-4-4" />
            </svg>
            <input
              ref={searchRef}
              type="text"
              value={query}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => handleNavigationKey(e, true)}
            />
          </div>
        )}
        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className="select-picker-list"
        >
          {filteredStandalone.map(renderOption)}
          {filteredGroups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label} className="select-picker-group">
              <div className="select-picker-group-label">{group.label}</div>
              {group.options.map(renderOption)}
            </div>
          ))}
          {visibleOptions.length === 0 && (
            <div className="select-picker-empty">{emptyText}</div>
          )}
        </div>
      </div>
    </>
  ) : null;

  return (
    <div className={className ? `select-picker ${className}` : 'select-picker'}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        data-field-control="true"
        className={open ? 'select-picker-trigger open' : 'select-picker-trigger'}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(e) => handleNavigationKey(e, false)}
      >
        <span className={selectedOption ? 'select-picker-value' : 'select-picker-placeholder'}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <svg
          className={open ? 'select-picker-chevron open' : 'select-picker-chevron'}
          width={16}
          height={16}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {popover && typeof document !== 'undefined' ? createPortal(popover, document.body) : null}
    </div>
  );
}
