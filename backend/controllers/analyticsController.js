const http = require('http');
const db = require('../config/db');
const { getISTDateStr } = require('../utils/istDate');

let schemaInitialized = false;
const geoCache = new Map(); // ip -> { city, region, country, ts }
const GEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const recentDownloadDedupe = new Map(); // key -> timestamp

async function initAnalyticsSchema() {
  if (schemaInitialized) return;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS site_analytics (
        id INT AUTO_INCREMENT PRIMARY KEY,
        event_type VARCHAR(30) NOT NULL DEFAULT 'visit',
        session_id VARCHAR(100) DEFAULT '',
        source_url TEXT,
        source_domain VARCHAR(191) DEFAULT 'Direct',
        landing_url TEXT,
        page_name VARCHAR(60) DEFAULT 'playstore',
        utm_source VARCHAR(100) DEFAULT '',
        utm_medium VARCHAR(100) DEFAULT '',
        utm_campaign VARCHAR(100) DEFAULT '',
        ip_address VARCHAR(64) DEFAULT '',
        city VARCHAR(100) DEFAULT 'Unknown',
        region VARCHAR(100) DEFAULT 'Unknown',
        country VARCHAR(100) DEFAULT 'Unknown',
        device_type VARCHAR(30) DEFAULT 'Unknown',
        os VARCHAR(50) DEFAULT 'Unknown',
        browser VARCHAR(50) DEFAULT 'Unknown',
        user_agent TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_event_created (event_type, created_at),
        INDEX idx_city (city),
        INDEX idx_source_domain (source_domain),
        INDEX idx_session_event (session_id, event_type)
      )
    `);
    schemaInitialized = true;
  } catch (err) {
    console.error('[Analytics] Schema init error:', err.message);
  }
}

// Extract real client IP behind proxies (Render, Cloudflare, Nginx)
function getClientIp(req) {
  const cfIp = req.headers['cf-connecting-ip'];
  if (cfIp) return String(cfIp).trim();

  const xff = req.headers['x-forwarded-for'];
  if (xff) {
    const first = String(xff).split(',')[0].trim();
    if (first) return first;
  }

  const realIp = req.headers['x-real-ip'];
  if (realIp) return String(realIp).trim();

  let ip = req.ip || req.socket?.remoteAddress || '';
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip === '::1') ip = '127.0.0.1';
  return ip;
}

function isPrivateIp(ip) {
  if (!ip) return true;
  return (
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip) ||
    ip.startsWith('fc') ||
    ip.startsWith('fd')
  );
}

// Parse User-Agent into device_type, os, browser
function parseUserAgent(uaRaw = '') {
  const ua = String(uaRaw || '');
  const lower = ua.toLowerCase();

  let device_type = 'Desktop';
  if (/wv|android.*version\/[\d.]+.*chrome|saraquiz|dalvik/i.test(ua)) {
    device_type = 'Mobile';
  } else if (/ipad|tablet|playbook|silk/i.test(lower) || (/android/i.test(lower) && !/mobile/i.test(lower))) {
    device_type = 'Tablet';
  } else if (/mobile|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(lower)) {
    device_type = 'Mobile';
  }

  let os = 'Unknown';
  if (/android/i.test(lower) || /dalvik/i.test(lower)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(lower)) os = 'iOS';
  else if (/windows/i.test(lower)) os = 'Windows';
  else if (/mac os|macintosh/i.test(lower)) os = 'macOS';
  else if (/linux/i.test(lower)) os = 'Linux';

  let browser = 'Unknown';
  if (/dalvik/i.test(lower)) browser = 'Android APK';
  else if (/\bwv\b/.test(lower)) browser = 'Android WebView';
  else if (/edg/i.test(lower)) browser = 'Edge';
  else if (/opr|opera/i.test(lower)) browser = 'Opera';
  else if (/samsungbrowser/i.test(lower)) browser = 'Samsung Internet';
  else if (/ucbrowser/i.test(lower)) browser = 'UC Browser';
  else if (/chrome|crios/i.test(lower)) browser = 'Chrome';
  else if (/firefox|fxios/i.test(lower)) browser = 'Firefox';
  else if (/safari/i.test(lower)) browser = 'Safari';

  return { device_type, os, browser };
}

// Extract clean source domain / platform name from referrer URL
function parseSourceDomain(sourceUrl, utmSource) {
  if (utmSource && String(utmSource).trim()) {
    return String(utmSource).trim().toLowerCase();
  }
  if (!sourceUrl || String(sourceUrl).trim() === '') {
    return 'Direct';
  }
  try {
    const urlStr = String(sourceUrl).trim();
    const u = new URL(urlStr.startsWith('http') ? urlStr : `https://${urlStr}`);
    let host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host.includes('google.')) return 'google.com';
    if (host === 'l.instagram.com' || host === 'instagram.com') return 'instagram.com';
    if (host === 'l.facebook.com' || host === 'lm.facebook.com' || host === 'm.facebook.com' || host === 'facebook.com') return 'facebook.com';
    if (host === 't.me' || host === 'telegram.org') return 'telegram';
    if (host === 'wa.me' || host === 'api.whatsapp.com') return 'whatsapp';
    if (host === 'youtu.be' || host === 'youtube.com' || host === 'm.youtube.com') return 'youtube.com';
    return host || 'Direct';
  } catch (e) {
    return String(sourceUrl).slice(0, 100) || 'Direct';
  }
}

