import React, { useState, useEffect, useMemo } from 'react';
import {
  BarChart3,
  Eye,
  MousePointerClick,
  Download,
  Smartphone,
  Globe,
  MapPin,
  RefreshCw,
  Calendar,
  TrendingUp,
  Clock,
  Search,
  ExternalLink,
  Filter,
  Monitor
} from 'lucide-react';
import api from '../../utils/api';

const EVENT_COLORS = {
  visit: { bg: '#eef2ff', text: '#4338ca', border: '#c7d2fe', line: '#556ee6', label: 'Visit' },
  click: { bg: '#fef3c7', text: '#b45309', border: '#fde68a', line: '#f59e0b', label: 'Click' },
  download: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0', line: '#10b981', label: 'Download' },
  install: { bg: '#f3e8ff', text: '#7e22ce', border: '#d8b4fe', line: '#9333ea', label: 'Install' }
};

const AnalyticsDashboard = ({ getHeaders }) => {
  const [range, setRange] = useState('7d');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);

  // Chart toggles & tooltip state
  const [visibleSeries, setVisibleSeries] = useState({
    visits: true,
    clicks: true,
    downloads: true,
    installs: true
  });
  const [hoveredIdx, setHoveredIdx] = useState(null);

  // Table filters
  const [sourceSearch, setSourceSearch] = useState('');
  const [citySearch, setCitySearch] = useState('');
  const [eventFilter, setEventFilter] = useState('all');
  const [eventSearch, setEventSearch] = useState('');

  const fetchReport = async (overrideRange = range, customStart = startDate, customEnd = endDate) => {
    setLoading(true);
    setError('');
    try {
      let url = `/admin/analytics/report?range=${encodeURIComponent(overrideRange)}`;
      if (customStart && customEnd) {
        url += `&startDate=${encodeURIComponent(customStart)}&endDate=${encodeURIComponent(customEnd)}`;
      }
      const res = await api.get(url, getHeaders ? getHeaders() : undefined);
      if (res.data && res.data.success === '1') {
        setReport(res.data.data);
      } else {
        setError(res.data?.msg || 'Failed to load analytics report');
      }
    } catch (err) {
      setError(err.response?.data?.msg || err.message || 'Error loading analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport('7d', '', '');
  }, []);

  const handleRangeClick = (newRange) => {
    setRange(newRange);
    setStartDate('');
    setEndDate('');
    fetchReport(newRange, '', '');
  };

  const handleCustomApply = (e) => {
    e.preventDefault();
    if (!startDate || !endDate) return;
    setRange('custom');
    fetchReport('custom', startDate, endDate);
  };

  const handleTestTracking = async () => {
    setError('');
    try {
      const res = await api.get('/analytics/track', {
        params: {
          event_type: 'visit',
          session_id: 'admin_test_' + Date.now(),
          source_url: window.location.origin,
          landing_url: window.location.href,
          page_name: 'admin_test'
        }
      });
      if (res.data?.success === '1') {
        await fetchReport();
      } else {
        setError('Test tracking returned failure: ' + JSON.stringify(res.data));
      }
    } catch (err) {
      setError('Test tracking error: ' + (err.response?.data?.msg || err.message));
    }
  };

  const summary = report?.summary || {
    total_visits: 0,
    unique_visitors: 0,
    total_clicks: 0,
    unique_clickers: 0,
    total_downloads: 0,
    unique_downloaders: 0,
    total_installs: 0,
    unique_installs: 0,
    ctr: 0,
    download_rate: 0,
    install_rate: 0,
    overall_conversion: 0
  };

  const dailyTrend = report?.daily_trend || [];
  const topSources = useMemo(() => {
    const list = report?.top_sources || [];
    if (!sourceSearch.trim()) return list;
    const q = sourceSearch.toLowerCase();
    return list.filter(
      (s) =>
        String(s.source_domain || '').toLowerCase().includes(q) ||
        String(s.sample_url || '').toLowerCase().includes(q)
    );
  }, [report, sourceSearch]);

  const byCity = useMemo(() => {
    const list = report?.locations?.by_city || [];
    if (!citySearch.trim()) return list;
    const q = citySearch.toLowerCase();
    return list.filter(
      (c) =>
        String(c.city || '').toLowerCase().includes(q) ||
        String(c.region || '').toLowerCase().includes(q) ||
        String(c.country || '').toLowerCase().includes(q)
    );
  }, [report, citySearch]);

  const filteredEvents = useMemo(() => {
    let list = report?.recent_events || [];
    if (eventFilter !== 'all') {
      list = list.filter((e) => e.event_type === eventFilter);
    }
    if (eventSearch.trim()) {
      const q = eventSearch.toLowerCase();
      list = list.filter(
        (e) =>
          String(e.city || '').toLowerCase().includes(q) ||
          String(e.region || '').toLowerCase().includes(q) ||
          String(e.source_domain || '').toLowerCase().includes(q) ||
          String(e.source_url || '').toLowerCase().includes(q) ||
          String(e.ip_address || '').toLowerCase().includes(q) ||
          String(e.page_name || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [report, eventFilter, eventSearch]);

  // SVG Trend Chart Geometry
  const chartData = useMemo(() => {
    if (!dailyTrend.length) return null;
    const width = 760;
    const height = 240;
    const padL = 44;
    const padR = 20;
    const padT = 20;
    const padB = 34;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    let maxVal = 1;
    dailyTrend.forEach((d) => {
      if (visibleSeries.visits) maxVal = Math.max(maxVal, d.visits);
      if (visibleSeries.clicks) maxVal = Math.max(maxVal, d.clicks);
      if (visibleSeries.downloads) maxVal = Math.max(maxVal, d.downloads);
      if (visibleSeries.installs) maxVal = Math.max(maxVal, d.installs);
    });
    maxVal = Math.ceil(maxVal * 1.15);

    const getX = (idx) =>
      dailyTrend.length === 1 ? padL + plotW / 2 : padL + (idx / (dailyTrend.length - 1)) * plotW;
    const getY = (val) => padT + plotH - (val / maxVal) * plotH;

    const buildPath = (key) =>
      dailyTrend
        .map((d, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(idx).toFixed(1)} ${getY(d[key]).toFixed(1)}`)
        .join(' ');

    return { width, height, padL, padR, padT, padB, plotW, plotH, maxVal, getX, getY, buildPath };
  }, [dailyTrend, visibleSeries]);

  // 24-Hour Heatmap
  const hourlyMap = useMemo(() => {
    const map = Array.from({ length: 24 }, (_, h) => ({ hour: h, visits: 0, downloads: 0 }));
    (report?.hourly_heatmap || []).forEach((r) => {
      if (r.hour >= 0 && r.hour < 24) {
        map[r.hour] = { hour: r.hour, visits: r.visits, downloads: r.downloads };
      }
    });
    return map;
  }, [report]);

  const maxHourly = Math.max(1, ...hourlyMap.map((h) => h.visits));
  const maxCityVisits = Math.max(1, ...(byCity.map((c) => c.visits + c.downloads + c.installs)));

  const cardStyle = {
    backgroundColor: '#ffffff',
    borderRadius: '12px',
    padding: '20px',
    boxShadow: '0 2px 10px rgba(0, 0, 0, 0.05)',
    border: '1px solid #eef2f7'
  };

  const renderProgressBreakdown = (items = [], accentColor = '#556ee6') => {
    const total = items.reduce((acc, it) => acc + it.count, 0) || 1;
    if (items.length === 0) {
      return <div style={{ color: '#94a3b8', fontSize: '0.84rem', padding: '12px 0' }}>No data recorded yet.</div>;
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {items.slice(0, 6).map((item, idx) => {
          const pct = Math.round((item.count / total) * 100);
          return (
            <div key={idx}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginBottom: '4px' }}>
                <span style={{ fontWeight: '600', color: '#334155' }}>{item.name}</span>
                <span style={{ color: '#64748b', fontWeight: '600' }}>
                  {item.count.toLocaleString()} <span style={{ color: '#94a3b8', fontWeight: '400' }}>({pct}%)</span>
                </span>
              </div>
              <div style={{ width: '100%', height: '7px', backgroundColor: '#f1f5f9', borderRadius: '999px', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${pct}%`,
                    height: '100%',
                    backgroundColor: accentColor,
                    borderRadius: '999px',
                    transition: 'width 0.35s ease'
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* 1. HEADER & FILTER BAR */}
      <div
        style={{
          ...cardStyle,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          background: 'linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                background: 'linear-gradient(135deg, #556ee6 0%, #3b82f6 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff'
              }}
            >
              <BarChart3 size={22} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '700', color: '#1e293b' }}>
                Traffic, Download &amp; APK Install Analytics
              </h2>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b' }}>
                Deep analysis of Referrer URLs, Clicks, APK Downloads, Installs, City Locations &amp; Devices
              </p>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          {[
            { id: 'today', label: 'Today' },
            { id: '7d', label: '7 Days' },
            { id: '30d', label: '30 Days' },
            { id: 'all', label: 'All Time' }
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => handleRangeClick(btn.id)}
              style={{
                padding: '7px 14px',
                borderRadius: '8px',
                fontSize: '0.82rem',
                fontWeight: '600',
                cursor: 'pointer',
                border: range === btn.id ? '1px solid #556ee6' : '1px solid #e2e8f0',
                backgroundColor: range === btn.id ? '#556ee6' : '#ffffff',
                color: range === btn.id ? '#ffffff' : '#475569',
                transition: 'all 0.15s ease'
              }}
            >
              {btn.label}
            </button>
          ))}

          <form onSubmit={handleCustomApply} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
            />
            <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
            />
            <button
              type="submit"
              disabled={!startDate || !endDate}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: '#0f172a',
                color: '#ffffff',
                fontSize: '0.8rem',
                fontWeight: '600',
                cursor: startDate && endDate ? 'pointer' : 'not-allowed',
                opacity: startDate && endDate ? 1 : 0.5
              }}
            >
              Apply
            </button>
          </form>

          <button
            type="button"
            onClick={handleTestTracking}
            disabled={loading}
            title="Send a test visit event to verify database tracking"
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid #a7f3d0',
              backgroundColor: '#ecfdf5',
              color: '#047857',
              fontSize: '0.82rem',
              fontWeight: '600',
              cursor: 'pointer'
            }}
          >
            Test Tracking
          </button>

          <button
            type="button"
            onClick={() => fetchReport()}
            disabled={loading}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontSize: '0.82rem',
              fontWeight: '600',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div style={{ padding: '12px 16px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', borderRadius: '10px', fontSize: '0.88rem' }}>
          {error}
        </div>
      )}

      {/* 2. KPI SUMMARY CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        {/* Visits */}
        <div style={{ ...cardStyle, borderTop: '4px solid #556ee6' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase' }}>
                Total Page Visits
              </div>
              <div style={{ fontSize: '1.9rem', fontWeight: '800', color: '#1e293b', marginTop: '4px' }}>
                {summary.total_visits.toLocaleString()}
              </div>
            </div>
            <div style={{ padding: '10px', borderRadius: '10px', backgroundColor: '#eef2ff', color: '#556ee6' }}>
              <Eye size={22} />
            </div>
          </div>
          <div style={{ marginTop: '10px', fontSize: '0.8rem', color: '#475569' }}>
            Unique Visitors: <strong>{summary.unique_visitors.toLocaleString()}</strong>
          </div>
        </div>

        {/* Clicks */}
        <div style={{ ...cardStyle, borderTop: '4px solid #f59e0b' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase' }}>
                Install / CTA Clicks
              </div>
              <div style={{ fontSize: '1.9rem', fontWeight: '800', color: '#1e293b', marginTop: '4px' }}>
                {summary.total_clicks.toLocaleString()}
              </div>
            </div>
            <div style={{ padding: '10px', borderRadius: '10px', backgroundColor: '#fef3c7', color: '#d97706' }}>
              <MousePointerClick size={22} />
            </div>
          </div>
          <div style={{ marginTop: '10px', fontSize: '0.8rem', color: '#475569' }}>
            Click-Through Rate (CTR): <strong style={{ color: '#b45309' }}>{summary.ctr}%</strong> ({summary.unique_clickers} users)
          </div>
        </div>

        {/* Downloads */}
        <div style={{ ...cardStyle, borderTop: '4px solid #10b981' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase' }}>
                APK Downloads
              </div>
              <div style={{ fontSize: '1.9rem', fontWeight: '800', color: '#1e293b', marginTop: '4px' }}>
                {summary.total_downloads.toLocaleString()}
              </div>
            </div>
            <div style={{ padding: '10px', borderRadius: '10px', backgroundColor: '#ecfdf5', color: '#10b981' }}>
              <Download size={22} />
            </div>
          </div>
          <div style={{ marginTop: '10px', fontSize: '0.8rem', color: '#475569' }}>
            Download Rate (vs Clicks): <strong style={{ color: '#047857' }}>{summary.download_rate}%</strong> ({summary.unique_downloaders} users)
          </div>
        </div>

        {/* Installs */}
        <div style={{ ...cardStyle, borderTop: '4px solid #9333ea' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase' }}>
                APK Installs / Opens
              </div>
              <div style={{ fontSize: '1.9rem', fontWeight: '800', color: '#1e293b', marginTop: '4px' }}>
                {summary.total_installs.toLocaleString()}
              </div>
            </div>
            <div style={{ padding: '10px', borderRadius: '10px', backgroundColor: '#f3e8ff', color: '#9333ea' }}>
              <Smartphone size={22} />
            </div>
          </div>
          <div style={{ marginTop: '10px', fontSize: '0.8rem', color: '#475569' }}>
            Install Rate: <strong style={{ color: '#7e22ce' }}>{summary.install_rate}%</strong> | Overall Conv: <strong>{summary.overall_conversion}%</strong>
          </div>
        </div>
      </div>

      {/* 3. CONVERSION FUNNEL + TREND CHART */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
        {/* Conversion Funnel */}
        <div style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Filter size={17} color="#556ee6" />
              <span>Conversion Funnel</span>
            </h3>
            <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '600' }}>Visit → Click → Download → Install</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {[
              { label: '1. Page Visits', count: summary.total_visits, base: summary.total_visits || 1, color: '#556ee6', note: '100% Top of Funnel' },
              { label: '2. Install Button Clicks', count: summary.total_clicks, base: summary.total_visits || 1, color: '#f59e0b', note: `${summary.ctr}% of visits clicked` },
              { label: '3. APK Downloads', count: summary.total_downloads, base: summary.total_visits || 1, color: '#10b981', note: `${summary.download_rate}% of clicks completed` },
              { label: '4. APK Installs / App Opens', count: summary.total_installs, base: summary.total_visits || 1, color: '#9333ea', note: `${summary.install_rate}% of downloads opened` }
            ].map((step, i) => {
              const pct = Math.min(100, Math.max(step.count > 0 ? 4 : 0, Math.round((step.count / step.base) * 100)));
              return (
                <div key={i}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '5px', fontSize: '0.84rem' }}>
                    <span style={{ fontWeight: '700', color: '#334155' }}>{step.label}</span>
                    <span style={{ fontWeight: '800', color: '#0f172a' }}>
                      {step.count.toLocaleString()} <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '500' }}>({step.note})</span>
                    </span>
                  </div>
                  <div style={{ width: '100%', height: '14px', backgroundColor: '#f1f5f9', borderRadius: '8px', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${pct}%`,
                        height: '100%',
                        backgroundColor: step.color,
                        borderRadius: '8px',
                        transition: 'width 0.4s ease'
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Daily Trend Graph (SVG) */}
        <div style={cardStyle}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '12px' }}>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <TrendingUp size={17} color="#10b981" />
              <span>Daily Performance Trend</span>
            </h3>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {Object.entries(EVENT_COLORS).map(([key, cfg]) => {
                const plural = key === 'visit' ? 'visits' : key === 'click' ? 'clicks' : key === 'download' ? 'downloads' : 'installs';
                const active = visibleSeries[plural];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setVisibleSeries((p) => ({ ...p, [plural]: !p[plural] }))}
                    style={{
                      padding: '3px 9px',
                      borderRadius: '14px',
                      fontSize: '0.74rem',
                      fontWeight: '700',
                      cursor: 'pointer',
                      border: `1px solid ${active ? cfg.line : '#cbd5e1'}`,
                      backgroundColor: active ? cfg.bg : '#f8fafc',
                      color: active ? cfg.text : '#94a3b8'
                    }}
                  >
                    ● {cfg.label}s
                  </button>
                );
              })}
            </div>
          </div>

          {!chartData ? (
            <div style={{ height: '220px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: '0.88rem' }}>
              No daily trend data yet for the selected range.
            </div>
          ) : (
            <div style={{ position: 'relative', width: '100%', overflowX: 'auto' }}>
              <svg viewBox={`0 0 ${chartData.width} ${chartData.height}`} style={{ width: '100%', minWidth: '460px', height: 'auto' }}>
                {/* Horizontal gridlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
                  const y = chartData.padT + chartData.plotH * (1 - t);
                  const val = Math.round(chartData.maxVal * t);
                  return (
                    <g key={i}>
                      <line x1={chartData.padL} y1={y} x2={chartData.width - chartData.padR} y2={y} stroke="#f1f5f9" strokeWidth="1" />
                      <text x={chartData.padL - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#94a3b8">
                        {val}
                      </text>
                    </g>
                  );
                })}

                {/* Lines */}
                {visibleSeries.visits && (
                  <path d={chartData.buildPath('visits')} fill="none" stroke="#556ee6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                )}
                {visibleSeries.clicks && (
                  <path d={chartData.buildPath('clicks')} fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                )}
                {visibleSeries.downloads && (
                  <path d={chartData.buildPath('downloads')} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                )}
                {visibleSeries.installs && (
                  <path d={chartData.buildPath('installs')} fill="none" stroke="#9333ea" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                )}

                {/* Points + Hover Hitboxes + X Labels */}
                {dailyTrend.map((d, idx) => {
                  const x = chartData.getX(idx);
                  const showLabel = dailyTrend.length <= 10 || idx % Math.ceil(dailyTrend.length / 8) === 0 || idx === dailyTrend.length - 1;
                  return (
                    <g
                      key={d.date}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      style={{ cursor: 'pointer' }}
                    >
                      {hoveredIdx === idx && (
                        <line x1={x} y1={chartData.padT} x2={x} y2={chartData.padT + chartData.plotH} stroke="#cbd5e1" strokeDasharray="3 3" />
                      )}
                      {visibleSeries.visits && <circle cx={x} cy={chartData.getY(d.visits)} r={hoveredIdx === idx ? 5 : 3.5} fill="#556ee6" stroke="#fff" strokeWidth="1.5" />}
                      {visibleSeries.clicks && <circle cx={x} cy={chartData.getY(d.clicks)} r={hoveredIdx === idx ? 5 : 3.5} fill="#f59e0b" stroke="#fff" strokeWidth="1.5" />}
                      {visibleSeries.downloads && <circle cx={x} cy={chartData.getY(d.downloads)} r={hoveredIdx === idx ? 5 : 3.5} fill="#10b981" stroke="#fff" strokeWidth="1.5" />}
                      {visibleSeries.installs && <circle cx={x} cy={chartData.getY(d.installs)} r={hoveredIdx === idx ? 5 : 3.5} fill="#9333ea" stroke="#fff" strokeWidth="1.5" />}
                      {showLabel && (
                        <text x={x} y={chartData.height - 10} textAnchor="middle" fontSize="10" fill="#64748b">
                          {String(d.date).slice(5)}
                        </text>
                      )}
                      <rect x={x - 16} y={chartData.padT} width="32" height={chartData.plotH} fill="transparent" />
                    </g>
                  );
                })}
              </svg>

              {hoveredIdx !== null && dailyTrend[hoveredIdx] && (
                <div
                  style={{
                    marginTop: '6px',
                    padding: '8px 12px',
                    backgroundColor: '#0f172a',
                    color: '#ffffff',
                    borderRadius: '8px',
                    fontSize: '0.78rem',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '14px',
                    justifyContent: 'center'
                  }}
                >
                  <strong>{dailyTrend[hoveredIdx].date}</strong>
                  <span style={{ color: '#93c5fd' }}>Visits: {dailyTrend[hoveredIdx].visits}</span>
                  <span style={{ color: '#fcd34d' }}>Clicks: {dailyTrend[hoveredIdx].clicks}</span>
                  <span style={{ color: '#6ee7b7' }}>Downloads: {dailyTrend[hoveredIdx].downloads}</span>
                  <span style={{ color: '#d8b4fe' }}>Installs: {dailyTrend[hoveredIdx].installs}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 4. REFERRER URLs (TRAFFIC SOURCES) & CITY/LOCATION BREAKDOWN */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '16px' }}>
        {/* Referrer / Source URLs */}
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '10px', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Globe size={17} color="#556ee6" />
              <span>Traffic by Source / Referrer URL</span>
            </h3>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: '10px', top: '9px', color: '#94a3b8' }} />
              <input
                type="text"
                placeholder="Search URL / source..."
                value={sourceSearch}
                onChange={(e) => setSourceSearch(e.target.value)}
                style={{ padding: '6px 10px 6px 28px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.8rem', width: '180px' }}
              />
            </div>
          </div>

          <div style={{ overflowX: 'auto', maxHeight: '340px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left' }}>
                  <th style={{ padding: '10px 8px', color: '#475569' }}>Source / URL</th>
                  <th style={{ padding: '10px 6px', textAlign: 'center', color: '#556ee6' }}>Visits</th>
                  <th style={{ padding: '10px 6px', textAlign: 'center', color: '#d97706' }}>Clicks</th>
                  <th style={{ padding: '10px 6px', textAlign: 'center', color: '#059669' }}>Downloads</th>
                  <th style={{ padding: '10px 6px', textAlign: 'center', color: '#7e22ce' }}>Installs</th>
                  <th style={{ padding: '10px 6px', textAlign: 'center', color: '#475569' }}>Conv%</th>
                </tr>
              </thead>
              <tbody>
                {topSources.length === 0 ? (
                  <tr>
                    <td colSpan="6" style={{ padding: '24px', textAlign: 'center', color: '#94a3b8' }}>
                      No referrer traffic recorded yet.
                    </td>
                  </tr>
                ) : (
                  topSources.map((s, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '9px 8px', maxWidth: '210px' }}>
                        <div style={{ fontWeight: '700', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <span>{s.source_domain}</span>
                        </div>
                        {s.sample_url && (
                          <div
                            title={s.sample_url}
                            style={{ fontSize: '0.72rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                          >
                            {s.sample_url}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '9px 6px', textAlign: 'center', fontWeight: '700' }}>{s.visits}</td>
                      <td style={{ padding: '9px 6px', textAlign: 'center', fontWeight: '700', color: '#b45309' }}>{s.clicks}</td>
                      <td style={{ padding: '9px 6px', textAlign: 'center', fontWeight: '700', color: '#047857' }}>{s.downloads}</td>
                      <td style={{ padding: '9px 6px', textAlign: 'center', fontWeight: '700', color: '#7e22ce' }}>{s.installs}</td>
                      <td style={{ padding: '9px 6px', textAlign: 'center' }}>
                        <span style={{ backgroundColor: '#ecfdf5', color: '#047857', padding: '2px 7px', borderRadius: '10px', fontSize: '0.73rem', fontWeight: '700' }}>
                          {s.conversion_rate}%
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* City & Location Analytics */}
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '10px', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <MapPin size={17} color="#ef4444" />
              <span>Visitors &amp; Downloads by City / Location</span>
            </h3>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: '10px', top: '9px', color: '#94a3b8' }} />
              <input
                type="text"
                placeholder="Search city or state..."
                value={citySearch}
                onChange={(e) => setCitySearch(e.target.value)}
                style={{ padding: '6px 10px 6px 28px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.8rem', width: '170px' }}
              />
            </div>
          </div>

          <div style={{ overflowY: 'auto', maxHeight: '340px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {byCity.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                No city location data recorded yet.
              </div>
            ) : (
              byCity.map((c, idx) => {
                const total = c.visits + c.downloads + c.installs;
                const pct = Math.max(4, Math.round((total / maxCityVisits) * 100));
                return (
                  <div key={idx} style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: '#f8fafc', border: '1px solid #eef2f7' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px' }}>
                      <div>
                        <strong style={{ fontSize: '0.88rem', color: '#1e293b' }}>{c.city}</strong>
                        {(c.region || c.country) && (
                          <span style={{ fontSize: '0.74rem', color: '#64748b', marginLeft: '6px' }}>
                            {[c.region, c.country].filter((x) => x && x !== 'Unknown').join(', ')}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: '10px', fontSize: '0.75rem', fontWeight: '700' }}>
                        <span style={{ color: '#556ee6' }}>V: {c.visits}</span>
                        <span style={{ color: '#d97706' }}>C: {c.clicks}</span>
                        <span style={{ color: '#059669' }}>D: {c.downloads}</span>
                        <span style={{ color: '#7e22ce' }}>I: {c.installs}</span>
                      </div>
                    </div>
                    <div style={{ width: '100%', height: '6px', backgroundColor: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg, #556ee6, #10b981)', borderRadius: '999px' }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* 5. 24-HOUR PEAK TRAFFIC + DEVICE/OS/BROWSER + LANDING PAGES */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '16px' }}>
        {/* Hourly Heatmap */}
        <div style={cardStyle}>
          <h3 style={{ margin: '0 0 14px', fontSize: '0.96rem', fontWeight: '700', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock size={16} color="#0284c7" />
            <span>24-Hour Traffic Peak (IST)</span>
          </h3>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '130px', paddingTop: '10px', borderBottom: '1px solid #e2e8f0' }}>
            {hourlyMap.map((h) => {
              const barH = Math.max(h.visits > 0 ? 8 : 2, Math.round((h.visits / maxHourly) * 105));
              return (
                <div
                  key={h.hour}
                  title={`${h.hour}:00 IST — Visits: ${h.visits}, Downloads: ${h.downloads}`}
                  style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: `${barH}px`,
                      backgroundColor: h.visits > 0 ? '#3b82f6' : '#e2e8f0',
                      borderRadius: '3px 3px 0 0',
                      transition: 'height 0.3s ease'
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: '#94a3b8', marginTop: '6px' }}>
            <span>12 AM</span>
            <span>6 AM</span>
            <span>12 PM</span>
            <span>6 PM</span>
            <span>11 PM</span>
          </div>
        </div>

        {/* Device & OS Breakdown */}
        <div style={cardStyle}>
          <h3 style={{ margin: '0 0 14px', fontSize: '0.96rem', fontWeight: '700', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Monitor size={16} color="#10b981" />
            <span>Devices &amp; Operating Systems</span>
          </h3>
          {renderProgressBreakdown(report?.devices?.by_device, '#10b981')}
          <div style={{ borderTop: '1px solid #f1f5f9', margin: '14px 0' }} />
          {renderProgressBreakdown(report?.devices?.by_os, '#556ee6')}
        </div>

        {/* Browsers & Top Pages */}
        <div style={cardStyle}>
          <h3 style={{ margin: '0 0 14px', fontSize: '0.96rem', fontWeight: '700', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ExternalLink size={16} color="#f59e0b" />
            <span>Browsers &amp; Landing Pages</span>
          </h3>
          {renderProgressBreakdown(report?.devices?.by_browser, '#f59e0b')}
          <div style={{ borderTop: '1px solid #f1f5f9', margin: '14px 0' }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {(report?.top_pages || []).map((p, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', padding: '6px 8px', backgroundColor: '#f8fafc', borderRadius: '6px' }}>
                <strong style={{ color: '#334155', textTransform: 'uppercase' }}>{p.page_name}</strong>
                <span style={{ color: '#64748b' }}>
                  V: <strong>{p.visits}</strong> • D: <strong style={{ color: '#059669' }}>{p.downloads}</strong> • I: <strong style={{ color: '#7e22ce' }}>{p.installs}</strong>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 6. LIVE ACTIVITY EVENT LOG */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', color: '#1e293b' }}>
            Recent Live Activity Log
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            {['all', 'visit', 'click', 'download', 'install'].map((ev) => (
              <button
                key={ev}
                type="button"
                onClick={() => setEventFilter(ev)}
                style={{
                  padding: '5px 11px',
                  borderRadius: '14px',
                  fontSize: '0.76rem',
                  fontWeight: '700',
                  textTransform: 'capitalize',
                  cursor: 'pointer',
                  border: eventFilter === ev ? '1px solid #556ee6' : '1px solid #e2e8f0',
                  backgroundColor: eventFilter === ev ? '#eef2ff' : '#ffffff',
                  color: eventFilter === ev ? '#4338ca' : '#64748b'
                }}
              >
                {ev}
              </button>
            ))}
            <input
              type="text"
              placeholder="Filter city, URL, IP..."
              value={eventSearch}
              onChange={(e) => setEventSearch(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.8rem' }}
            />
          </div>
        </div>

        <div style={{ overflowX: 'auto', maxHeight: '380px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
            <thead>
              <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left' }}>
                <th style={{ padding: '10px 8px', color: '#475569' }}>Time (IST)</th>
                <th style={{ padding: '10px 8px', color: '#475569' }}>Event</th>
                <th style={{ padding: '10px 8px', color: '#475569' }}>City / Location</th>
                <th style={{ padding: '10px 8px', color: '#475569' }}>Referrer / Source URL</th>
                <th style={{ padding: '10px 8px', color: '#475569' }}>Page</th>
                <th style={{ padding: '10px 8px', color: '#475569' }}>Device / OS</th>
                <th style={{ padding: '10px 8px', color: '#475569' }}>IP</th>
              </tr>
            </thead>
            <tbody>
              {filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ padding: '24px', textAlign: 'center', color: '#94a3b8' }}>
                    No matching analytics events found.
                  </td>
                </tr>
              ) : (
                filteredEvents.map((ev) => {
                  const badge = EVENT_COLORS[ev.event_type] || EVENT_COLORS.visit;
                  return (
                    <tr key={ev.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '8px', whiteSpace: 'nowrap', color: '#64748b' }}>{ev.created_at_ist}</td>
                      <td style={{ padding: '8px' }}>
                        <span
                          style={{
                            padding: '2px 8px',
                            borderRadius: '10px',
                            fontSize: '0.72rem',
                            fontWeight: '700',
                            backgroundColor: badge.bg,
                            color: badge.text,
                            border: `1px solid ${badge.border}`
                          }}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td style={{ padding: '8px' }}>
                        <strong style={{ color: '#1e293b' }}>{ev.city || 'Unknown'}</strong>
                        {ev.region && ev.region !== 'Unknown' && (
                          <span style={{ color: '#64748b', marginLeft: '4px', fontSize: '0.74rem' }}>
                            ({ev.region})
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '8px', maxWidth: '220px' }}>
                        <div style={{ fontWeight: '600', color: '#334155' }}>{ev.source_domain || 'Direct'}</div>
                        {ev.source_url && (
                          <div title={ev.source_url} style={{ fontSize: '0.7rem', color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {ev.source_url}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '8px', textTransform: 'uppercase', fontWeight: '600', color: '#475569' }}>
                        {ev.page_name || 'playstore'}
                      </td>
                      <td style={{ padding: '8px', color: '#475569' }}>
                        {ev.device_type} / {ev.os} ({ev.browser})
                      </td>
                      <td style={{ padding: '8px', fontFamily: 'monospace', color: '#64748b' }}>{ev.ip_address}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default AnalyticsDashboard;
