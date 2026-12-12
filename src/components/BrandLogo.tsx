import type { BuiltInProductCategory } from '../types/bazar';

export function BrandLogo({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 200"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      aria-label="A2Z Bazar Logo"
    >
      <rect width="200" height="200" rx="36" fill="#FCEE00" />
      <path
        d="M98 65 C 132 63, 134 90, 102 97 C 66 105, 30 116, 36 140 C 42 162, 74 152, 106 128 C 136 105, 168 95, 176 114 C 181 126, 172 138, 161 139"
        fill="none"
        stroke="#111111"
        strokeWidth="3.6"
        strokeLinecap="round"
      />
      <path
        d="M74 42 C 88 35, 101 36, 108 50 L 146 140 C 151 151, 158 153, 169 151 L 169 154 C 153 158, 138 154, 132 140 L 117 104 L 78 104 L 66 136 C 63 144, 66 148, 76 149 L 76 152 L 54 152 L 54 149 C 60 148, 63 144, 66 136 L 99 50 C 94 42, 85 41, 74 45 Z M 101 58 L 80 100 L 115 100 Z"
        fill="#111111"
      />
    </svg>
  );
}

export interface CategoryThemeStyle {
  surface: string;
  accentText: string;
  activeTab: string;
  iconLabel: string;
}

export const CATEGORY_THEME: Record<BuiltInProductCategory | 'All', CategoryThemeStyle> &
  Record<string, CategoryThemeStyle> = {
  All: {
    surface: 'bg-neutral-100',
    accentText: 'text-neutral-700',
    activeTab: 'bg-[#111111] text-[#FCEE00] border-[#111111]',
    iconLabel: 'All Items',
  },
  'Fast Food & Momos': {
    surface: 'bg-amber-50',
    accentText: 'text-amber-900',
    activeTab: 'bg-amber-600 text-white border-amber-600',
    iconLabel: 'Fast Food',
  },
  'Grocery & Ration': {
    surface: 'bg-emerald-50',
    accentText: 'text-emerald-900',
    activeTab: 'bg-emerald-700 text-white border-emerald-700',
    iconLabel: 'Grocery',
  },
  'Fresh Veg & Fruits': {
    surface: 'bg-lime-50',
    accentText: 'text-lime-900',
    activeTab: 'bg-lime-700 text-white border-lime-700',
    iconLabel: 'Fresh Veg',
  },
  'Sweets & Bakery': {
    surface: 'bg-orange-50',
    accentText: 'text-orange-900',
    activeTab: 'bg-orange-600 text-white border-orange-600',
    iconLabel: 'Sweets',
  },
  'Cosmetics & Care': {
    surface: 'bg-rose-50',
    accentText: 'text-rose-900',
    activeTab: 'bg-rose-600 text-white border-rose-600',
    iconLabel: 'Cosmetics',
  },
  Clothing: {
    surface: 'bg-indigo-50',
    accentText: 'text-indigo-900',
    activeTab: 'bg-indigo-700 text-white border-indigo-700',
    iconLabel: 'Clothing',
  },
  Electronics: {
    surface: 'bg-sky-50',
    accentText: 'text-sky-900',
    activeTab: 'bg-sky-700 text-white border-sky-700',
    iconLabel: 'Electronics',
  },
  'Home & Kitchen': {
    surface: 'bg-stone-100',
    accentText: 'text-stone-900',
    activeTab: 'bg-stone-800 text-white border-stone-800',
    iconLabel: 'Home & Kitchen',
  },
};
