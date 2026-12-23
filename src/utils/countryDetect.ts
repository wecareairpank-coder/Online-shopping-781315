import { COUNTRIES } from '../catalog/pricing';

const TIMEZONE_COUNTRY_MAP: Record<string, string> = {
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Dhaka': 'BD',
  'Asia/Karachi': 'PK',
  'Asia/Kathmandu': 'NP',
  'Asia/Katmandu': 'NP',
  'Asia/Colombo': 'LK',
  'Asia/Thimphu': 'BT',
  'Asia/Dubai': 'AE',
  'Asia/Muscat': 'OM',
  'Asia/Riyadh': 'SA',
  'Asia/Qatar': 'QA',
  'Asia/Kuwait': 'KW',
  'Asia/Bahrain': 'BH',
  'Asia/Amman': 'JO',
  'Asia/Baghdad': 'IQ',
  'Asia/Jerusalem': 'IL',
  'Asia/Kabul': 'AF',
  'Asia/Singapore': 'SG',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Kuching': 'MY',
  'Asia/Jakarta': 'ID',
  'Asia/Makassar': 'ID',
  'Asia/Manila': 'PH',
  'Asia/Bangkok': 'TH',
  'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Saigon': 'VN',
  'Asia/Tokyo': 'JP',
  'Asia/Seoul': 'KR',
  'Asia/Shanghai': 'CN',
  'Asia/Hong_Kong': 'HK',
  'Asia/Taipei': 'TW',
  'Indian/Maldives': 'MV',
  'Europe/London': 'GB',
  'Europe/Dublin': 'IE',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'FR',
  'Europe/Rome': 'IT',
  'Europe/Madrid': 'ES',
  'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE',
  'Europe/Vienna': 'AT',
  'Europe/Lisbon': 'PT',
  'Europe/Athens': 'GR',
  'Europe/Helsinki': 'FI',
  'Europe/Zurich': 'CH',
  'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO',
  'Europe/Copenhagen': 'DK',
  'Europe/Warsaw': 'PL',
  'Europe/Istanbul': 'TR',
  'Europe/Kiev': 'UA',
  'Europe/Kyiv': 'UA',
  'Europe/Moscow': 'RU',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Anchorage': 'US',
  'Pacific/Honolulu': 'US',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Edmonton': 'CA',
  'America/Mexico_City': 'MX',
  'America/Sao_Paulo': 'BR',
  'America/Argentina/Buenos_Aires': 'AR',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Australia/Brisbane': 'AU',
  'Australia/Perth': 'AU',
  'Pacific/Auckland': 'NZ',
  'Africa/Johannesburg': 'ZA',
  'Africa/Lagos': 'NG',
  'Africa/Nairobi': 'KE',
  'Africa/Cairo': 'EG',
  'Africa/Accra': 'GH',
  'Africa/Algiers': 'DZ',
  'Africa/Casablanca': 'MA',
};

const VALID_COUNTRY_CODES = new Set(COUNTRIES.map((c) => c.code));

export function guessInitialCountryCode(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const byTz = TIMEZONE_COUNTRY_MAP[tz];
    if (byTz && VALID_COUNTRY_CODES.has(byTz)) {
      return byTz;
    }
  } catch {
    // ignore Intl errors
  }
  try {
    const langs = navigator.languages || [navigator.language];
    for (const lang of langs) {
      const region = lang.split('-')[1]?.toUpperCase();
      if (region && VALID_COUNTRY_CODES.has(region)) {
        return region;
      }
    }
  } catch {
    // ignore navigator errors
  }
  return 'IN';
}

async function fetchGeoJsonWithTimeout(
  url: string,
  timeoutMs = 4000
): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Automatically detects the visitor's country via multiple free no-key HTTPS geo APIs.
 * Returns null safely if all providers are blocked/offline so timezone fallback remains active.
 */
export async function detectVisitorCountryCode(): Promise<string | null> {
  const providers: Array<{ url: string; extract: (d: Record<string, unknown>) => string | null }> = [
    {
      url: 'https://api.country.is/',
      extract: (d) => (typeof d.country === 'string' ? d.country : null),
    },
    {
      url: 'https://ipwho.is/',
      extract: (d) =>
        d.success !== false && typeof d.country_code === 'string' ? d.country_code : null,
    },
    {
      url: 'https://get.geojs.io/v1/ip/country.json',
      extract: (d) => (typeof d.country === 'string' ? d.country : null),
    },
  ];

  for (const provider of providers) {
    const data = await fetchGeoJsonWithTimeout(provider.url);
    if (!data) continue;
    const raw = provider.extract(data);
    const code = raw?.trim().toUpperCase();
    if (code && VALID_COUNTRY_CODES.has(code)) {
      return code;
    }
  }
  return null;
}
