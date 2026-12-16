// Small inline icons (stroke-based, inherit the text color).

const base = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export const CheckIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...base} width={size} height={size} strokeWidth={3} aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

export const PlusIcon = ({ size = 20 }: { size?: number }) => (
  <svg {...base} width={size} height={size} strokeWidth={2.25} aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const MoreIcon = () => (
  <svg {...base} aria-hidden="true">
    <circle cx="5" cy="12" r="1.2" fill="currentColor" />
    <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    <circle cx="19" cy="12" r="1.2" fill="currentColor" />
  </svg>
);

export const ChevronIcon = ({ open }: { open: boolean }) => (
  <svg {...base} width={18} height={18} aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

export const MenuIcon = () => (
  <svg {...base} width={22} height={22} aria-hidden="true">
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);

export const UpIcon = () => (
  <svg {...base} width={18} height={18} aria-hidden="true">
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);

export const DownIcon = () => (
  <svg {...base} width={18} height={18} aria-hidden="true">
    <path d="M12 5v14M6 13l6 6 6-6" />
  </svg>
);

export const TrashIcon = () => (
  <svg {...base} width={18} height={18} aria-hidden="true">
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
);

export const BellIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20a2 2 0 0 0 4 0" />
  </svg>
);

/** A window with a side panel; `open` draws the panel filled in. */
export const PanelIcon = ({ side, open }: { side: 'left' | 'right'; open: boolean }) => (
  <svg {...base} aria-hidden="true">
    <rect x="3.5" y="5" width="17" height="14" rx="2" />
    <path d={side === 'right' ? 'M14.5 5v14' : 'M9.5 5v14'} />
    {open && <path d={side === 'right' ? 'M17 9h1.5M17 12h1.5' : 'M5.5 9H7M5.5 12H7'} />}
  </svg>
);
