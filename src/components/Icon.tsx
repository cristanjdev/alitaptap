/** Line icons from the design canvas. Decorative: the button or link around them carries the label. */
export type IconName =
  | 'search' | 'back' | 'forward' | 'chevron-left' | 'chevron-right' | 'chevron-down' | 'calendar' | 'light' | 'sampaguita' | 'favourite' | 'message' | 'hide' | 'report'
  | 'list' | 'map' | 'plus' | 'minus' | 'close' | 'share' | 'link' | 'qr' | 'dot' | 'walk' | 'menu' | 'photo'
  | 'edit' | 'download' | 'trash' | 'globe' | 'lock' | 'check'
  | 'tree' | 'paw' | 'cake' | 'candle' | 'pin' | 'replay';

const PATHS: Record<IconName, React.ReactNode> = {
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </>
  ),
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  forward: <path d="M5 12h14M13 6l6 6-6 6" />,
  'chevron-left': <path d="M15 6l-6 6 6 6" />,
  'chevron-right': <path d="M9 6l6 6-6 6" />,
  'chevron-down': <path d="M6 9l6 6 6-6" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 10h18" />
    </>
  ),
  light: (
    <>
      <circle cx="12" cy="12" r="3.5" fill="currentColor" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
    </>
  ),
  sampaguita: (
    <>
      <ellipse cx="12" cy="6.5" rx="3" ry="4" />
      <ellipse cx="17.5" cy="10.5" rx="4" ry="3" transform="rotate(-20 17.5 10.5)" />
      <ellipse cx="15.5" cy="17" rx="3" ry="4" transform="rotate(-35 15.5 17)" />
      <ellipse cx="8.5" cy="17" rx="3" ry="4" transform="rotate(35 8.5 17)" />
      <ellipse cx="6.5" cy="10.5" rx="4" ry="3" transform="rotate(20 6.5 10.5)" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
    </>
  ),
  favourite: (
    <>
      <path d="M3 11h18l-2 7a2 2 0 0 1-2 1.5H7A2 2 0 0 1 5 18z" />
      <path d="M8 11c0-2 1.5-3.5 4-3.5s4 1.5 4 3.5" />
    </>
  ),
  message: <path d="M4 5h16v11H9l-5 4z" />,
  edit: (
    <>
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" />
      <path d="M13.5 6.5l4 4" />
    </>
  ),
  tree: (
    <>
      <path d="M12 21v-8M12 17l3.5-3" />
      <path d="M8 14.5a4.2 4.2 0 0 1-1.6-8A5.6 5.6 0 0 1 17 5.6a4.6 4.6 0 0 1-.6 8.9" />
    </>
  ),
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  trash: (
    <>
      <path d="M4 7h16" />
      <path d="M10 11v6M14 11v6" />
      <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
    </>
  ),
  hide: (
    <>
      <path d="M3 3l18 18" />
      <path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3 3.7M6.6 6.6A17 17 0 0 0 2.5 12s3.5 7 9.5 7a9.7 9.7 0 0 0 5.4-1.6" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </>
  ),
  report: (
    <>
      <path d="M5 21V4" />
      <path d="M5 4h11l-2 4 2 4H5" />
    </>
  ),
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  map: (
    <>
      <path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z" />
      <path d="M9 4v14M15 6v14" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  photo: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M4 17l5-5 4 4 3-3 4 4" />
    </>
  ),
  minus: <path d="M5 12h14" />,
  replay: <path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.400L20 9.3M20 4.5v4.800h-4.800" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  share: (
    <>
      <circle cx="18" cy="5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="19" r="2.5" />
      <path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  qr: (
    <>
      <rect x="4" y="4" width="6" height="6" />
      <rect x="14" y="4" width="6" height="6" />
      <rect x="4" y="14" width="6" height="6" />
      <path d="M14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2" />
    </>
  ),
  dot: <circle cx="12" cy="12" r="6" fill="#E0A82E" stroke="none" />,
  walk: (
    <>
      <circle cx="13" cy="4" r="2" />
      <path d="M9 21l2-6 3 3v3M7 12l3-3 4 1 2 3M11 15l1-5" />
    </>
  ),
  paw: (
    <>
      <ellipse cx="5.2" cy="11.5" rx="1.7" ry="2.3" />
      <ellipse cx="9.4" cy="6.4" rx="1.8" ry="2.5" />
      <ellipse cx="14.6" cy="6.4" rx="1.8" ry="2.5" />
      <ellipse cx="18.8" cy="11.5" rx="1.7" ry="2.3" />
      <path d="M12 12.2c-2.8 0-5 2.9-5 5 0 1.700 1.300 2.600 2.800 2.200 1.500-.4 2.900-.4 4.400 0 1.500.4 2.800-.5 2.800-2.200 0-2.100-2.200-5-5-5z" />
    </>
  ),
  cake: (
    <>
      <path d="M4 20.500v-6.500a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6.500M2.500 20.500h19" />
      <path d="M4 16c1.300 1.200 2.700 1.200 4 0s2.700-1.200 4 0 2.700 1.200 4 0 2.700-1.200 4 0" />
      <path d="M12 12V8M12 4.500v-.8" />
    </>
  ),
  candle: (
    <>
      <path d="M8.500 21v-8.500a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1V21M5.500 21h13" />
      <path d="M12 8.800a2.300 2.300 0 0 1-2.300-2.300C9.700 4.900 12 2.800 12 2.800s2.300 2.100 2.300 3.700A2.300 2.300 0 0 1 12 8.800z" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21.500s7-6.300 7-11.700a7 7 0 1 0-14 0c0 5.400 7 11.700 7 11.700z" />
      <circle cx="12" cy="9.800" r="2.500" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
};

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
