import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { CATEGORY_THEME } from './BrandLogo';
import type {
  BazarSettings,
  OrderRecord,
  OrderStatus,
  Product,
  ProductCategory,
} from '../types/bazar';

interface SellerViewProps {
  settings: BazarSettings;
  products: Product[];
  orders: OrderRecord[];
  incomingRider: {
    name: string;
    phone: string;
    vehicle: string;
    eta: string;
    status: string;
  };
  onToggleShopOpen: (open: boolean) => Promise<void>;
  onAddProduct: (payload: {
    name: string;
    shopName: string;
    category: ProductCategory;
    customCategory?: string;
    price: number;
    variantLabel: string;
    isVeg: boolean;
    emoji: string;
    imageUrl?: string;
  }) => Promise<void>;
  onUpdateProduct: (id: string, patch: { price?: number; inStock?: boolean }) => Promise<void>;
  onDeleteProduct: (id: string) => Promise<void>;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  onNotify: (title: string, message: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

interface ScannedDraft {
  name: string;
  category: ProductCategory;
  price: number;
  variantLabel: string;
  isVeg: boolean;
}

const CATALOG_SUGGESTIONS: Array<{
  name: string;
  category: ProductCategory;
  price: number;
  variantLabel: string;
}> = [
  { name: 'Steamed Chicken Momos', category: 'Fast Food & Momos', price: 70, variantLabel: '8 pcs' },
  { name: 'Veg Chowmein Full Plate', category: 'Fast Food & Momos', price: 60, variantLabel: 'Full' },
  { name: 'Samosa & Jalebi Combo', category: 'Sweets & Bakery', price: 50, variantLabel: '4 pcs' },
  { name: 'Special Rasgulla Box', category: 'Sweets & Bakery', price: 140, variantLabel: '500g' },
  { name: 'Mustard Oil Bottle', category: 'Grocery & Ration', price: 145, variantLabel: '1 Litre' },
  { name: 'Herbal Face Wash', category: 'Cosmetics & Care', price: 160, variantLabel: '100 ml' },
  { name: 'Cotton Everyday Kurti & Dupatta', category: 'Clothing', price: 399, variantLabel: 'M / L' },
];

export function SellerView({
  settings,
  products,
  orders,
  incomingRider,
  onToggleShopOpen,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onUpdateOrderStatus,
  onNotify,
}: SellerViewProps) {
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('Birpara Partner Store');
  const [category, setCategory] = useState<ProductCategory>('Fast Food & Momos');
  const [customCategory, setCustomCategory] = useState('');
  const [price, setPrice] = useState('');
  const [variantLabel, setVariantLabel] = useState('Standard');
  const [isVeg, setIsVeg] = useState(true);
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scannedDrafts, setScannedDrafts] = useState<ScannedDraft[]>([]);

  const matchingSuggestions = name.trim()
    ? CATALOG_SUGGESTIONS.filter((s) =>
        s.name.toLowerCase().includes(name.trim().toLowerCase())
      ).slice(0, 4)
    : [];

  const sellerOrders = orders.filter(
    (o) => o.kind === 'marketplace' && o.status !== 'Cancelled' && o.status !== 'Rejected'
  );

  const handleImageUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePublishItem = async (e: FormEvent) => {
    e.preventDefault();
    if (category === 'Others' && !customCategory.trim()) {
      onNotify('Category Needed', 'Please enter a custom category name.', 'warning');
      return;
    }
    const numericPrice = Math.max(1, Number(price) || 0);
    await onAddProduct({
      name: name.trim(),
      shopName: shopName.trim() || 'Birpara Partner Store',
      category,
      customCategory: category === 'Others' ? customCategory.trim() : undefined,
      price: numericPrice,
      variantLabel: variantLabel.trim() || 'Standard',
      isVeg,
      emoji: category.includes('Food')
        ? '🥟'
        : category.includes('Sweets')
          ? '🍬'
          : category.includes('Cosmetics')
            ? '💄'
            : category === 'Clothing'
              ? '👕'
              : '🛍️',
      imageUrl,
    });
    setName('');
    setPrice('');
    setCustomCategory('');
    setImageUrl(undefined);
    setShowSuggestions(false);
  };

  const handleScanPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanError(null);
    setScanning(true);

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiRequest<{ items: ScannedDraft[] }>('/api/seller/scan-photo', {
          method: 'POST',
          body: JSON.stringify({ imageBase64: reader.result }),
        });
        setScannedDrafts(res.items || []);
        if (!res.items || res.items.length === 0) {
          setScanError('No distinct items were detected in that photo. Try a clearer close-up.');
        } else {
          onNotify('AI Scan Complete', `${res.items.length} items detected from photo.`, 'success');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to scan photo.';
        setScanError(msg);
        onNotify('Photo Scan Notice', msg, 'warning');
      } finally {
        setScanning(false);
        e.target.value = '';
      }
    };
    reader.readAsDataURL(file);
  };

  const confirmScannedDraft = async (draft: ScannedDraft, index: number) => {
    await onAddProduct({
      name: draft.name,
      shopName: shopName.trim() || 'Birpara Partner Store',
      category: (draft.category in CATEGORY_THEME ? draft.category : 'Fast Food & Momos') as ProductCategory,
      price: Math.max(1, Math.round(draft.price || 50)),
      variantLabel: draft.variantLabel || 'Standard',
      isVeg: draft.isVeg !== false,
      emoji: '📦',
    });
    setScannedDrafts((prev) => prev.filter((_, i) => i !== index));
  };

  return (
    <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Shop Status & Incoming Rider Header */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-6 flex flex-col justify-between gap-4">
          <div>
            <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">Seller Panel · Store Availability</span>
            <h1 className="text-xl font-extrabold text-[#111111] dark:text-white mt-1">
              Seller Dashboard
            </h1>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1">
              Control live store orders, update inventory, and scan shop photos into catalog items.
            </p>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-neutral-100 dark:border-neutral-800">
            <span className="text-xs font-bold text-[#111111] dark:text-white">
              Status: {settings.shopOpen ? 'Open for Orders' : 'Closed'}
            </span>
            <button
              type="button"
              onClick={() => onToggleShopOpen(!settings.shopOpen)}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-extrabold transition whitespace-nowrap ${
                settings.shopOpen
                  ? 'bg-[#111111] text-[#FCEE00]'
                  : 'bg-neutral-200 text-neutral-800'
              }`}
            >
              {settings.shopOpen ? 'Close Store' : 'Open Store'}
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 bg-[#FFFDF0] dark:bg-[#23200D] rounded-3xl border border-[#FCEE00] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-bold text-neutral-600 dark:text-[#FCEE00]">Incoming Rider Pickup</span>
            <div className="text-base font-extrabold text-[#111111] dark:text-white">
              {incomingRider.name} · {incomingRider.phone}
            </div>
            <p className="text-xs text-neutral-700 dark:text-neutral-300">
              {incomingRider.vehicle} · {incomingRider.status} ({incomingRider.eta})
            </p>
          </div>
          <span className="text-xs font-bold text-[#111111] bg-white px-3 py-2 rounded-xl border border-black/10 whitespace-nowrap">
            Direct Handover (No Shop OTP)
          </span>
        </div>
      </section>

      {/* Live Incoming Orders Queue */}
      <section className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
        <h2 className="text-lg font-extrabold text-[#111111] dark:text-white">Store Order Queue</h2>
        {sellerOrders.length === 0 ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">No active marketplace orders right now.</p>
        ) : (
          <div className="space-y-3">
            {sellerOrders.map((ord) => (
              <div
                key={ord.id}
                className="p-4 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-700 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono-num font-bold text-[#111111] dark:text-[#FCEE00]">{ord.id}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-bold text-[#111111] dark:text-white">{ord.status}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-neutral-600 dark:text-neutral-400">{ord.customerName}</span>
                  </div>
                  <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">{ord.summary}</p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Address: {ord.deliveryAddress} · {ord.paymentMethod} · <strong className="tabular-nums">₹{ord.grossAmount}</strong>
                  </p>
                </div>

                {!ord.otpVerified && (
                  <div className="flex flex-wrap gap-2">
                    {ord.status === 'Placed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onUpdateOrderStatus(ord.id, 'Accepted')}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#111111] text-[#FCEE00] text-xs font-bold"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateOrderStatus(ord.id, 'Rejected')}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-bold"
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {ord.status === 'Accepted' && (
                      <button
                        type="button"
                        onClick={() => onUpdateOrderStatus(ord.id, 'Preparing')}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#FCEE00] text-[#111111] text-xs font-extrabold"
                      >
                        Start Preparing
                      </button>
                    )}
                    {(ord.status === 'Preparing' || ord.status === 'Accepted') && (
                      <button
                        type="button"
                        onClick={() => onUpdateOrderStatus(ord.id, 'Ready for Pickup')}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-bold"
                      >
                        Ready for Pickup
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Add Item + AI Photo Scanner */}
      <section className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-5">
        <div>
          <h2 className="text-lg font-extrabold text-[#111111] dark:text-white">Add New Item or Scan Menu Photo</h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Publish single items with real photos, or upload a menu/rack photo for AI extraction.
          </p>
        </div>

        <form onSubmit={handlePublishItem} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="relative lg:col-span-2">
            <label htmlFor="seller-prod-name" className="block text-[11px] font-bold text-neutral-700 dark:text-neutral-300 mb-1">
              Item Name
            </label>
            <input
              id="seller-prod-name"
              type="text"
              required
              value={name}
              onFocus={() => setShowSuggestions(true)}
              onChange={(e) => {
                setName(e.target.value);
                setShowSuggestions(true);
              }}
              placeholder="Type item name..."
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
            />
            {showSuggestions && matchingSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-neutral-900 rounded-2xl shadow-xl border border-neutral-200 dark:border-neutral-700 z-20 overflow-hidden">
                {matchingSuggestions.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => {
                      setName(s.name);
                      setCategory(s.category);
                      setPrice(String(s.price));
                      setVariantLabel(s.variantLabel);
                      setShowSuggestions(false);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-[#FFFDF0] dark:hover:bg-neutral-800 flex items-center justify-between text-xs border-b last:border-b-0 border-neutral-100 dark:border-neutral-800"
                  >
                    <span className="font-bold text-[#111111] dark:text-white">{s.name}</span>
                    <span className="font-extrabold tabular-nums text-[#111111] dark:text-[#FCEE00]">₹{s.price}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="seller-prod-shop" className="block text-[11px] font-bold text-neutral-700 dark:text-neutral-300 mb-1">
              Shop Name
            </label>
            <input
              id="seller-prod-shop"
              type="text"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
            />
          </div>

          <div>
            <label htmlFor="seller-prod-cat" className="block text-[11px] font-bold text-neutral-700 dark:text-neutral-300 mb-1">
              Category
            </label>
            <select
              id="seller-prod-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as ProductCategory)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-semibold"
            >
              <option value="Fast Food & Momos">Fast Food &amp; Momos</option>
              <option value="Grocery & Ration">Grocery &amp; Ration</option>
              <option value="Fresh Veg & Fruits">Fresh Veg &amp; Fruits</option>
              <option value="Sweets & Bakery">Sweets &amp; Bakery</option>
              <option value="Cosmetics & Care">Cosmetics &amp; Care</option>
              <option value="Clothing">Clothing</option>
              <option value="Electronics">Electronics</option>
              <option value="Home & Kitchen">Home &amp; Kitchen</option>
              <option value="Others">Others</option>
            </select>
          </div>

          <div>
            <label htmlFor="seller-prod-price" className="block text-[11px] font-bold text-neutral-700 dark:text-neutral-300 mb-1">
              Price (₹)
            </label>
            <input
              id="seller-prod-price"
              type="number"
              min={1}
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="₹"
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm tabular-nums"
            />
          </div>

          <div className="flex flex-col justify-end">
            <button
              type="submit"
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#111111] hover:bg-neutral-800 text-[#FCEE00] text-xs font-extrabold whitespace-nowrap"
            >
              + Publish Item
            </button>
          </div>

          {category === 'Others' && (
            <div className="sm:col-span-2 lg:col-span-6">
              <label htmlFor="seller-prod-custom-cat" className="block text-[11px] font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                Custom Category Name
              </label>
              <input
                id="seller-prod-custom-cat"
                type="text"
                required
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Type your category (e.g., Stationery, Gift Shop, Tea & Spices)"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
            </div>
          )}

          <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={isVeg}
                onChange={(e) => setIsVeg(e.target.checked)}
                className="accent-[#111111]"
              />
              <span>Vegetarian / Retail Item</span>
            </label>

            <input
              type="text"
              aria-label="Pack size or portion"
              value={variantLabel}
              onChange={(e) => setVariantLabel(e.target.value)}
              placeholder="Pack size (e.g., 500g, 8 pcs)"
              className="min-h-[36px] px-3 py-1 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
            />

            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111111] dark:text-[#FCEE00] cursor-pointer underline">
              <Camera className="w-3.5 h-3.5" />
              <span>{imageUrl ? 'Photo Attached' : 'Attach Item Photo'}</span>
              <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
            </label>
          </div>
        </form>

        {/* AI Menu / Shelf Photo Scanner */}
        <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-extrabold text-[#111111] dark:text-white">
              AI Menu &amp; Group Photo Scanner
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Upload a menu card or shelf photo to automatically extract items and prices.
            </p>
          </div>
          <label className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FCEE00] hover:bg-[#f2e400] text-[#111111] text-xs font-extrabold cursor-pointer whitespace-nowrap self-start sm:self-auto">
            <Camera className="w-4 h-4" />
            <span>{scanning ? 'Scanning Photo...' : 'Scan Menu / Shelf Photo'}</span>
            <input type="file" accept="image/*" className="hidden" onChange={handleScanPhoto} />
          </label>
        </div>

        {scanError && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-900 dark:text-amber-200">
            {scanError}
          </div>
        )}

        {scannedDrafts.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {scannedDrafts.map((d, idx) => (
              <div
                key={`${d.name}-${idx}`}
                className="p-3.5 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-extrabold text-[#111111] dark:text-white">{d.name}</div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {d.category} · {d.variantLabel} · <strong className="tabular-nums">₹{d.price}</strong>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => confirmScannedDraft(d, idx)}
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-[#111111] text-[#FCEE00] text-xs font-bold whitespace-nowrap"
                >
                  Confirm
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Existing Store Catalog with Stock & Delete Controls */}
      <section className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-3">
        <h2 className="text-lg font-extrabold text-[#111111] dark:text-white">Manage Catalog Items</h2>
        <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
          {products.map((p) => (
            <div key={p.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#111111] dark:text-white">{p.name}</div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  {p.shopName} · {p.category} · {p.inStock ? 'In Stock' : 'Out of Stock'}
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="text-sm font-extrabold text-[#111111] dark:text-white tabular-nums">₹{p.price}</span>
                <button
                  type="button"
                  onClick={() => onUpdateProduct(p.id, { inStock: !p.inStock })}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold border ${
                    p.inStock
                      ? 'bg-neutral-100 dark:bg-neutral-800 text-[#111111] dark:text-white border-neutral-200 dark:border-neutral-700'
                      : 'bg-amber-100 text-amber-900 border-amber-200'
                  }`}
                >
                  {p.inStock ? 'Mark Out of Stock' : 'Restock'}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${p.name}`}
                  onClick={() => onDeleteProduct(p.id)}
                  className="min-w-[34px] min-h-[34px] rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
