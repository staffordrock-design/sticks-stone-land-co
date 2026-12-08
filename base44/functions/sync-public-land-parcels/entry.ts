import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

// Pulls unimproved rural parcels straight from public state parcel and
// assessment services (no key, no MLS) and files them as LandProperty
// inventory marked "Public Record". These are research records, never
// listings: the public rolls carry no for-sale status.
//
// Quarry and mineral focus: only mineral ground is created here. A tract is
// filed when a USGS mineral occurrence is mapped within roughly three miles of
// it; everything else is skipped, so no farm, timber or hunting acreage ever
// reaches the map.
const TN_ASSESS_URL = 'https://maps.cot.tn.gov/server3/rest/services/IMPACT/Parcel_Layer_Labels/FeatureServer/1/query';
const TN_PARCEL_URL = 'https://maps.cot.tn.gov/server3/rest/services/IMPACT/Parcels/FeatureServer/0/query';
const NC_PARCEL_URL = 'https://services.nconemap.gov/secure/rest/services/NC1Map_Parcels/MapServer/1/query';
const VA_PARCEL_URL = 'https://vginmaps.vdem.virginia.gov/arcgis/rest/services/VA_Base_Layers/VA_Parcels/FeatureServer/0/query';
const AL_PARCEL_URL = 'https://services6.arcgis.com/VUsVQlvugJlIRS3I/arcgis/rest/services/Alabama_Parcel_Data/FeatureServer';

// Alabama county parcel layers in the statewide compilation, keyed by county.
// Only counties present in that compilation can be pulled.
const AL_COUNTY_LAYERS = {
  Autauga: 1, Calhoun: 7, Chambers: 8, Chilton: 9, Clay: 12, Cleburne: 13,
  Coosa: 16, Elmore: 21, Lee: 28, Macon: 30, Montgomery: 33, Randolph: 37,
  Russell: 38, Shelby: 39, 'St. Clair': 40, Talladega: 42, Tallapoosa: 43,
};

const TN_COUNTIES = [
  'POLK', 'BRADLEY', 'MCMINN', 'MONROE', 'MEIGS', 'RHEA', 'BLEDSOE', 'CUMBERLAND',
  'FENTRESS', 'SCOTT', 'MORGAN', 'FRANKLIN', 'LINCOLN', 'GILES', 'LAWRENCE', 'WAYNE',
  'PERRY', 'HICKMAN',
];

const NC_COUNTIES = [
  'Polk', 'Rutherford', 'McDowell', 'Mitchell', 'Avery', 'Burke', 'Cleveland',
  'Lincoln', 'Gaston', 'Jackson', 'Haywood', 'Madison', 'Yancey', 'Transylvania',
  'Macon', 'Clay', 'Cherokee', 'Graham', 'Swain', 'Henderson',
];

// Rural Virginia counties with recorded mineral occurrences (Piedmont gold and
// slate belt, Blue Ridge, and the southwest Virginia coalfields).
const VA_COUNTIES = [
  'Buckingham County', 'Pittsylvania County', 'Halifax County', 'Louisa County',
  'Cumberland County', 'Amelia County', 'Appomattox County', 'Charlotte County',
  'Prince Edward County', 'Lunenburg County', 'Mecklenburg County', 'Brunswick County',
  'Dinwiddie County', 'Sussex County', 'Orange County', 'Culpeper County',
  'Fauquier County', 'Shenandoah County', 'Rockingham County', 'Augusta County',
  'Bath County', 'Highland County', 'Alleghany County', 'Botetourt County',
  'Rockbridge County', 'Franklin County', 'Patrick County', 'Wythe County',
  'Bland County', 'Tazewell County', 'Buchanan County', 'Dickenson County',
  'Wise County', 'Scott County', 'Lee County', 'Russell County', 'Smyth County',
];

// ~1.4 mile grid cell; checked with its neighbours for a ~3 mile screen.
const MINERAL_CELL_DEGREES = 0.02;

