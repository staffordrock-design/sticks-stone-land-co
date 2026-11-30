import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

// Pulls unimproved rural parcels straight from the Tennessee Comptroller's
// public IMPACT parcel and assessment GIS (no key, no MLS) and files them as
// LandProperty inventory marked "Public Record". These are research records,
// never listings: the public roll has no for-sale status.
const ASSESS_URL = 'https://maps.cot.tn.gov/server3/rest/services/IMPACT/Parcel_Layer_Labels/FeatureServer/1/query';
const PARCEL_URL = 'https://maps.cot.tn.gov/server3/rest/services/IMPACT/Parcels/FeatureServer/0/query';
const SOURCE_NAME = 'Tennessee Comptroller of the Treasury, IMPACT parcel and assessment GIS';
const SOURCE_URL = 'https://maps.cot.tn.gov/server3/rest/services/IMPACT/Parcel_Layer_Labels/FeatureServer/1';

const DEFAULT_COUNTIES = [
  'POLK', 'BRADLEY', 'MCMINN', 'MONROE', 'MEIGS', 'RHEA', 'BLEDSOE', 'CUMBERLAND',
  'FENTRESS', 'SCOTT', 'MORGAN', 'FRANKLIN', 'LINCOLN', 'GILES', 'LAWRENCE', 'WAYNE',
  'PERRY', 'HICKMAN',
];

