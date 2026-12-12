import { useEffect, useMemo, useState } from 'react';
import { Award, Minus, Plus, Search, ShoppingBag } from 'lucide-react';
import { CATEGORY_THEME } from './BrandLogo';
import { apiRequest } from '../lib/api';
import type {
  BazarSettings,
  CartItem,
  Product,
  ProductCategory,
  SmartSearchMatch,
  StoreHighlightPick,
} from '../types/bazar';

interface ShoppingViewProps {
  settings: BazarSettings;
  products: Product[];
  cart: CartItem[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onAddToCart: (product: Product, variantLabel: string, unitPrice: number) => void;
  onUpdateCartQty: (productId: string, variantLabel: string, delta: number) => void;
  onSwitchToRides: () => void;
  onOpenCart: () => void;
}

const HINDI_ENGLISH_ALIASES: Record<string, string[]> = {
  chawal: ['rice', 'basmati', 'grocery', 'ration'],
  atta: ['flour', 'wheat', 'grocery', 'ration'],
  tel: ['oil', 'mustard', 'grocery'],
  sabzi: ['veg', 'fresh', 'tomato', 'onion', 'potato'],
  tarkari: ['veg', 'fresh'],
  phal: ['fruit', 'fruits', 'apple', 'banana'],
  mithai: ['sweets', 'rasgulla', 'gulab', 'jalebi', 'bakery', 'cake'],
  nasta: ['momo', 'momos', 'chowmein', 'samosa', 'fast food'],
  momo: ['momos', 'fast food', 'steamed'],
  momos: ['momo', 'fast food', 'steamed'],
  kapda: ['clothing', 'kurti', 'dupatta', 'shirt', 't-shirt', 'dress', 'wear'],
  kapde: ['clothing', 'kurti', 'shirt', 'dress'],
  cloth: ['clothing', 'kurti', 'shirt'],
  clothes: ['clothing', 'kurti', 'shirt'],
  makeup: ['cosmetics', 'care', 'face wash', 'cream'],
  cream: ['cosmetics', 'care', 'face'],
  dawai: ['care', 'cosmetics'],
  mobile: ['electronics', 'charger', 'cable', 'earphone'],
  bartan: ['home', 'kitchen'],
};

function matchesLocalSmartQuery(product: Product, rawQuery: string): boolean {
  const tokens = rawQuery
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const haystack = `${product.name} ${product.shopName} ${product.category} ${
    product.variantLabel || ''
  }`.toLowerCase();

  return tokens.every((tok) => {
    if (haystack.includes(tok)) return true;
    const expanded = HINDI_ENGLISH_ALIASES[tok];
    if (expanded && expanded.some((syn) => haystack.includes(syn))) {
      return true;
    }
    // Partial prefix fallback for 4+ char queries (handles slight spelling variations)
    if (tok.length >= 4) {
      const prefix = tok.slice(0, tok.length - 1);
      if (haystack.includes(prefix)) return true;
    }
    return false;
  });
}

export function ShoppingView({
  settings,
  products,
  cart,
  searchQuery,
  onSearchChange,
  onAddToCart,
  onUpdateCartQty,
  onSwitchToRides,
  onOpenCart,
}: ShoppingViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<'All' | ProductCategory>('All');
  const [selectedVariants, setSelectedVariants] = useState<Record<string, number>>({});
  const [semanticMatchIds, setSemanticMatchIds] = useState<string[]>([]);
  const [highlightPicks, setHighlightPicks] = useState<StoreHighlightPick[]>([]);

  const categories: Array<'All' | ProductCategory> = [
    'All',
    ...Array.from(new Set(products.map((p) => p.category))),
  ];

  // Fetch AI store highlights (gemini-decision-1) with graceful real-catalog fallback
  useEffect(() => {
    let active = true;
    apiRequest<{ picks: StoreHighlightPick[] }>('/api/ai/store-highlights', {
      method: 'POST',
      body: JSON.stringify({}),
    })
      .then((res) => {
        if (active && Array.isArray(res.picks) && res.picks.length > 0) {
          setHighlightPicks(res.picks);
        }
      })
      .catch(() => {
        // Silent graceful fallback handled via fallbackPicks below
      });
    return () => {
      active = false;
    };
  }, []);

  // Debounced Gemini embedding Smart Search & Match
  useEffect(() => {
    const clean = searchQuery.trim();
    if (clean.length < 2) {
      setSemanticMatchIds([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<{ matches: SmartSearchMatch[] }>('/api/ai/smart-search', {
          method: 'POST',
          body: JSON.stringify({ query: clean }),
        });
        if (!cancelled && Array.isArray(res.matches)) {
          setSemanticMatchIds(res.matches.map((m) => m.productId));
        }
      } catch {
        if (!cancelled) setSemanticMatchIds([]);
      }
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const fallbackPicks = useMemo<StoreHighlightPick[]>(() => {
    return products
      .filter((p) => p.inStock)
      .slice()
      .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0))
      .slice(0, 3)
      .map((p, idx) => ({
        id: `top-${p.id}`,
        productId: p.id,
        title: p.name,
        subtitle: `${p.shopName} · ₹${p.price} · ★ ${p.rating}`,
        badge:
          p.category === 'Fast Food & Momos'
            ? 'Popular Fast Food'
            : idx === 0
              ? 'Top Birpara Store'
              : 'Best Value Deal',
        score: Number(p.rating || 4.8),
        confidence: 1,
        category: p.category,
      }));
  }, [products]);

  const activeHighlights = highlightPicks.length > 0 ? highlightPicks : fallbackPicks;

  const q = searchQuery.trim();
  const semanticSet = useMemo(() => new Set(semanticMatchIds), [semanticMatchIds]);

  const filteredProducts = products.filter((p) => {
    const catOk = selectedCategory === 'All' || p.category === selectedCategory;
    if (!catOk) return false;
    if (!q) return true;
    return matchesLocalSmartQuery(p, q) || semanticSet.has(p.id);
  });

  const cartItemCount = cart.reduce((sum, item) => sum + item.qty, 0);

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-8">
      {/* Storefront Hero + Rules */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 rounded-3xl bg-[#FCEE00] p-6 sm:p-8 flex flex-col justify-between gap-5">
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-[#111111]/80">
              {settings.shopOpen
                ? 'Birpara Local Stores Open · 25–45 min delivery'
                : 'Stores Paused · Orders reopen soon'}
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#111111] max-w-2xl leading-[1.12]">
              {settings.headline}
            </h1>
            <p className="text-sm text-[#111111]/85 max-w-xl">
              Shop by verified Birpara store, pick pack sizes or plate portions, and pay via Cash on Delivery or UPI with 4-digit OTP handover.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onSwitchToRides}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-neutral-800 text-[#FCEE00] text-xs font-bold transition whitespace-nowrap"
            >
              Book Toto / Bike / Parcel
            </button>
            <button
              type="button"
              onClick={onOpenCart}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-neutral-50 text-[#111111] border border-black/15 text-xs font-bold transition whitespace-nowrap"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">View Cart ({cartItemCount})</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-[#161618] rounded-3xl p-6 border border-neutral-200 dark:border-neutral-800 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h2 className="text-base font-extrabold text-[#111111] dark:text-white">
              Birpara Pricing &amp; Rules
            </h2>
            <dl className="space-y-2 text-xs text-neutral-700 dark:text-neutral-300 border-t border-neutral-100 dark:border-neutral-800 pt-3">
              <div className="flex items-center justify-between">
                <dt>Minimum Order</dt>
                <dd className="font-bold text-[#111111] dark:text-white tabular-nums">
                  ₹{settings.minOrderAmount}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt>Small-Order Delivery Fee</dt>
                <dd className="font-bold text-[#111111] dark:text-white tabular-nums">
                  ₹{settings.smallOrderFee} (below ₹{settings.freeDeliveryAbove})
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt>Free Local Delivery</dt>
                <dd className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  ₹{settings.freeDeliveryAbove}+
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt>Promo Codes</dt>
                <dd className="font-mono-num font-bold text-[#111111] dark:text-[#FCEE00]">
                  BIRPARA10 · FREEDEL
                </dd>
              </div>
            </dl>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Smart Search products or shops"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search momos, chawal, kapda, mithai..."
              className="w-full min-h-[42px] pl-10 pr-3.5 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-transparent focus:bg-white dark:focus:bg-neutral-900 focus:border-[#111111] dark:focus:border-[#FCEE00] focus:outline-none text-xs text-[#111111] dark:text-white"
            />
          </div>
        </div>
      </section>

      {/* Top Birpara Store & Deal Highlights (Sort, Score & Decide) */}
      {activeHighlights.length > 0 && !q && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-[#111111] dark:text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-[#111111] dark:text-[#FCEE00]" />
              <span>Top Birpara Picks &amp; Value Deals</span>
            </h2>
            <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
              Top Stores · Fast Food · Best Value
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {activeHighlights.map((pick) => {
              const matchedProd = products.find(
                (p) => p.id === pick.productId || p.name === pick.title
              );
              return (
                <div
                  key={pick.id}
                  className="p-4 rounded-2xl bg-white dark:bg-[#161618] border border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-extrabold text-[#111111] dark:text-[#FCEE00]">
                      {pick.badge}
                    </div>
                    <div className="text-sm font-bold text-[#111111] dark:text-white truncate mt-0.5">
                      {pick.title}
                    </div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                      {pick.subtitle}
                    </div>
                  </div>
                  {matchedProd && matchedProd.inStock && settings.shopOpen && (
                    <button
                      type="button"
                      onClick={() =>
                        onAddToCart(
                          matchedProd,
                          matchedProd.variants?.[0]?.label || matchedProd.variantLabel || 'Standard',
                          matchedProd.variants?.[0]?.price || matchedProd.price
                        )
                      }
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#FCEE00] hover:bg-[#111111] text-[#111111] hover:text-[#FCEE00] text-xs font-extrabold transition shrink-0"
                    >
                      + Add
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Category Filter Strip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-[#111111] dark:text-white">Browse Categories</h2>
          <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400 tabular-nums">
            {filteredProducts.length} item{filteredProducts.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {categories.map((cat) => {
            const theme = CATEGORY_THEME[cat] || CATEGORY_THEME.All;
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold border whitespace-nowrap transition ${
                  active
                    ? theme.activeTab
                    : 'bg-white dark:bg-[#161618] text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </section>

      {/* Product Grid */}
      <section>
        {filteredProducts.length === 0 ? (
          <div className="bg-white dark:bg-[#161618] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-10 text-center space-y-2">
            <p className="text-sm font-bold text-[#111111] dark:text-white">No matching items found</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Try clearing your search or selecting another category.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
            {filteredProducts.map((product) => {
              const theme = CATEGORY_THEME[product.category] || CATEGORY_THEME.All;
              const variants =
                product.variants && product.variants.length > 0
                  ? product.variants
                  : [{ label: product.variantLabel || 'Standard', price: product.price }];
              const activeVarIdx = selectedVariants[product.id] ?? 0;
              const activeVariant = variants[activeVarIdx] || variants[0];

              const cartMatch = cart.find(
                (c) =>
                  c.productId === product.id &&
                  c.variantLabel === activeVariant.label
              );

              return (
                <article
                  key={product.id}
                  className="bg-white dark:bg-[#161618] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4 flex flex-col justify-between hover:shadow-md transition"
                >
                  <div>
                    <div
                      className={`h-36 rounded-xl ${theme.surface} flex items-center justify-center overflow-hidden mb-3.5 relative`}
                    >
                      {product.imageUrl ? (
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-4xl" aria-hidden="true">
                          {product.emoji}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400 truncate">
                      <span>{product.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">★ {product.rating}</span>
                      <span aria-hidden="true">·</span>
                      <span>{product.eta}</span>
                    </div>

                    <h3 className="text-sm font-bold text-[#111111] dark:text-white mt-1 leading-snug">
                      {product.name}
                    </h3>
                    <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      <span>{product.shopName}</span>
                      {typeof product.isVeg === 'boolean' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={product.isVeg ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-rose-700 dark:text-rose-400 font-semibold'}>
                            {product.isVeg ? 'Veg' : 'Non-Veg'}
                          </span>
                        </>
                      )}
                    </div>

                    {variants.length > 1 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {variants.map((v, idx) => (
                          <button
                            key={v.label}
                            type="button"
                            onClick={() =>
                              setSelectedVariants((prev) => ({ ...prev, [product.id]: idx }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition whitespace-nowrap ${
                              activeVarIdx === idx
                                ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                                : 'bg-neutral-50 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
                            }`}
                          >
                            {v.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-3.5 mt-3.5 border-t border-neutral-100 dark:border-neutral-800">
                    <div>
                      <span className="text-base font-extrabold text-[#111111] dark:text-white tabular-nums">
                        ₹{activeVariant.price}
                      </span>
                      {variants.length === 1 && (
                        <span className="text-[11px] text-neutral-500 dark:text-neutral-400 ml-1.5">
                          {activeVariant.label}
                        </span>
                      )}
                    </div>

                    {!product.inStock || !settings.shopOpen ? (
                      <span className="text-xs font-bold text-neutral-400">
                        {!settings.shopOpen ? 'Closed' : 'Out of Stock'}
                      </span>
                    ) : cartMatch ? (
                      <div className="inline-flex items-center gap-1.5 bg-[#FCEE00]/35 rounded-xl px-1.5 py-1">
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${product.name}`}
                          onClick={() =>
                            onUpdateCartQty(product.id, activeVariant.label, -1)
                          }
                          className="w-7 h-7 rounded-lg bg-white text-[#111111] flex items-center justify-center"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xs font-extrabold px-1 tabular-nums text-[#111111] dark:text-white">
                          {cartMatch.qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${product.name}`}
                          onClick={() =>
                            onUpdateCartQty(product.id, activeVariant.label, 1)
                          }
                          className="w-7 h-7 rounded-lg bg-[#111111] text-[#FCEE00] flex items-center justify-center"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Add ${product.name} to cart`}
                        onClick={() =>
                          onAddToCart(product, activeVariant.label, activeVariant.price)
                        }
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#FCEE00] hover:bg-[#111111] text-[#111111] hover:text-[#FCEE00] text-xs font-extrabold transition whitespace-nowrap"
                      >
                        + Add
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
