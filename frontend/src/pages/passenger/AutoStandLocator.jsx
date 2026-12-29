import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  MapPin,
  Search,
  Clock,
  Users,
  ShieldCheck,
  Navigation,
  Car,
  RefreshCw,
} from 'lucide-react';
import Layout from '../../components/Layout';
import StandMap from '../../components/StandMap';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import { api } from '../../lib/api';
import { cn } from '../../lib/format';

export default function AutoStandLocator() {
  const [stands, setStands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterPrepaid, setFilterPrepaid] = useState('all'); // all | prepaid | standard
  const [selectedStandId, setSelectedStandId] = useState(null);

  const loadStands = async () => {
    setLoading(true);
    try {
      const data = await api.get('/api/stands');
      const list = Array.isArray(data) ? data : data?.stands || data?.items || [];
      setStands(list);
      if (list.length > 0 && !selectedStandId) {
        setSelectedStandId(list[0].id);
      }
    } catch {
      setStands([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStands();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredStands = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stands.filter((stand) => {
      if (filterPrepaid === 'prepaid' && !stand.is_prepaid) return false;
      if (filterPrepaid === 'standard' && stand.is_prepaid) return false;
      if (!q) return true;
      return (
        String(stand.name || '').toLowerCase().includes(q) ||
        String(stand.area || '').toLowerCase().includes(q) ||
        String(stand.address || '').toLowerCase().includes(q) ||
        String(stand.code || '').toLowerCase().includes(q)
      );
    });
  }, [stands, search, filterPrepaid]);

  const totalAvailableAutos = useMemo(
    () => stands.reduce((sum, s) => sum + Number(s.available_autos || 0), 0),
    [stands]
  );

  const prepaidCount = useMemo(() => stands.filter((s) => s.is_prepaid).length, [stands]);

  return (
    <Layout title="Authorized Auto Stands Map">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-auto-600">
              Shivamogga City Network
            </p>
            <h1 className="text-2xl font-extrabold text-slate-900">
              Authorized Prepaid Auto Stands
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Explore Traffic Police approved auto stands, live available vehicles, operating hours,
              and start a prepaid booking directly from any stand.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={loadStands} className="btn-secondary">
              <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
              Refresh
            </button>
            <Link to="/book" className="btn-amber">
              <Navigation className="h-4 w-4" />
              Book Auto
            </Link>
          </div>
        </div>

        {/* Summary pills */}
        <div className="flex flex-wrap gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-900 px-3 py-1 text-xs font-semibold text-white">
            <MapPin className="h-3.5 w-3.5 text-auto-400" />
            {stands.length} Total Stands
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5" />
            {prepaidCount} Prepaid Booths
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-900">
            <Car className="h-3.5 w-3.5" />
            {totalAvailableAutos} Autos Currently Available
          </span>
        </div>

        {loading ? (
          <LoadingSpinner label="Loading Shivamogga auto stands…" />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Searchable List */}
            <div className="lg:col-span-5 space-y-3 order-2 lg:order-1">
              <div className="civic-card p-3.5 space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search stand, area (e.g., Bus Stand, Railway, Gopi Circle)…"
                    className="input-field pl-9"
                  />
                </div>
                <div className="flex gap-1.5">
                  {[
                    { id: 'all', label: `All (${stands.length})` },
                    { id: 'prepaid', label: `Prepaid (${prepaidCount})` },
                    { id: 'standard', label: `Standard (${stands.length - prepaidCount})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterPrepaid(tab.id)}
                      className={cn(
                        'flex-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition',
                        filterPrepaid === tab.id
                          ? 'bg-navy-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredStands.length === 0 ? (
                <EmptyState
                  icon={MapPin}
                  title="No matching stands"
                  description="Try clearing your search filter to see all Shivamogga auto stands."
                />
              ) : (
                <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                  {filteredStands.map((stand) => {
                    const isSelected = Number(selectedStandId) === Number(stand.id);
                    return (
                      <div
                        key={stand.id}
                        onClick={() => setSelectedStandId(stand.id)}
                        className={cn(
                          'civic-card-3d p-4 cursor-pointer transition hover:-translate-y-0.5',
                          isSelected
                            ? 'border-2 border-auto-500 bg-amber-50/40'
                            : 'hover:border-slate-300'
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                {stand.code}
                              </span>
                              {stand.is_prepaid ? (
                                <span className="rounded-full bg-emerald-100 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                  Prepaid Booth
                                </span>
                              ) : (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                  Authorized Stand
                                </span>
                              )}
                            </div>
                            <h3 className="mt-1.5 text-sm font-extrabold text-slate-900">
                              {stand.name}
                            </h3>
                            <p className="text-xs text-slate-500">{stand.area}</p>
                            {stand.address && (
                              <p className="mt-0.5 text-[11px] text-slate-400 line-clamp-1">
                                {stand.address}
                              </p>
                            )}
                          </div>

                          <div className="text-right shrink-0">
                            <div
                              className={cn(
                                'inline-flex flex-col items-center rounded-xl px-2.5 py-1.5 border',
                                Number(stand.available_autos) > 0
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-slate-50 border-slate-200 text-slate-500'
                              )}
                            >
                              <span className="text-base font-extrabold leading-none tabular-nums">
                                {stand.available_autos ?? 0}
                              </span>
                              <span className="text-[9px] font-semibold uppercase mt-0.5">
                                Available
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-[11px] text-slate-600">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 text-slate-400" />
                              {stand.operating_hours || '05:00 - 23:00'}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Users className="h-3.5 w-3.5 text-slate-400" />
                              Capacity: {stand.capacity}
                            </span>
                          </div>

                          <Link
                            to={`/book?standId=${stand.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-navy-800 transition"
                          >
                            <Navigation className="h-3 w-3" />
                            Book from this stand
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Interactive Map */}
            <div className="lg:col-span-7 space-y-3 order-1 lg:order-2 lg:sticky lg:top-20">
              <div className="civic-card-3d p-1.5">
                <StandMap
                  stands={filteredStands}
                  selectedStandId={selectedStandId}
                  onSelectStand={(stand) => setSelectedStandId(stand.id)}
                  height="560px"
                  showRoute={false}
                />
              </div>
              <p className="text-[11px] text-slate-500 text-center">
                Map markers display live count of online verified autos near each Shivamogga stand.
                Click any marker to inspect details or start a booking.
              </p>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