async function arcgis(url, params) {
  const response = await fetch(`${url}?${new URLSearchParams(params)}`, {
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error(`Public parcel service returned ${response.status}`);
  const data = await response.json();
  if (data?.error) throw new Error(data.error.message || 'Public parcel service error');
  return data;
}

function countyLabel(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.startsWith('mc') && raw.length > 2) return 'Mc' + raw.charAt(2).toUpperCase() + raw.slice(3);
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function centroid(geometry) {
  const ring = geometry?.rings?.[0];
  if (!Array.isArray(ring) || !ring.length) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const point of ring) {
    const lng = Number(point?.[0]);
    const lat = Number(point?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
  }
  if (!Number.isFinite(minLat) || !Number.isFinite(minLng)) return null;
  return { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
}

// The public roll carries no land-use class, so type is screened from tract
// size and appraised land value per acre. Disclosed on every record.
function classify(acres, landValue) {
  const perAcre = acres > 0 && landValue > 0 ? landValue / acres : null;
  if (acres >= 100 && (perAcre === null || perAcre < 2500)) return 'Timber & Hunting';
  return 'Farm & Ranch';
}

// State forests, parks, and state or federal holdings never come up for sale,
// so they are kept off the land map instead of padding the inventory.
function isGovernmentOwner(name) {
  const owner = String(name || '').trim().toUpperCase();
  if (!owner) return false;
  return /^(STATE OF|TENN(ESSEE)? STATE OF|UNITED STATES|USA\b)/.test(owner)
    || /\bSTATE (FOREST|PARK)\b/.test(owner)
    || /\bSTATE$/.test(owner);
}

function buildRecord(row, point, link) {
  const acres = Math.round(Number(row.CALC_ACRE) || 0);
  const landValue = Number(row.LANDVAL) || 0;
  const taxYear = Number(row.TAXYR) || null;
  const propertyType = classify(acres, landValue);
  const county = countyLabel(row.COUNTY);
  const location = String(row.ADDRESS || '').trim();
  const owner = String(row.OWNER || '').trim();

  const description = [
    `Public parcel record from the ${SOURCE_NAME}.`,
    `${acres.toLocaleString()} unimproved acres in ${county} County, Tennessee.`,
    location ? `Location on record: ${location}.` : '',
    landValue > 0
      ? `Appraised land value $${landValue.toLocaleString()}${taxYear ? ` for tax year ${taxYear}` : ''}.`
      : '',
    'Land use is not stated in the public record, so the property type shown is screened from tract size and appraised land value.',
    'This tract is not listed for sale.',
  ].filter(Boolean).join(' ');

  return {
    title: `${acres.toLocaleString()}-Acre Unimproved Tract, ${county} County`,
    property_type: propertyType,
    status: 'Public Record',
    state: 'TN',
    county,
    acreage: acres,
    latitude: point.lat,
    longitude: point.lng,
    parcel_id: link,
    ...(owner ? { owner_name: owner } : {}),
    description,
    features: ['Public record', 'Unimproved land', 'Not for sale'],
    use_types: propertyType === 'Timber & Hunting'
      ? ['Timber', 'Hunting', 'Recreational']
      : ['Pasture', 'Farm', 'Homestead'],
    mineral_rights: 'Unknown',
    listing_source: SOURCE_NAME,
    source_url: SOURCE_URL,
    is_example: false,
  };
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const counties = Array.isArray(body?.counties) && body.counties.length
      ? body.counties.map((county) => String(county).toUpperCase().trim()).filter(Boolean).slice(0, 30)
      : DEFAULT_COUNTIES;
    const minAcres = Number(body?.min_acres) > 0 ? Number(body.min_acres) : 40;
    // Farm and hunting tracts live in a workable band. Without a ceiling the
    // roll's largest holdings (tens of thousands of acres) dominate the map.
    const maxAcres = Number(body?.max_acres) > 0 ? Number(body.max_acres) : 2000;
    const perCounty = Math.min(Math.max(Number(body?.per_county) || 10, 1), 25);

    const candidates = new Map();
    const errors = [];

    for (const county of counties) {
      try {
        const data = await arcgis(ASSESS_URL, {
          f: 'json',
          where: `CALC_ACRE >= ${minAcres} AND CALC_ACRE <= ${maxAcres} AND IMPVAL = 0 AND COUNTY = '${county.replace(/'/g, "''")}'`,
          outFields: 'GISLINK,PARCELID,OWNER,ADDRESS,COUNTY,CALC_ACRE,LANDVAL,IMPVAL,APPRAISAL,TAXYR',
          returnGeometry: 'false',
          orderByFields: 'CALC_ACRE DESC',
          resultRecordCount: String(perCounty),
        });
        for (const feature of data?.features || []) {
          const row = feature?.attributes || {};
          if (isGovernmentOwner(row.OWNER)) continue;
          const link = String(row.GISLINK || '').trim();
          if (link && !candidates.has(link)) candidates.set(link, row);
        }
      } catch (error) {
        errors.push({ county, error: error.message });
      }
    }

    if (!candidates.size) {
      return Response.json({ created: 0, counties_checked: counties.length, errors });
    }

    const links = Array.from(candidates.keys());
    const existing = await base44.asServiceRole.entities.LandProperty.filter(
      { parcel_id: { $in: links.slice(0, 500) } },
      { limit: 500 }
    );
    const existingLinks = new Set(
      (existing?.items || []).map((record) => String(record.parcel_id || '')).filter(Boolean)
    );
    const pending = links.filter((link) => !existingLinks.has(link));

    const geometryByLink = new Map();
    for (let index = 0; index < pending.length; index += 40) {
      const chunk = pending.slice(index, index + 40);
      const where = chunk.map((link) => `'${link.replace(/'/g, "''")}'`).join(',');
      try {
        const data = await arcgis(PARCEL_URL, {
          f: 'json',
          where: `GISLINK IN (${where})`,
          outFields: 'GISLINK',
          returnGeometry: 'true',
          outSR: '4326',
          resultRecordCount: '100',
        });
        for (const feature of data?.features || []) {
          const link = String(feature?.attributes?.GISLINK || '').trim();
          const point = centroid(feature?.geometry);
          if (link && point) geometryByLink.set(link, point);
        }
      } catch (error) {
        errors.push({ county: 'geometry', error: error.message });
      }
    }

    const records = [];
    let skippedNoGeometry = 0;
    for (const [link, row] of candidates) {
      if (existingLinks.has(link)) continue;
      const point = geometryByLink.get(link);
      if (!point) {
        skippedNoGeometry += 1;
        continue;
      }
      records.push(buildRecord(row, point, link));
    }

    let created = 0;
    for (let index = 0; index < records.length; index += 50) {
      const batch = records.slice(index, index + 50);
      await base44.asServiceRole.entities.LandProperty.bulkCreate(batch);
      created += batch.length;
    }

    return Response.json({
      created,
      skipped_existing: existingLinks.size,
      skipped_no_geometry: skippedNoGeometry,
      counties_checked: counties.length,
      errors,
    });
  } catch (error) {
    console.error('sync-public-land-parcels failed', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}