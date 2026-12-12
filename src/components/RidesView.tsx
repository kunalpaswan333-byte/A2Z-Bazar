import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { UpiPaymentWidget, type UpiVerifiedInfo } from './UpiPaymentWidget';
import { apiRequest } from '../lib/api';
import {
  BIRPARA_LOCATION_HUBS,
  RIDE_PRESET_LOCATIONS,
  calculateRideFare,
  estimateLocalRouteMetrics,
  validateUpiId,
  type RideServiceType,
} from '../lib/bazarRules';
import type {
  BazarSettings,
  BirparaRoutePreset,
  MapsGroundingResult,
  OrderPaymentMethod,
  RouteComputationResult,
} from '../types/bazar';

interface RidesViewProps {
  settings: BazarSettings;
  routePresets: BirparaRoutePreset[];
  initialUpiId?: string;
  onSaveUpiId?: (upiId: string, appName: string) => Promise<void>;
  onBookRide: (payload: {
    service: RideServiceType;
    zone: 'inside' | 'outside';
    distanceKm: number;
    pickup: string;
    drop: string;
    receiverName?: string;
    receiverPhone?: string;
    paymentMethod: OrderPaymentMethod;
    upiUtr?: string;
    upiApp?: string;
    upiId?: string;
  }) => Promise<void>;
  onNotify?: (title: string, message: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
const DEFAULT_CENTER = { lat: 26.7167, lng: 89.1333 };

interface RidePolylineOverlayProps {
  originCoords: { lat: number; lng: number };
  destinationCoords: { lat: number; lng: number };
  encodedPolyline?: string;
}

function RidePolylineOverlay({
  originCoords,
  destinationCoords,
  encodedPolyline,
}: RidePolylineOverlayProps) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const mapsLib = useMapsLibrary('maps');
  const geometryLib = useMapsLibrary('geometry');
  const polylineRef = useRef<{ setMap: (m: unknown) => void } | null>(null);

  useEffect(() => {
    if (!map || !mapsLib) return;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }

    let path: Array<{ lat: number; lng: number }> | unknown[] = [originCoords, destinationCoords];
    if (encodedPolyline && geometryLib?.encoding?.decodePath) {
      try {
        const decoded = geometryLib.encoding.decodePath(encodedPolyline);
        if (Array.isArray(decoded) && decoded.length > 1) {
          path = decoded;
        }
      } catch {
        path = [originCoords, destinationCoords];
      }
    }

    try {
      const PolylineCtor = (mapsLib as unknown as {
        Polyline?: new (opts: Record<string, unknown>) => { setMap: (m: unknown) => void };
      }).Polyline;
      if (PolylineCtor) {
        const line = new PolylineCtor({
          path,
          geodesic: true,
          strokeColor: '#111111',
          strokeOpacity: 0.9,
          strokeWeight: 4,
          map,
        });
        polylineRef.current = line;
      }

      if (coreLib) {
        const BoundsCtor = (coreLib as unknown as {
          LatLngBounds?: new () => {
            extend: (pt: { lat: number; lng: number }) => void;
          };
        }).LatLngBounds;
        if (BoundsCtor) {
          const bounds = new BoundsCtor();
          bounds.extend(originCoords);
          bounds.extend(destinationCoords);
          (map as unknown as { fitBounds: (b: unknown, p?: number) => void }).fitBounds(bounds, 48);
        }
      }
    } catch {
      // Fail gracefully without crashing map view
    }

    return () => {
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
    };
  }, [map, coreLib, mapsLib, geometryLib, originCoords, destinationCoords, encodedPolyline]);

  return null;
}