async function arcgis(url, params, timeoutMs = 30000) {
  const response = await fetch(`${url}?${new URLSearchParams(params)}`, {
    signal: AbortSignal.timeout(timeoutMs),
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

// Parcel acreage measured from the WGS84 ring, for rolls that publish geometry
// but no acreage field (Virginia).
function ringAcres(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  const R = 6378137;
  let total = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const [lng1, lat1] = ring[index];
    const [lng2, lat2] = ring[(index + 1) % ring.length];
    if (![lng1, lat1, lng2, lat2].every(Number.isFinite)) return 0;
    total += ((lng2 - lng1) * Math.PI / 180)
      * (2 + Math.sin(lat1 * Math.PI / 180) + Math.sin(lat2 * Math.PI / 180));
  }
  return Math.abs(total * R * R / 2) / 4046.8564224;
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

// Grid of recorded USGS mineral occurrences so each parcel can be screened for
// a nearby deposit without a spatial database.
async function loadMineralCells(base44, state) {
  const cells = new Set();
  let cursor = null;
  for (let page = 0; page < 12; page += 1) {
    const response = await base44.asServiceRole.entities.USGSMineralOccurrence.filter(
      { occurrence_state: state },
      { limit: 500, ...(cursor ? { cursor } : {}) }
    );
    for (const occurrence of response?.items || []) {
      const lat = Number(occurrence.latitude);
      const lng = Number(occurrence.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      cells.add(`${Math.round(lat / MINERAL_CELL_DEGREES)}:${Math.round(lng / MINERAL_CELL_DEGREES)}`);
    }
    if (!response?.has_more) break;
    cursor = response.next_cursor;
  }
  return cells;
}

function nearMineral(point, cells) {
  if (!cells.size) return false;
  const y = Math.round(point.lat / MINERAL_CELL_DEGREES);
  const x = Math.round(point.lng / MINERAL_CELL_DEGREES);
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (cells.has(`${y + dy}:${x + dx}`)) return true;
    }
  }
  return false;
}

// Alabama's county layers were built by different vendors, so acreage, owner
// and parcel fields are named differently in each one. Read the schema once per
// layer and use whatever that county actually publishes.
const AL_FIELD_CACHE = new Map();

async function alLayerSchema(layerId) {
  if (AL_FIELD_CACHE.has(layerId)) return AL_FIELD_CACHE.get(layerId);
  const data = await arcgis(`${AL_PARCEL_URL}/${layerId}`, { f: 'json' }, 30000);
  const names = new Set((data?.fields || []).map((field) => field.name));
  const schema = {
    acres: ['GISACRE', 'DEEDED_ACRE', 'DEEDED_ACR', 'ACRES', 'CALC_ACRE'].find((field) => names.has(field)) || null,
    owner: ['OWNER', 'OWNER_NAME', 'OWNERNME1', 'OWNER1'].find((field) => names.has(field)) || null,
    parcel: ['PARCELID', 'PARCELNUMB', 'TAX_ID', 'PARCEL_NUM'].find((field) => names.has(field)) || null,
    hasCoords: names.has('LAT') && names.has('LON'),
  };
  AL_FIELD_CACHE.set(layerId, schema);
  return schema;
}

const STATE_CONFIG = {
  TN: {
    name: 'Tennessee',
    counties: TN_COUNTIES,
    sourceName: 'Tennessee Comptroller of the Treasury, IMPACT parcel and assessment GIS',
    sourceUrl: 'https://maps.cot.tn.gov/server3/rest/services/IMPACT/Parcel_Layer_Labels/FeatureServer/1',
    geometryBatch: 40,
    async fetchCandidates({ county, minAcres, maxAcres, perCounty }) {
      const data = await arcgis(TN_ASSESS_URL, {
        f: 'json',
        where: `CALC_ACRE >= ${minAcres} AND CALC_ACRE <= ${maxAcres} AND IMPVAL = 0 AND COUNTY = '${county.replace(/'/g, "''")}'`,
        outFields: 'GISLINK,PARCELID,OWNER,ADDRESS,COUNTY,CALC_ACRE,LANDVAL,TAXYR',
        returnGeometry: 'false',
        orderByFields: 'CALC_ACRE DESC',
        resultRecordCount: String(perCounty),
      });
      return (data?.features || []).map((feature) => {
        const row = feature?.attributes || {};
        return {
          parcelId: String(row.GISLINK || '').trim(),
          county: countyLabel(row.COUNTY),
          acres: Math.round(Number(row.CALC_ACRE) || 0),
          landValue: Number(row.LANDVAL) || 0,
          taxYear: Number(row.TAXYR) || null,
          owner: String(row.OWNER || '').trim(),
          address: String(row.ADDRESS || '').trim(),
        };
      });
    },
    async fetchGeometry(rows) {
      const where = rows.map((row) => `'${row.parcelId.replace(/'/g, "''")}'`).join(',');
      const data = await arcgis(TN_PARCEL_URL, {
        f: 'json',
        where: `GISLINK IN (${where})`,
        outFields: 'GISLINK',
        returnGeometry: 'true',
        outSR: '4326',
        resultRecordCount: '100',
      });
      const points = new Map();
      for (const feature of data?.features || []) {
        const id = String(feature?.attributes?.GISLINK || '').trim();
        const point = centroid(feature?.geometry);
        if (id && point) points.set(id, point);
      }
      return points;
    },
  },
  NC: {
    name: 'North Carolina',
    counties: NC_COUNTIES,
    sourceName: 'NC OneMap statewide parcel dataset (county assessor records)',
    sourceUrl: 'https://services.nconemap.gov/secure/rest/services/NC1Map_Parcels/MapServer/1',
    // Small geometry batches: NC OneMap times out on larger polygon requests.
    geometryBatch: 8,
    async fetchCandidates({ county, minAcres, maxAcres, perCounty }) {
      const data = await arcgis(NC_PARCEL_URL, {
        f: 'json',
        where: `gisacres >= ${minAcres} AND gisacres <= ${maxAcres} AND cntyname = '${county.replace(/'/g, "''")}'`,
        outFields: 'objectid,parno,ownname,cntyname,gisacres,landval,siteadd,scity',
        returnGeometry: 'false',
        orderByFields: 'gisacres DESC',
        resultRecordCount: String(perCounty),
      }, 40000);
      return (data?.features || []).map((feature) => {
        const row = feature?.attributes || {};
        return {
          parcelId: String(row.parno || '').trim(),
          objectId: row.objectid,
          county: String(row.cntyname || county).trim(),
          acres: Math.round(Number(row.gisacres) || 0),
          landValue: Number(row.landval) || 0,
          taxYear: null,
          owner: String(row.ownname || '').trim(),
          address: [row.siteadd, row.scity].filter(Boolean).join(', '),
        };
      });
    },
    async fetchGeometry(rows) {
      const ids = rows.map((row) => Number(row.objectId)).filter((id) => Number.isFinite(id));
      if (!ids.length) return new Map();
      const data = await arcgis(NC_PARCEL_URL, {
        f: 'json',
        where: `objectid IN (${ids.join(',')})`,
        outFields: 'objectid,parno',
        returnGeometry: 'true',
        outSR: '4326',
        resultRecordCount: '60',
      }, 45000);
      const points = new Map();
      for (const feature of data?.features || []) {
        const id = String(feature?.attributes?.parno || '').trim();
        const point = centroid(feature?.geometry);
        if (id && point) points.set(id, point);
      }
      return points;
    },
  },
  AL: {
    name: 'Alabama',
    counties: Object.keys(AL_COUNTY_LAYERS),
    sourceName: 'Alabama county parcel compilation (county revenue and appraisal records)',
    sourceUrl: 'https://services6.arcgis.com/VUsVQlvugJlIRS3I/arcgis/rest/services/Alabama_Parcel_Data/FeatureServer',
    // Alabama publishes one layer per county, each carrying owner, acreage and
    // a stored coordinate pair, so no separate geometry call is needed.
    geometryBatch: 0,
    async fetchCandidates({ county, minAcres, maxAcres, perCounty }) {
      const layerId = AL_COUNTY_LAYERS[county];
      if (layerId === undefined) return [];
      const schema = await alLayerSchema(layerId);
      if (!schema.acres) throw new Error('County layer publishes no acreage field');
      const outFields = [schema.acres, schema.owner, schema.parcel, schema.hasCoords ? 'LAT' : null, schema.hasCoords ? 'LON' : null]
        .filter(Boolean)
        .join(',');
      const data = await arcgis(`${AL_PARCEL_URL}/${layerId}/query`, {
        f: 'json',
        where: `${schema.acres} >= ${minAcres} AND ${schema.acres} <= ${maxAcres}`,
        outFields,
        returnGeometry: schema.hasCoords ? 'false' : 'true',
        ...(schema.hasCoords ? {} : { outSR: '4326' }),
        orderByFields: `${schema.acres} DESC`,
        resultRecordCount: String(perCounty),
      }, 45000);
      return (data?.features || []).map((feature) => {
        const row = feature?.attributes || {};
        const point = schema.hasCoords
          ? { lat: Number(row.LAT), lng: Number(row.LON) }
          : centroid(feature?.geometry);
        if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
        const acres = Math.round(Number(row[schema.acres]) || 0);
        if (!acres || acres < minAcres || acres > maxAcres) return null;
        return {
          parcelId: String((schema.parcel ? row[schema.parcel] : '') || '').trim(),
          county,
          acres,
          landValue: 0,
          taxYear: null,
          owner: String((schema.owner ? row[schema.owner] : '') || '').trim(),
          address: '',
          point,
        };
      }).filter((candidate) => candidate && candidate.parcelId);
    },
    async fetchGeometry() {
      return new Map();
    },
  },
  VA: {
    name: 'Virginia',
    counties: VA_COUNTIES,
    sourceName: 'Virginia Geographic Information Network (VGIN) statewide parcel layer',
    sourceUrl: 'https://vginmaps.vdem.virginia.gov/arcgis/rest/services/VA_Base_Layers/VA_Parcels/FeatureServer/0',
    // The VGIN layer publishes geometry only: no owner, no acreage field. The
    // geometry comes back with the candidate query so acreage is measured from
    // the parcel ring and nothing extra has to be fetched.
    geometryBatch: 0,
    async fetchCandidates({ county, minAcres, maxAcres, perCounty }) {
      // Shape__Area is Web Mercator square metres, inflated by latitude, so the
      // band is widened and the true acreage is measured from the ring.
      const minArea = Math.round(minAcres * 4046.86 * 1.3);
      const maxArea = Math.round(maxAcres * 4046.86 * 1.9);
      const data = await arcgis(VA_PARCEL_URL, {
        f: 'json',
        where: `LOCALITY = '${county.replace(/'/g, "''")}' AND Shape__Area >= ${minArea} AND Shape__Area <= ${maxArea}`,
        outFields: 'OBJECTID,PARCELID,LOCALITY',
        returnGeometry: 'true',
        outSR: '4326',
        orderByFields: 'Shape__Area DESC',
        resultRecordCount: String(perCounty),
      }, 45000);
      return (data?.features || []).map((feature) => {
        const row = feature?.attributes || {};
        const point = centroid(feature?.geometry);
        const acres = Math.round(ringAcres(feature?.geometry?.rings?.[0]));
        if (!point || !acres || acres < minAcres || acres > maxAcres) return null;
        return {
          parcelId: String(row.PARCELID || `VA-${row.OBJECTID}`).trim(),
          objectId: row.OBJECTID,
          county: String(row.LOCALITY || county).replace(/ (County|City|Town)$/i, '').trim(),
          acres,
          landValue: 0,
          taxYear: null,
          owner: '',
          address: '',
          point,
        };
      }).filter(Boolean);
    },
    async fetchGeometry() {
      return new Map();
    },
  },
};

function buildRecord({ state, config, candidate, point, mineralNear }) {
  const acres = candidate.acres;
  const landValue = candidate.landValue;
  const county = candidate.county;
  const mineralNote = mineralNear
    ? 'A recorded USGS mineral occurrence is mapped within about three miles of the tract center. That is a screening signal only, not a reserve, a grade, or a mineral-rights claim.'
    : 'No USGS mineral occurrence is mapped within about three miles of the tract center.';

  const description = [
    `Public parcel record from the ${config.sourceName}.`,
    `${acres.toLocaleString()} unimproved acres in ${county} County, ${config.name}.`,
    candidate.address ? `Location on record: ${candidate.address}.` : '',
    landValue > 0
      ? `Appraised land value $${landValue.toLocaleString()}${candidate.taxYear ? ` for tax year ${candidate.taxYear}` : ''}.`
      : '',
    mineralNote,
    'Land use is not stated in the public record; the tract is filed as mineral ground because of the nearby mapped occurrence.',
    'This tract is not listed for sale.',
  ].filter(Boolean).join(' ');

  return {
    title: `${acres.toLocaleString()}-Acre Unimproved Tract, ${county} County, ${state}`,
    property_type: 'Mineral Potential',
    status: 'Public Record',
    state,
    county,
    acreage: acres,
    latitude: point.lat,
    longitude: point.lng,
    parcel_id: candidate.parcelId,
    ...(candidate.owner ? { owner_name: candidate.owner } : {}),
    description,
    features: [
      'Public record',
      'Unimproved land',
      'Not for sale',
      ...(mineralNear ? ['Near recorded mineral occurrence'] : []),
    ],
    use_types: ['Mineral', 'Quarry', 'Aggregate'],
    mineral_rights: 'Unknown',
    listing_source: config.sourceName,
    source_url: config.sourceUrl,
    is_example: false,
  };
}

async function syncState({ base44, state, minAcres, maxAcres, perCounty, countiesOverride, errors }) {
  const config = STATE_CONFIG[state];
  const counties = countiesOverride?.length ? countiesOverride : config.counties;

  const candidates = new Map();
  for (const county of counties) {
    try {
      const rows = await config.fetchCandidates({ county, minAcres, maxAcres, perCounty });
      for (const row of rows) {
        if (!row.parcelId || isGovernmentOwner(row.owner)) continue;
        if (!candidates.has(row.parcelId)) candidates.set(row.parcelId, row);
      }
    } catch (error) {
      errors.push({ state, county, error: error.message });
    }
  }

  if (!candidates.size) return { created: 0, counties_checked: counties.length };

  const ids = Array.from(candidates.keys());
  const existingLinks = new Set();
  for (let index = 0; index < ids.length; index += 200) {
    const chunk = ids.slice(index, index + 200);
    const page = await base44.asServiceRole.entities.LandProperty.filter(
      { state, parcel_id: { $in: chunk } },
      { limit: 200 }
    );
    for (const record of page?.items || []) {
      if (record.parcel_id) existingLinks.add(String(record.parcel_id));
    }
  }

  const pending = ids
    .filter((id) => !existingLinks.has(id))
    .map((id) => candidates.get(id));

  const points = new Map();
  const geometryBatch = Number(config.geometryBatch) || 0;
  for (let index = 0; index < pending.length && geometryBatch > 0; index += geometryBatch) {
    const chunk = pending.slice(index, index + geometryBatch);
    try {
      const found = await config.fetchGeometry(chunk);
      for (const [id, point] of found) points.set(id, point);
    } catch (error) {
      errors.push({ state, step: 'geometry', error: error.message });
    }
  }

  const cells = await loadMineralCells(base44, state).catch((error) => {
    errors.push({ state, step: 'minerals', error: error.message });
    return new Set();
  });

  // Only mineral ground belongs on this map. Without an index of recorded
  // occurrences nothing can be screened, so the run stops rather than filing
  // unscreened acreage.
  if (!cells.size) {
    errors.push({ state, step: 'minerals', error: 'No mineral occurrences indexed; run skipped so non-mineral acreage is not created' });
    return { created: 0, skipped_no_mineral: 0, counties_checked: counties.length };
  }

  const records = [];
  let skippedNoGeometry = 0;
  let skippedNoMineral = 0;
  for (const candidate of pending) {
    const point = candidate.point || points.get(candidate.parcelId);
    if (!point) {
      skippedNoGeometry += 1;
      continue;
    }
    if (!nearMineral(point, cells)) {
      skippedNoMineral += 1;
      continue;
    }
    records.push(buildRecord({
      state,
      config,
      candidate,
      point,
      mineralNear: true,
    }));
  }

  let created = 0;
  for (let index = 0; index < records.length; index += 50) {
    const batch = records.slice(index, index + 50);
    await base44.asServiceRole.entities.LandProperty.bulkCreate(batch);
    created += batch.length;
  }

  // Existing public-record tracts are re-screened so the map stays mineral-led
  // as new occurrences are added.
  let reclassified = 0;
  if (cells.size) {
    const page = await base44.asServiceRole.entities.LandProperty.filter(
      { state, status: 'Public Record' },
      { limit: 500 }
    );
    const updates = [];
    for (const record of page?.items || []) {
      if (record.is_example) continue;
      const lat = Number(record.latitude);
      const lng = Number(record.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      if (!nearMineral({ lat, lng }, cells)) continue;
      if (record.property_type !== 'Mineral Potential') {
        updates.push({ id: record.id, property_type: 'Mineral Potential' });
      }
    }
    for (let index = 0; index < updates.length; index += 200) {
      await base44.asServiceRole.entities.LandProperty.bulkUpdate(updates.slice(index, index + 200));
    }
    reclassified = updates.length;
  }

  return {
    created,
    skipped_existing: existingLinks.size,
    skipped_no_geometry: skippedNoGeometry,
    skipped_no_mineral: skippedNoMineral,
    reclassified,
    counties_checked: counties.length,
    mineral_points_indexed: cells.size,
  };
}

// Runs one state at a time so a slow state service cannot block the others.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const requestedStates = Array.isArray(body?.states) && body.states.length
      ? body.states.map((state) => String(state).toUpperCase().trim())
      : Object.keys(STATE_CONFIG);
    const states = requestedStates.filter((state) => STATE_CONFIG[state]);
    if (!states.length) return Response.json({ error: 'No supported state requested' }, { status: 400 });

    const minAcres = Number(body?.min_acres) > 0 ? Number(body.min_acres) : 40;
    // Without a ceiling the rolls' largest holdings (tens of thousands of acres)
    // dominate the map.
    const maxAcres = Number(body?.max_acres) > 0 ? Number(body.max_acres) : 2000;
    const perCounty = Math.min(Math.max(Number(body?.per_county) || 8, 1), 25);
    const countiesOverride = Array.isArray(body?.counties) && body.counties.length
      ? body.counties.map((county) => String(county).trim()).filter(Boolean).slice(0, 30)
      : null;

    const errors = [];
    const results = {};
    for (const state of states) {
      results[state] = await syncState({
        base44,
        state,
        minAcres,
        maxAcres,
        perCounty,
        countiesOverride,
        errors,
      });
    }

    return Response.json({ ...results, errors });
  } catch (error) {
    console.error('sync-public-land-parcels failed', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}