// Lookup City / Region / Country from proxy headers or ip-api.com (with cache)
function fetchGeoFromIpApi(ip) {
  return new Promise((resolve) => {
    if (!ip || isPrivateIp(ip)) {
      return resolve({ city: 'Localhost', region: 'Local', country: 'Local' });
    }

    const cached = geoCache.get(ip);
    if (cached && Date.now() - cached.ts < GEO_CACHE_TTL_MS) {
      return resolve({ city: cached.city, region: cached.region, country: cached.country });
    }

    const req = http.get(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,regionName,city`,
      { timeout: 1800 },
      (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            if (parsed && parsed.status === 'success') {
              const geo = {
                city: parsed.city || 'Unknown',
                region: parsed.regionName || 'Unknown',
                country: parsed.country || 'Unknown'
              };
              if (geoCache.size > 5000) {
                const firstKey = geoCache.keys().next().value;
                geoCache.delete(firstKey);
              }
              geoCache.set(ip, { ...geo, ts: Date.now() });
              return resolve(geo);
            }
          } catch (e) {}
          resolve({ city: 'Unknown', region: 'Unknown', country: 'Unknown' });
        });
      }
    );

    req.on('error', () => resolve({ city: 'Unknown', region: 'Unknown', country: 'Unknown' }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ city: 'Unknown', region: 'Unknown', country: 'Unknown' });
    });
  });
}

function getHeaderGeo(req) {
  const city = req.headers['cf-ipcity'] || req.headers['x-vercel-ip-city'] || req.headers['x-geo-city'] || '';
  const region = req.headers['cf-region'] || req.headers['x-vercel-ip-country-region'] || req.headers['x-geo-region'] || '';
  const country = req.headers['cf-ipcountry'] || req.headers['x-vercel-ip-country'] || req.headers['x-geo-country'] || '';
  if (city || region || country) {
    return {
      city: city ? decodeURIComponent(String(city)) : 'Unknown',
      region: region ? decodeURIComponent(String(region)) : 'Unknown',
      country: country ? decodeURIComponent(String(country)) : 'Unknown'
    };
  }
  return null;
}

// Internal helper to record an analytics event asynchronously
async function recordAnalyticsEvent({
  req,
  event_type = 'visit',
  session_id = '',
  source_url = '',
  landing_url = '',
  page_name = 'playstore',
  utm_source = '',
  utm_medium = '',
  utm_campaign = ''
}) {
  await initAnalyticsSchema();

  const allowedTypes = ['visit', 'click', 'download', 'install'];
  const safeType = allowedTypes.includes(event_type) ? event_type : 'visit';
  const ip = getClientIp(req);

  // Dedupe rapid duplicate downloads from same IP + page within 8 seconds
  if (safeType === 'download') {
    const dedupeKey = `${ip}|${session_id || ''}|download`;
    const lastTs = recentDownloadDedupe.get(dedupeKey) || 0;
    if (Date.now() - lastTs < 8000) {
      return { deduped: true };
    }
    recentDownloadDedupe.set(dedupeKey, Date.now());
    if (recentDownloadDedupe.size > 2000) {
      const oldest = recentDownloadDedupe.keys().next().value;
      recentDownloadDedupe.delete(oldest);
    }
  }

  const ua = req.headers['user-agent'] || '';
  const { device_type, os, browser } = parseUserAgent(ua);
  const cleanSourceUrl = String(source_url || req.headers['referer'] || req.headers['referrer'] || '').slice(0, 1000);
  const cleanLandingUrl = String(landing_url || '').slice(0, 1000);
  const source_domain = parseSourceDomain(cleanSourceUrl, utm_source);

  let geo = getHeaderGeo(req);
  if (!geo) {
    geo = await fetchGeoFromIpApi(ip);
  }

  const [result] = await db.query(
    `INSERT INTO site_analytics
     (event_type, session_id, source_url, source_domain, landing_url, page_name, utm_source, utm_medium, utm_campaign, ip_address, city, region, country, device_type, os, browser, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      safeType,
      String(session_id || '').slice(0, 100),
      cleanSourceUrl,
      source_domain.slice(0, 191),
      cleanLandingUrl,
      String(page_name || 'playstore').slice(0, 60),
      String(utm_source || '').slice(0, 100),
      String(utm_medium || '').slice(0, 100),
      String(utm_campaign || '').slice(0, 100),
      String(ip).slice(0, 64),
      String(geo.city || 'Unknown').slice(0, 100),
      String(geo.region || 'Unknown').slice(0, 100),
      String(geo.country || 'Unknown').slice(0, 100),
      device_type,
      os,
      browser,
      String(ua).slice(0, 1000)
    ]
  );

  return { id: result.insertId, event_type: safeType, city: geo.city };
}
exports.recordAnalyticsEvent = recordAnalyticsEvent;
exports.initAnalyticsSchema = initAnalyticsSchema;

// Public Endpoint: POST or GET /api/analytics/track
exports.trackEvent = async (req, res) => {
  try {
    let rawBody = req.body || {};
    if (typeof rawBody === 'string') {
      try { rawBody = JSON.parse(rawBody); } catch (e) { rawBody = {}; }
    }
    const body = { ...(req.query || {}), ...(typeof rawBody === 'object' ? rawBody : {}) };
    // Respond fast; don't block browser UX
    const data = await recordAnalyticsEvent({
      req,
      event_type: body.event_type || 'visit',
      session_id: body.session_id || '',
      source_url: body.source_url || '',
      landing_url: body.landing_url || '',
      page_name: body.page_name || 'playstore',
      utm_source: body.utm_source || '',
      utm_medium: body.utm_medium || '',
      utm_campaign: body.utm_campaign || ''
    });
    return res.json({ success: '1', data });
  } catch (err) {
    console.error('[Analytics] trackEvent error:', err.message);
    return res.json({ success: '0' });
  }
};

// Admin Endpoint: GET /api/admin/analytics/report
exports.getAnalyticsReport = async (req, res) => {
  try {
    await initAnalyticsSchema();

    const range = String(req.query.range || '7d').toLowerCase();
    const { startDate, endDate } = req.query;

    let whereSql = 'WHERE 1=1';
    const params = [];

    if (startDate && endDate) {
      whereSql += ' AND DATE(CONVERT_TZ(created_at, "+00:00", "+05:30")) BETWEEN ? AND ?';
      params.push(startDate, endDate);
    } else if (range === 'today') {
      const today = getISTDateStr();
      whereSql += ' AND DATE(CONVERT_TZ(created_at, "+00:00", "+05:30")) = ?';
      params.push(today);
    } else if (range === '7d') {
      whereSql += ' AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)';
    } else if (range === '30d') {
      whereSql += ' AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)';
    }

    // 1. Summary KPI counts
    const [summaryRows] = await db.query(
      `SELECT
        SUM(CASE WHEN event_type = 'visit' THEN 1 ELSE 0 END) AS total_visits,
        COUNT(DISTINCT CASE WHEN event_type = 'visit' AND session_id != '' THEN session_id END) AS unique_visitors,
        SUM(CASE WHEN event_type = 'click' THEN 1 ELSE 0 END) AS total_clicks,
        COUNT(DISTINCT CASE WHEN event_type = 'click' AND session_id != '' THEN session_id END) AS unique_clickers,
        SUM(CASE WHEN event_type = 'download' THEN 1 ELSE 0 END) AS total_downloads,
        COUNT(DISTINCT CASE WHEN event_type = 'download' AND session_id != '' THEN session_id END) AS unique_downloaders,
        SUM(CASE WHEN event_type = 'install' THEN 1 ELSE 0 END) AS total_installs,
        COUNT(DISTINCT CASE WHEN event_type = 'install' AND session_id != '' THEN session_id END) AS unique_installs
       FROM site_analytics ${whereSql}`,
      params
    );

    const s = summaryRows[0] || {};
    const total_visits = Number(s.total_visits || 0);
    const unique_visitors = Number(s.unique_visitors || 0);
    const total_clicks = Number(s.total_clicks || 0);
    const unique_clickers = Number(s.unique_clickers || 0);
    const total_downloads = Number(s.total_downloads || 0);
    const unique_downloaders = Number(s.unique_downloaders || 0);
    const total_installs = Number(s.total_installs || 0);
    const unique_installs = Number(s.unique_installs || 0);

    const ctr = total_visits > 0 ? Number(((total_clicks / total_visits) * 100).toFixed(1)) : 0;
    const download_rate = total_clicks > 0 ? Number(((total_downloads / total_clicks) * 100).toFixed(1)) : 0;
    const install_rate = total_downloads > 0 ? Number(((total_installs / total_downloads) * 100).toFixed(1)) : 0;
    const overall_conversion = total_visits > 0 ? Number(((total_installs / total_visits) * 100).toFixed(1)) : 0;

    // 2. Daily Trend
    const [dailyTrend] = await db.query(
      `SELECT
        DATE_FORMAT(CONVERT_TZ(created_at, "+00:00", "+05:30"), '%Y-%m-%d') AS date,
        SUM(CASE WHEN event_type = 'visit' THEN 1 ELSE 0 END) AS visits,
        SUM(CASE WHEN event_type = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event_type = 'download' THEN 1 ELSE 0 END) AS downloads,
        SUM(CASE WHEN event_type = 'install' THEN 1 ELSE 0 END) AS installs
       FROM site_analytics ${whereSql}
       GROUP BY date
       ORDER BY date ASC`,
      params
    );

    // 3. Top Source / Referrer URLs
    const [topSources] = await db.query(
      `SELECT
        COALESCE(NULLIF(source_domain, ''), 'Direct') AS source_domain,
        MAX(NULLIF(source_url, '')) AS sample_url,
        SUM(CASE WHEN event_type = 'visit' THEN 1 ELSE 0 END) AS visits,
        SUM(CASE WHEN event_type = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event_type = 'download' THEN 1 ELSE 0 END) AS downloads,
        SUM(CASE WHEN event_type = 'install' THEN 1 ELSE 0 END) AS installs
       FROM site_analytics ${whereSql}
       GROUP BY source_domain
       ORDER BY COUNT(*) DESC
       LIMIT 25`,
      params
    );

    // 4. Top Landing Pages
    const [topPages] = await db.query(
      `SELECT
        COALESCE(NULLIF(page_name, ''), 'playstore') AS page_name,
        MAX(NULLIF(landing_url, '')) AS sample_landing_url,
        SUM(CASE WHEN event_type = 'visit' THEN 1 ELSE 0 END) AS visits,
        SUM(CASE WHEN event_type = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event_type = 'download' THEN 1 ELSE 0 END) AS downloads,
        SUM(CASE WHEN event_type = 'install' THEN 1 ELSE 0 END) AS installs
       FROM site_analytics ${whereSql}
       GROUP BY page_name
       ORDER BY visits DESC`,
      params
    );

    // 5. Locations: City, Region, Country
    const [byCity] = await db.query(
      `SELECT
        COALESCE(NULLIF(city, ''), 'Unknown') AS city,
        MAX(NULLIF(region, '')) AS region,
        MAX(NULLIF(country, '')) AS country,
        SUM(CASE WHEN event_type = 'visit' THEN 1 ELSE 0 END) AS visits,
        SUM(CASE WHEN event_type = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event_type = 'download' THEN 1 ELSE 0 END) AS downloads,
        SUM(CASE WHEN event_type = 'install' THEN 1 ELSE 0 END) AS installs
       FROM site_analytics ${whereSql}
       GROUP BY city
       ORDER BY COUNT(*) DESC
       LIMIT 25`,
      params
    );

    const [byRegion] = await db.query(
      `SELECT
        COALESCE(NULLIF(region, ''), 'Unknown') AS region,
        MAX(NULLIF(country, '')) AS country,
        SUM(CASE WHEN event_type = 'visit' THEN 1 ELSE 0 END) AS visits,
        SUM(CASE WHEN event_type = 'download' THEN 1 ELSE 0 END) AS downloads,
        SUM(CASE WHEN event_type = 'install' THEN 1 ELSE 0 END) AS installs
       FROM site_analytics ${whereSql}
       GROUP BY region
       ORDER BY COUNT(*) DESC
       LIMIT 15`,
      params
    );

    const [byCountry] = await db.query(
      `SELECT
        COALESCE(NULLIF(country, ''), 'Unknown') AS country,
        SUM(CASE WHEN event_type = 'visit' THEN 1 ELSE 0 END) AS visits,
        SUM(CASE WHEN event_type = 'download' THEN 1 ELSE 0 END) AS downloads,
        SUM(CASE WHEN event_type = 'install' THEN 1 ELSE 0 END) AS installs
       FROM site_analytics ${whereSql}
       GROUP BY country
       ORDER BY COUNT(*) DESC
       LIMIT 10`,
      params
    );

    // 6. Device, OS, Browser breakdown
    const [byDevice] = await db.query(
      `SELECT COALESCE(NULLIF(device_type, ''), 'Unknown') AS name, COUNT(*) AS count
       FROM site_analytics ${whereSql}
       GROUP BY name ORDER BY count DESC`,
      params
    );

    const [byOs] = await db.query(
      `SELECT COALESCE(NULLIF(os, ''), 'Unknown') AS name, COUNT(*) AS count
       FROM site_analytics ${whereSql}
       GROUP BY name ORDER BY count DESC`,
      params
    );

    const [byBrowser] = await db.query(
      `SELECT COALESCE(NULLIF(browser, ''), 'Unknown') AS name, COUNT(*) AS count
       FROM site_analytics ${whereSql}
       GROUP BY name ORDER BY count DESC`,
      params
    );

    // 7. Hourly Peak Distribution (IST)
    const [hourlyRows] = await db.query(
      `SELECT
        HOUR(CONVERT_TZ(created_at, "+00:00", "+05:30")) AS hour,
        SUM(CASE WHEN event_type = 'visit' THEN 1 ELSE 0 END) AS visits,
        SUM(CASE WHEN event_type = 'download' THEN 1 ELSE 0 END) AS downloads
       FROM site_analytics ${whereSql}
       GROUP BY hour
       ORDER BY hour ASC`,
      params
    );

    // 8. Recent Live Activity Events
    const [recentEvents] = await db.query(
      `SELECT id, event_type, session_id, source_url, source_domain, landing_url, page_name, ip_address, city, region, country, device_type, os, browser,
       DATE_FORMAT(CONVERT_TZ(created_at, "+00:00", "+05:30"), '%Y-%m-%d %h:%i %p') AS created_at_ist
       FROM site_analytics ${whereSql}
       ORDER BY id DESC
       LIMIT 60`,
      params
    );

    return res.json({
      success: '1',
      data: {
        summary: {
          total_visits,
          unique_visitors,
          total_clicks,
          unique_clickers,
          total_downloads,
          unique_downloaders,
          total_installs,
          unique_installs,
          ctr,
          download_rate,
          install_rate,
          overall_conversion
        },
        daily_trend: dailyTrend.map((r) => ({
          date: r.date,
          visits: Number(r.visits || 0),
          clicks: Number(r.clicks || 0),
          downloads: Number(r.downloads || 0),
          installs: Number(r.installs || 0)
        })),
        top_sources: topSources.map((r) => {
          const v = Number(r.visits || 0);
          const c = Number(r.clicks || 0);
          const d = Number(r.downloads || 0);
          const i = Number(r.installs || 0);
          return {
            source_domain: r.source_domain,
            sample_url: r.sample_url || '',
            visits: v,
            clicks: c,
            downloads: d,
            installs: i,
            ctr: v > 0 ? Number(((c / v) * 100).toFixed(1)) : 0,
            conversion_rate: v > 0 ? Number(((d / v) * 100).toFixed(1)) : 0
          };
        }),
        top_pages: topPages.map((r) => ({
          page_name: r.page_name,
          sample_landing_url: r.sample_landing_url || '',
          visits: Number(r.visits || 0),
          clicks: Number(r.clicks || 0),
          downloads: Number(r.downloads || 0),
          installs: Number(r.installs || 0)
        })),
        locations: {
          by_city: byCity.map((r) => ({
            city: r.city,
            region: r.region || '',
            country: r.country || '',
            visits: Number(r.visits || 0),
            clicks: Number(r.clicks || 0),
            downloads: Number(r.downloads || 0),
            installs: Number(r.installs || 0)
          })),
          by_region: byRegion.map((r) => ({
            region: r.region,
            country: r.country || '',
            visits: Number(r.visits || 0),
            downloads: Number(r.downloads || 0),
            installs: Number(r.installs || 0)
          })),
          by_country: byCountry.map((r) => ({
            country: r.country,
            visits: Number(r.visits || 0),
            downloads: Number(r.downloads || 0),
            installs: Number(r.installs || 0)
          }))
        },
        devices: {
          by_device: byDevice.map((r) => ({ name: r.name, count: Number(r.count || 0) })),
          by_os: byOs.map((r) => ({ name: r.name, count: Number(r.count || 0) })),
          by_browser: byBrowser.map((r) => ({ name: r.name, count: Number(r.count || 0) }))
        },
        hourly_heatmap: hourlyRows.map((r) => ({
          hour: Number(r.hour || 0),
          visits: Number(r.visits || 0),
          downloads: Number(r.downloads || 0)
        })),
        recent_events: recentEvents
      }
    });
  } catch (err) {
    console.error('[Analytics] getAnalyticsReport error:', err);
    return res.status(500).json({ success: '0', error: err.message });
  }
};