export function RidesView({
  settings,
  routePresets,
  initialUpiId = '',
  onSaveUpiId,
  onBookRide,
  onNotify,
}: RidesViewProps) {
  const [service, setService] = useState<RideServiceType>('Shared Toto');
  const [pickup, setPickup] = useState('Birpara Chowpathy');
  const [drop, setDrop] = useState('Birpara Railway Station');
  const [zone, setZone] = useState<'inside' | 'outside'>('inside');
  const [distanceKm, setDistanceKm] = useState(3);
  const [durationMins, setDurationMins] = useState(9);
  const [manualDistanceOverride, setManualDistanceOverride] = useState(false);
  const [encodedPolyline, setEncodedPolyline] = useState<string | undefined>(undefined);
  const [originCoords, setOriginCoords] = useState<{ lat: number; lng: number }>({
    lat: 26.7167,
    lng: 89.1333,
  });
  const [destinationCoords, setDestinationCoords] = useState<{ lat: number; lng: number }>({
    lat: 26.7078,
    lng: 89.1389,
  });
  const [routeSource, setRouteSource] = useState<'google_routes' | 'local_hub_estimate'>(
    'local_hub_estimate'
  );
  const [calculatingRoute, setCalculatingRoute] = useState(false);

  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<OrderPaymentMethod>('COD');
  const initialUpiCheck = validateUpiId(initialUpiId);
  const [upiVerifiedInfo, setUpiVerifiedInfo] = useState<UpiVerifiedInfo | null>(
    initialUpiCheck.valid
      ? {
          upiId: initialUpiCheck.normalized,
          appName: initialUpiCheck.appLabel,
          amount: 0,
          utr: '',
        }
      : null
  );
  const [submitting, setSubmitting] = useState(false);

  // Google Maps Grounding Landmark Finder
  const [landmarkQuery, setLandmarkQuery] = useState('');
  const [groundingLoading, setGroundingLoading] = useState(false);
  const [groundingResult, setGroundingResult] = useState<MapsGroundingResult | null>(null);
  const [groundingError, setGroundingError] = useState<string | null>(null);

  const estimate = calculateRideFare(service, zone, distanceKm, settings);

  // Instant local recalculation + background Google Routes v2 sync whenever pickup/drop/service change
  useEffect(() => {
    const cleanPickup = pickup.trim();
    const cleanDrop = drop.trim();
    if (!cleanPickup || !cleanDrop) return;

    const local = estimateLocalRouteMetrics(cleanPickup, cleanDrop);
    if (!manualDistanceOverride) {
      setDistanceKm(local.distanceKm);
      setDurationMins(local.durationMins);
      setZone(local.zone);
    }
    setOriginCoords(
      local.originHub
        ? { lat: local.originHub.lat, lng: local.originHub.lng }
        : DEFAULT_CENTER
    );
    setDestinationCoords(
      local.destinationHub
        ? { lat: local.destinationHub.lat, lng: local.destinationHub.lng }
        : { lat: 26.7078, lng: 89.1389 }
    );
    setEncodedPolyline(undefined);
    setRouteSource('local_hub_estimate');

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCalculatingRoute(true);
      try {
        const res = await apiRequest<
          RouteComputationResult & { quotaExceeded?: boolean }
        >('/api/maps/route', {
          method: 'POST',
          body: JSON.stringify({ pickup: cleanPickup, drop: cleanDrop, service }),
        });
        if (cancelled) return;
        if (res.quotaExceeded) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        if (!manualDistanceOverride) {
          setDistanceKm(res.distanceKm);
          setDurationMins(res.durationMins);
          setZone(res.zone);
        }
        if (res.originCoords) setOriginCoords(res.originCoords);
        if (res.destinationCoords) setDestinationCoords(res.destinationCoords);
        setEncodedPolyline(res.encodedPolyline);
        setRouteSource(res.source);
      } catch {
        // Keep instant local route estimate on network fallback
      } finally {
        if (!cancelled) setCalculatingRoute(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pickup, drop, service, manualDistanceOverride]);

  const applyPresetRoute = (preset: BirparaRoutePreset) => {
    setManualDistanceOverride(false);
    setPickup(preset.pickup);
    setDrop(preset.drop);
    setZone(preset.zone);
    setDistanceKm(preset.distanceKm);
  };

  const handleSelectPickupPoint = (point: string) => {
    setManualDistanceOverride(false);
    setPickup(point);
  };

  const handleSelectDropPoint = (point: string) => {
    setManualDistanceOverride(false);
    setDrop(point);
  };

  const handleLandmarkSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = landmarkQuery.trim();
    if (!q) return;
    setGroundingLoading(true);
    setGroundingError(null);
    try {
      const res = await apiRequest<MapsGroundingResult>('/api/ai/maps-grounding', {
        method: 'POST',
        body: JSON.stringify({ query: q }),
      });
      setGroundingResult(res);
    } catch (err) {
      setGroundingError(
        err instanceof Error
          ? err.message
          : 'Landmark finder is temporarily unavailable. You can type any custom address directly.'
      );
    } finally {
      setGroundingLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (paymentMethod === 'UPI' && !upiVerifiedInfo) {
      onNotify?.(
        'Connect Your UPI ID',
        'Enter and save your UPI ID above (from any UPI app), or switch to Cash to Rider.',
        'warning'
      );
      return;
    }
    setSubmitting(true);
    try {
      await onBookRide({
        service,
        zone,
        distanceKm,
        pickup: pickup.trim(),
        drop: drop.trim(),
        receiverName: service === 'Quick Parcel Delivery' ? receiverName : undefined,
        receiverPhone: service === 'Quick Parcel Delivery' ? receiverPhone : undefined,
        paymentMethod,
        upiUtr: paymentMethod === 'UPI' ? upiVerifiedInfo?.utr : undefined,
        upiApp: paymentMethod === 'UPI' ? upiVerifiedInfo?.appName : undefined,
        upiId: paymentMethod === 'UPI' ? upiVerifiedInfo?.upiId : undefined,
      });
      setUpiVerifiedInfo(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Booking Form Column */}
        <section className="lg:col-span-7 min-w-0 bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-5 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                Birpara · Ethalbari · Gairkata · Telipara · Dalgaon
              </span>
              <h1 className="text-2xl font-extrabold text-[#111111] dark:text-white mt-1">
                Book Toto, Bike Taxi or Parcel Drop
              </h1>
              <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                Inside Birpara: <strong className="text-[#111111] dark:text-[#FCEE00]">₹{settings.rideBaseFare} base + ₹{settings.ridePerKmInside}/km</strong> · Outside Birpara: <strong className="text-[#111111] dark:text-[#FCEE00]">₹{settings.ridePerKmOutside}/km</strong>.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFFDF0] dark:bg-[#23200D] border border-[#FCEE00] text-[11px] font-extrabold text-[#111111] dark:text-[#FCEE00] whitespace-nowrap">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>4-Digit Ride OTP</span>
            </span>
          </div>

          {/* Quick Popular Route Presets */}
          <div className="space-y-2">
            <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300 block">
              Quick Corridor Presets (One-Tap Fill)
            </span>
            <div className="flex flex-wrap gap-2">
              {routePresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPresetRoute(preset)}
                  className="px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-[#FCEE00] dark:hover:bg-[#FCEE00] dark:hover:text-[#111111] text-xs font-semibold text-[#111111] dark:text-neutral-200 transition whitespace-nowrap"
                >
                  {preset.pickup.replace('Birpara ', '')} → {preset.drop.replace('Birpara ', '')} ({preset.distanceKm} km)
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="ride-service" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                  Service Type
                </label>
                <select
                  id="ride-service"
                  value={service}
                  onChange={(e) => setService(e.target.value as RideServiceType)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-semibold"
                >
                  <option value="Shared Toto">Shared Toto</option>
                  <option value="Private Toto">Private Toto (1.5×)</option>
                  <option value="Bike Taxi">Bike Taxi</option>
                  <option value="Quick Parcel Delivery">Quick Parcel Delivery</option>
                </select>
              </div>

              <div>
                <label htmlFor="ride-zone" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                  Trip Zone
                </label>
                <select
                  id="ride-zone"
                  value={zone}
                  onChange={(e) => setZone(e.target.value === 'outside' ? 'outside' : 'inside')}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-semibold"
                >
                  <option value="inside">
                    Inside Birpara (₹{settings.rideBaseFare} + ₹{settings.ridePerKmInside}/km)
                  </option>
                  <option value="outside">
                    Outside Birpara (₹{settings.ridePerKmOutside}/km)
                  </option>
                </select>
              </div>
            </div>

            {/* Preset OR Custom Pickup Point & Drop / Pick-Out Point */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Pickup Point */}
              <div className="space-y-2 p-3.5 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-800">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="ride-pickup" className="text-xs font-extrabold text-[#111111] dark:text-white">
                    Pickup Point (Preset or Custom)
                  </label>
                  <select
                    aria-label="Choose preset pickup point"
                    value={RIDE_PRESET_LOCATIONS.includes(pickup) ? pickup : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        handleSelectPickupPoint(e.target.value);
                      }
                    }}
                    className="text-[11px] font-bold px-2 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  >
                    <option value="__custom__">Custom Text</option>
                    {RIDE_PRESET_LOCATIONS.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="ride-pickup"
                    type="text"
                    required
                    value={pickup}
                    onChange={(e) => handleSelectPickupPoint(e.target.value)}
                    placeholder="Type custom pickup or pick preset..."
                    className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {RIDE_PRESET_LOCATIONS.map((loc) => (
                    <button
                      key={`pu-${loc}`}
                      type="button"
                      onClick={() => handleSelectPickupPoint(loc)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition ${
                        pickup === loc
                          ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                          : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
                      }`}
                    >
                      {loc}
                    </button>
                  ))}
                </div>
              </div>

              {/* Drop / Pick-Out Point */}
              <div className="space-y-2 p-3.5 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-800">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="ride-drop" className="text-xs font-extrabold text-[#111111] dark:text-white">
                    Drop / Pick-Out Point
                  </label>
                  <select
                    aria-label="Choose preset drop or pick-out point"
                    value={RIDE_PRESET_LOCATIONS.includes(drop) ? drop : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        handleSelectDropPoint(e.target.value);
                      }
                    }}
                    className="text-[11px] font-bold px-2 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  >
                    <option value="__custom__">Custom Text</option>
                    {RIDE_PRESET_LOCATIONS.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="relative">
                  <Navigation className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="ride-drop"
                    type="text"
                    required
                    value={drop}
                    onChange={(e) => handleSelectDropPoint(e.target.value)}
                    placeholder="Type custom drop / pick-out point..."
                    className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {RIDE_PRESET_LOCATIONS.map((loc) => (
                    <button
                      key={`dr-${loc}`}
                      type="button"
                      onClick={() => handleSelectDropPoint(loc)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition ${
                        drop === loc
                          ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                          : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
                      }`}
                    >
                      {loc}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {service === 'Quick Parcel Delivery' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-4 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-800">
                <div>
                  <label htmlFor="parcel-receiver-name" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    Parcel Receiver Name
                  </label>
                  <input
                    id="parcel-receiver-name"
                    type="text"
                    required
                    value={receiverName}
                    onChange={(e) => setReceiverName(e.target.value)}
                    placeholder="Who will collect the parcel?"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="parcel-receiver-phone" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    Receiver Mobile Number
                  </label>
                  <input
                    id="parcel-receiver-phone"
                    type="tel"
                    required
                    maxLength={10}
                    value={receiverPhone}
                    onChange={(e) => setReceiverPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="10-digit mobile"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm tabular-nums"
                  />
                </div>
              </div>
            )}

            {/* Auto-Computed Distance + Manual Fine-Tune */}
            <div className="p-4 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="ride-distance-num" className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-2">
                  <span>Distance &amp; ETA</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                    <Clock className="w-3 h-3" />
                    <span className="tabular-nums">~{durationMins} min</span>
                    {calculatingRoute ? ' · syncing route...' : ''}
                  </span>
                </label>

                <div className="flex items-center gap-2">
                  {manualDistanceOverride && (
                    <button
                      type="button"
                      onClick={() => setManualDistanceOverride(false)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#111111] dark:text-[#FCEE00] underline"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Auto-calc</span>
                    </button>
                  )}
                  <span className="text-xs font-extrabold text-[#111111] dark:text-[#FCEE00] tabular-nums">
                    {distanceKm} km ({zone === 'inside' ? 'Inside' : 'Outside'})
                  </span>
                </div>
              </div>

              <input
                type="range"
                aria-label="Distance slider"
                min={1}
                max={50}
                value={Math.min(50, distanceKm)}
                onChange={(e) => {
                  setManualDistanceOverride(true);
                  setDistanceKm(Number(e.target.value));
                }}
                className="w-full accent-[#111111] dark:accent-[#FCEE00]"
              />
              <input
                id="ride-distance-num"
                type="number"
                min={1}
                max={150}
                value={distanceKm}
                onChange={(e) => {
                  setManualDistanceOverride(true);
                  setDistanceKm(Math.max(1, Number(e.target.value) || 1));
                }}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-bold tabular-nums"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('COD')}
                className={`min-h-[42px] rounded-xl text-xs font-bold border ${
                  paymentMethod === 'COD'
                    ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                    : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700'
                }`}
              >
                Cash to Rider
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('UPI')}
                className={`min-h-[42px] rounded-xl text-xs font-bold border ${
                  paymentMethod === 'UPI'
                    ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                    : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700'
                }`}
              >
                Pay via UPI
              </button>
            </div>

            {paymentMethod === 'UPI' && (
              <UpiPaymentWidget
                compact
                title="Pay Ride via UPI (Any UPI App)"
                subtitle="Save your UPI ID and launch PhonePe, GPay, Paytm, BHIM, or scan QR."
                defaultAmount={Math.max(1, estimate.fare)}
                allowCustomAmount
                initialUpiId={initialUpiId}
                paymentNote={`A2Z Bazar ${service}`}
                verifiedInfo={upiVerifiedInfo}
                submitLabel="Save UPI ID & Confirm"
                onConfirmUtr={async (info) => {
                  setUpiVerifiedInfo(info);
                  await onSaveUpiId?.(info.upiId, info.appName);
                  onNotify?.('Ride UPI Ready', `${info.upiId} saved for your ride.`, 'success');
                }}
                onResetVerified={() => setUpiVerifiedInfo(null)}
              />
            )}

            <div className="p-4 rounded-2xl bg-[#FFFDF0] dark:bg-[#23200D] border border-[#FCEE00] flex items-center justify-between gap-4">
              <div>
                <span className="text-xs font-bold text-neutral-600 dark:text-neutral-300 block">
                  Transparent Estimated Fare ({durationMins} mins)
                </span>
                <span data-testid="ride-estimated-fare" className="text-2xl font-extrabold text-[#111111] dark:text-[#FCEE00] tabular-nums">
                  ₹{estimate.fare}
                </span>
              </div>
              <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 text-right tabular-nums">
                {estimate.formulaNote}
              </span>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] py-3 rounded-xl bg-[#111111] hover:bg-neutral-800 text-[#FCEE00] font-extrabold text-sm transition"
            >
              {submitting ? 'Booking...' : `Confirm ${service} · ₹${estimate.fare}`}
            </button>
          </form>
        </section>

        {/* Right Column: Live Map, Local Landmark Finder & Service Options */}
        <aside className="lg:col-span-5 min-w-0 space-y-4">
          {/* Interactive Google Map / Birpara Route Preview */}
          <div className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-[#111111] dark:text-white">
                  Live Corridor Map &amp; Route Preview
                </h2>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {pickup || 'Pickup'} → {drop || 'Drop'} · {distanceKm} km (~{durationMins} min)
                </p>
              </div>
              <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                {routeSource === 'google_routes' ? 'Google Routes' : 'Local Hub Calc'}
              </span>
            </div>

            {GOOGLE_MAPS_API_KEY ? (
              <div className="h-[260px] sm:h-[290px] w-full rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-700">
                <APIProvider apiKey={GOOGLE_MAPS_API_KEY} language="en" region="IN">
                  <GoogleMap
                    mapId="DEMO_MAP_ID"
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    defaultCenter={DEFAULT_CENTER}
                    defaultZoom={12}
                    gestureHandling="greedy"
                    className="w-full h-full"
                  >
                    <AdvancedMarker position={originCoords} title={`Pickup: ${pickup}`}>
                      <Pin background="#FCEE00" borderColor="#111111" glyphColor="#111111" />
                    </AdvancedMarker>
                    <AdvancedMarker position={destinationCoords} title={`Drop: ${drop}`}>
                      <Pin background="#111111" borderColor="#FCEE00" glyphColor="#FCEE00" />
                    </AdvancedMarker>
                    {BIRPARA_LOCATION_HUBS.slice(0, 5).map((hub) => (
                      <AdvancedMarker
                        key={hub.id}
                        position={{ lat: hub.lat, lng: hub.lng }}
                        title={hub.name}
                      />
                    ))}
                    <RidePolylineOverlay
                      originCoords={originCoords}
                      destinationCoords={destinationCoords}
                      encodedPolyline={encodedPolyline}
                    />
                  </GoogleMap>
                </APIProvider>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-[#FFFDF0] dark:bg-[#1E1E22] border border-[#FCEE00]/70 space-y-2 text-xs">
                <div className="font-extrabold text-[#111111] dark:text-[#FCEE00]">
                  Corridor Summary: {pickup} → {drop}
                </div>
                <div className="grid grid-cols-3 gap-2 text-center pt-1">
                  <div className="p-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700">
                    <div className="text-[10px] text-neutral-500">Distance</div>
                    <div className="font-extrabold tabular-nums">{distanceKm} km</div>
                  </div>
                  <div className="p-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700">
                    <div className="text-[10px] text-neutral-500">Est. Time</div>
                    <div className="font-extrabold tabular-nums">{durationMins} min</div>
                  </div>
                  <div className="p-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700">
                    <div className="text-[10px] text-neutral-500">Fare</div>
                    <div className="font-extrabold tabular-nums">₹{estimate.fare}</div>
                  </div>
                </div>
              </div>
            )}

            {/* Local Landmark Finder via Gemini Maps Grounding */}
            <form onSubmit={handleLandmarkSearch} className="space-y-2 pt-1">
              <label htmlFor="landmark-finder" className="block text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                Find Birpara / Dooars Landmark (Optional)
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="landmark-finder"
                    type="text"
                    value={landmarkQuery}
                    onChange={(e) => setLandmarkQuery(e.target.value)}
                    placeholder="e.g., Birpara Hospital or Ethalbari UCO Bank"
                    className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={groundingLoading}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#111111] text-[#FCEE00] text-xs font-extrabold whitespace-nowrap"
                >
                  {groundingLoading ? 'Finding...' : 'Find'}
                </button>
              </div>
            </form>

            {groundingError && (
              <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 p-2.5 rounded-xl">
                {groundingError}
              </p>
            )}

            {groundingResult && (
              <div className="p-3 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-700 space-y-2 text-xs">
                <p className="text-neutral-700 dark:text-neutral-200 leading-relaxed">
                  {groundingResult.answer}
                </p>
                {groundingResult.places.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {groundingResult.places.map((pl) => (
                      <div key={`${pl.title}-${pl.uri}`} className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleSelectDropPoint(pl.title)}
                          className="px-2 py-1 rounded-lg bg-[#FCEE00] text-[#111111] text-[11px] font-bold"
                        >
                          Use as Drop: {pl.title}
                        </button>
                        <a
                          href={pl.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${pl.title} in Google Maps`}
                          className="p-1 rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-800"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <h2 className="text-base font-extrabold text-[#111111] dark:text-white">
            Transport &amp; Parcel Options
          </h2>
          {[
            {
              title: 'Shared Toto',
              rate: `₹${settings.rideBaseFare} + ₹${settings.ridePerKmInside}/km`,
              desc: 'Daily shared local transport across Birpara wards and markets.',
            },
            {
              title: 'Private Toto',
              rate: '1.5× Local Rate',
              desc: 'Reserved Toto for family trips, hospital visits, or groceries.',
            },
            {
              title: 'Bike Taxi',
              rate: `₹${settings.rideBaseFare} + ₹${settings.ridePerKmInside}/km`,
              desc: 'Fast single-passenger commute with helmet and 4-digit OTP check.',
            },
            {
              title: 'Quick Parcel Delivery',
              rate: `₹${settings.ridePerKmOutside}/km outside`,
              desc: 'Hand-to-hand parcel drop with receiver mobile and 4-digit OTP.',
            },
          ].map((opt) => (
            <div
              key={opt.title}
              className="p-4 rounded-2xl bg-white dark:bg-[#161618] border border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4"
            >
              <div>
                <div className="text-sm font-extrabold text-[#111111] dark:text-white">{opt.title}</div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">{opt.desc}</p>
              </div>
              <span className="text-xs font-extrabold text-[#111111] bg-[#FCEE00] px-2.5 py-1 rounded-lg whitespace-nowrap tabular-nums">
                {opt.rate}
              </span>
            </div>
          ))}
        </aside>
      </div>
    </main>
  );
}
