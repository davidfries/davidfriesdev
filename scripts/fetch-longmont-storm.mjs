import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = process.cwd();
const OUT_FILE = path.join(ROOT, "public", "data", "longmont-2023-05-09.json");

const BBOX = {
  minLon: -105.5,
  maxLon: -104.66,
  minLat: 39.88,
  maxLat: 40.42,
};

const COLS = 86;
const ROWS = 54;

// May 9, 2023 evening MDT (10:07 PM – 11:55 PM MDT) corresponds to 2023-05-10 04:07Z – 05:55Z UTC
const TARGET_N0B_HHMM = [
  "0407",
  "0412",
  "0417",
  "0420",
  "0422",
  "0425",
  "0430",
  "0435",
  "0440",
  "0445",
  "0450",
  "0455",
  "0501",
  "0506",
  "0511",
  "0516",
  "0521",
  "0526",
  "0531",
  "0536",
  "0541",
  "0549",
  "0555",
];

const TARGET_N0S_HHMM = [
  "0404",
  "0409",
  "0414",
  "0420",
  "0425",
  "0430",
  "0435",
  "0440",
  "0445",
  "0450",
  "0455",
  "0501",
  "0506",
  "0511",
  "0516",
  "0521",
  "0526",
  "0531",
  "0536",
  "0541",
  "0546",
  "0553",
  "0558",
];

function hhmmToUtcIso(hhmm) {
  return `2023-05-10T${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}:00Z`;
}

function roundCoord(val) {
  return Math.round(val * 10000) / 10000;
}

function estimateHailInchesFromDbz(maxDbz) {
  if (maxDbz < 60) return 0;
  // Smooth mapping: 60 dBZ -> 1.00", 64 dBZ -> 1.25", 68 dBZ -> 1.75", 70 dBZ -> 2.00", 73 dBZ -> 2.25"
  let inches = 1.0;
  if (maxDbz <= 64) {
    inches = 1.0 + ((maxDbz - 60) / 4) * 0.25;
  } else if (maxDbz <= 68) {
    inches = 1.25 + ((maxDbz - 64) / 4) * 0.5;
  } else if (maxDbz <= 70) {
    inches = 1.75 + ((maxDbz - 68) / 2) * 0.25;
  } else {
    inches = 2.0 + ((maxDbz - 70) / 3) * 0.25;
  }
  return Math.round(inches * 20) / 20;
}

function parseWorldFile(text) {
  const nums = text
    .trim()
    .split(/\s+/)
    .map((s) => Number.parseFloat(s));
  if (nums.length < 6 || nums.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid worldfile content: ${text}`);
  }
  return {
    pxLon: nums[0],
    rotY: nums[1],
    rotX: nums[2],
    pxLat: nums[3],
    originLon: nums[4],
    originLat: nums[5],
  };
}

function decodeIndexedPng(buf) {
  const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error("Invalid PNG signature");
  }

  let off = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idats = [];

  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idats.push(data);
    } else if (type === "IEND") {
      break;
    }
    off += 12 + len;
  }

  if (bitDepth !== 8 || colorType !== 3) {
    throw new Error(
      `Expected 8-bit indexed PNG (colorType=3), got bitDepth=${bitDepth} colorType=${colorType}`
    );
  }

  const raw = zlib.inflateSync(Buffer.concat(idats));
  const stride = 1 + width;
  const pixels = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * stride];
    const rowOff = y * width;
    const prevOff = (y - 1) * width;
    for (let x = 0; x < width; x++) {
      let val = raw[y * stride + 1 + x];
      const a = x > 0 ? pixels[rowOff + x - 1] : 0;
      const b = y > 0 ? pixels[prevOff + x] : 0;
      const c = x > 0 && y > 0 ? pixels[prevOff + x - 1] : 0;

      if (filter === 1) {
        val = (val + a) & 255;
      } else if (filter === 2) {
        val = (val + b) & 255;
      } else if (filter === 3) {
        val = (val + ((a + b) >> 1)) & 255;
      } else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        val = (val + pr) & 255;
      }
      pixels[rowOff + x] = val;
    }
  }

  return { width, height, pixels };
}

function sampleGrid(png, wld, mapValue) {
  const out = new Uint8Array(COLS * ROWS);
  const lonSpan = BBOX.maxLon - BBOX.minLon;
  const latSpan = BBOX.maxLat - BBOX.minLat;

  for (let r = 0; r < ROWS; r++) {
    const lat = BBOX.maxLat - ((r + 0.5) / ROWS) * latSpan;
    const py = Math.round((lat - wld.originLat) / wld.pxLat);
    if (py < 0 || py >= png.height) continue;

    for (let c = 0; c < COLS; c++) {
      const lon = BBOX.minLon + ((c + 0.5) / COLS) * lonSpan;
      const px = Math.round((lon - wld.originLon) / wld.pxLon);
      if (px < 0 || px >= png.width) continue;

      const idx = png.pixels[py * png.width + px];
      out[r * COLS + c] = mapValue(idx);
    }
  }
  return out;
}

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

function polygonOverlapsBbox(ring) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < minX) minX = lon;
    if (lon > maxX) maxX = lon;
    if (lat < minY) minY = lat;
    if (lat > maxY) maxY = lat;
  }
  return (
    maxX >= BBOX.minLon &&
    minX <= BBOX.maxLon &&
    maxY >= BBOX.minLat &&
    minY <= BBOX.maxLat
  );
}

function pointInBbox(lon, lat) {
  return (
    lon >= BBOX.minLon &&
    lon <= BBOX.maxLon &&
    lat >= BBOX.minLat &&
    lat <= BBOX.maxLat
  );
}

function parseNullableFloat(val) {
  if (!val || val === "M" || val === "T") return null;
  const n = Number.parseFloat(val);
  return Number.isFinite(n) ? n : null;
}

async function fetchN0bFrames() {
  const baseUrl =
    "https://mesonet.agron.iastate.edu/archive/data/2023/05/10/GIS/ridge/FTG/N0B";
  const dirHtml = await fetchText(`${baseUrl}/`);
  const available = new Set(
    [...dirHtml.matchAll(/FTG_N0B_20230510(\d{4})\.png/g)].map((m) => m[1])
  );

  const selectedHhmm = TARGET_N0B_HHMM.filter((hhmm) => available.has(hhmm));
  if (selectedHhmm.length < 18) {
    throw new Error(`Expected >= 18 N0B scans, only matched ${selectedHhmm.length}`);
  }

  let sharedWld = null;
  const frames = [];
  const grids = [];
  const lonSpan = BBOX.maxLon - BBOX.minLon;
  const latSpan = BBOX.maxLat - BBOX.minLat;

  for (const hhmm of selectedHhmm) {
    if (!sharedWld) {
      sharedWld = parseWorldFile(
        await fetchText(`${baseUrl}/FTG_N0B_20230510${hhmm}.wld`)
      );
    }
    const pngBuf = await fetchBuffer(`${baseUrl}/FTG_N0B_20230510${hhmm}.png`);
    const png = decodeIndexedPng(pngBuf);
    const grid = sampleGrid(png, sharedWld, (idx) => {
      if (idx < 2) return 0;
      const dbz = Math.round(-32.0 + (idx - 2) * 0.5);
      return dbz < 15 ? 0 : Math.min(80, dbz);
    });

    let maxDbz = 0;
    let severeCells = 0;
    let hailCoreCells = 0;
    let giantHailCells = 0;
    let activeCells = 0;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const v = grid[r * COLS + c];
        if (v > 0) activeCells++;
        if (v > maxDbz) maxDbz = v;
        if (v >= 50) severeCells++;
        if (v >= 60) hailCoreCells++;
        if (v >= 65) giantHailCells++;
      }
    }

    grids.push(grid);
    frames.push({
      validUtc: hhmmToUtcIso(hhmm),
      maxDbz,
      severeCells,
      hailCoreCells,
      giantHailCells,
      activeCells,
      hailCore: null,
      dbzB64: Buffer.from(grid).toString("base64"),
      srmIndex: 0,
    });
  }

  // Track only the continuous connected-component primary Longmont–Erie–Frederick core
  // so distant secondary cells near Berthoud/Johnstown do not yank the centroid back and forth.
  const trackedEntries = [];
  let prevCore = null;

  for (let fi = 0; fi < frames.length; fi++) {
    const grid = grids[fi];
    const vis = new Uint8Array(COLS * ROWS);
    const clusters = [];

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const idx = r * COLS + c;
        if (vis[idx] || grid[idx] < 58) continue;

        const queue = [[r, c]];
        vis[idx] = 1;
        let c60 = 0;
        let c65 = 0;
        let maxV = 0;
        let wSum = 0;
        let latSum = 0;
        let lonSum = 0;
        let peakLat = 40.1672;
        let peakLon = -105.1019;

        while (queue.length) {
          const [cr, cc] = queue.pop();
          const v = grid[cr * COLS + cc];
          const lat = BBOX.maxLat - ((cr + 0.5) / ROWS) * latSpan;
          const lon = BBOX.minLon + ((cc + 0.5) / COLS) * lonSpan;

          if (v >= 60) c60++;
          if (v >= 65) c65++;
          if (v > maxV) {
            maxV = v;
            peakLat = lat;
            peakLon = lon;
          }
          const w = Math.pow(v - 54, 2);
          wSum += w;
          latSum += lat * w;
          lonSum += lon * w;

          for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              const nr = cr + dr;
              const nc = cc + dc;
              if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
                const nIdx = nr * COLS + nc;
                if (!vis[nIdx] && grid[nIdx] >= 58) {
                  vis[nIdx] = 1;
                  queue.push([nr, nc]);
                }
              }
            }
          }
        }

        if (c60 >= 1 && wSum > 0) {
          clusters.push({
            c60,
            c65,
            maxV,
            lat: latSum / wSum,
            lon: lonSum / wSum,
            peakLat,
            peakLon,
          });
        }
      }
    }

    if (!clusters.length) continue;

    let chosen;
    if (!prevCore) {
      // Seed at Boulder/Niwot ignition (40.06, -105.24)
      chosen = clusters.sort((a, b) => {
        const da = Math.hypot(a.lat - 40.06, a.lon + 105.24);
        const db = Math.hypot(b.lat - 40.06, b.lon + 105.24);
        return b.maxV - db * 120 - (a.maxV - da * 120);
      })[0];
    } else {
      const nearby = clusters.filter(
        (cl) => Math.hypot(cl.lat - prevCore.lat, cl.lon - prevCore.lon) <= 0.16
      );
      const pool = nearby.length ? nearby : clusters;
      chosen = pool.sort((a, b) => {
        const da = Math.hypot(a.lat - prevCore.lat, a.lon - prevCore.lon);
        const db = Math.hypot(b.lat - prevCore.lat, b.lon - prevCore.lon);
        const sa = a.maxV * 2 + Math.sqrt(a.c60) * 3 - da * 110;
        const sb = b.maxV * 2 + Math.sqrt(b.c60) * 3 - db * 110;
        return sb - sa;
      })[0];
    }

    prevCore = chosen;
    trackedEntries.push({ frameIndex: fi, cluster: chosen });
  }

  // Apply gentle 3-point weighted smoothing (0.2*prev + 0.6*curr + 0.2*next) keeping endpoints exact
  for (let i = 0; i < trackedEntries.length; i++) {
    const prev = trackedEntries[Math.max(0, i - 1)].cluster;
    const curr = trackedEntries[i].cluster;
    const next = trackedEntries[Math.min(trackedEntries.length - 1, i + 1)].cluster;
    const smoothLat =
      i === 0 || i === trackedEntries.length - 1
        ? curr.lat
        : 0.2 * prev.lat + 0.6 * curr.lat + 0.2 * next.lat;
    const smoothLon =
      i === 0 || i === trackedEntries.length - 1
        ? curr.lon
        : 0.2 * prev.lon + 0.6 * curr.lon + 0.2 * next.lon;

    const frame = frames[trackedEntries[i].frameIndex];
    frame.hailCore = {
      lon: roundCoord(smoothLon),
      lat: roundCoord(smoothLat),
      peakLon: roundCoord(curr.peakLon),
      peakLat: roundCoord(curr.peakLat),
      maxDbz: curr.maxV,
      hailCoreCells: curr.c60,
      giantHailCells: curr.c65,
      estHailInches: estimateHailInchesFromDbz(curr.maxV),
    };
  }

  return { frames, worldfile: sharedWld };
}

async function fetchN0sFrames() {
  const baseUrl =
    "https://mesonet.agron.iastate.edu/archive/data/2023/05/10/GIS/ridge/FTG/N0S";
  const dirHtml = await fetchText(`${baseUrl}/`);
  const available = new Set(
    [...dirHtml.matchAll(/FTG_N0S_20230510(\d{4})\.png/g)].map((m) => m[1])
  );

  const selectedHhmm = TARGET_N0S_HHMM.filter((hhmm) => available.has(hhmm));
  if (selectedHhmm.length < 18) {
    throw new Error(`Expected >= 18 N0S scans, only matched ${selectedHhmm.length}`);
  }

  let sharedWld = null;
  const srmFrames = [];

  for (const hhmm of selectedHhmm) {
    if (!sharedWld) {
      sharedWld = parseWorldFile(
        await fetchText(`${baseUrl}/FTG_N0S_20230510${hhmm}.wld`)
      );
    }
    const pngBuf = await fetchBuffer(`${baseUrl}/FTG_N0S_20230510${hhmm}.png`);
    const png = decodeIndexedPng(pngBuf);
    const grid = sampleGrid(png, sharedWld, (idx) => (idx <= 15 ? idx : 0));

    srmFrames.push({
      validUtc: hhmmToUtcIso(hhmm),
      dataB64: Buffer.from(grid).toString("base64"),
    });
  }

  return { srmFrames, worldfile: sharedWld };
}

async function fetchWarnings() {
  const url =
    "https://mesonet.agron.iastate.edu/geojson/sbw.geojson?wfo=BOU&sts=2023-05-10T03:30Z&ets=2023-05-10T06:45Z";
  const fc = await fetchJson(url);
  const warnings = [];

  for (const feat of fc.features || []) {
    const p = feat.properties || {};
    if (p.wfo && p.wfo !== "BOU") continue;
    if (!["SV", "TO", "FA"].includes(p.phenomena)) continue;
    if (p.expire < "2023-05-10T04:05:00Z" || p.issue > "2023-05-10T06:15:00Z") continue;

    const geom = feat.geometry;
    let ring = [];
    if (geom?.type === "Polygon") {
      ring = geom.coordinates?.[0] || [];
    } else if (geom?.type === "MultiPolygon") {
      ring = geom.coordinates?.[0]?.[0] || [];
    }
    if (!ring.length || !polygonOverlapsBbox(ring)) continue;

    const phenomenaLabel =
      p.phenomena === "TO"
        ? "Tornado Warning"
        : p.phenomena === "SV"
        ? "Severe Thunderstorm Warning"
        : "Flood Advisory";

    warnings.push({
      id: `${p.wfo || "BOU"}.${p.phenomena}.${p.significance || "W"}.${p.eventid}`,
      phenomena: p.phenomena,
      phenomenaLabel,
      eventId: Number(p.eventid),
      issueUtc: p.issue,
      expireUtc: p.expire,
      initExpireUtc: p.init_expire,
      polygonTag: p.polygon_begin || null,
      windTag: p.windtag || null,
      hailTag: p.hailtag || null,
      polygon: ring.map(([lon, lat]) => [roundCoord(lon), roundCoord(lat)]),
    });
  }

  warnings.sort((a, b) => Date.parse(a.issueUtc) - Date.parse(b.issueUtc));
  return warnings;
}

async function fetchLsrReports() {
  // Note: IEM lsr.geojson uses plural `wfos=BOU` and still needs explicit wfo filter
  const url =
    "https://mesonet.agron.iastate.edu/geojson/lsr.geojson?wfos=BOU&sts=2023-05-10T04:00Z&ets=2023-05-10T06:30Z";
  const fc = await fetchJson(url);

  const raw = [];
  for (const feat of fc.features || []) {
    const p = feat.properties || {};
    if (p.wfo !== "BOU") continue;
    const coords = feat.geometry?.coordinates || [];
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !pointInBbox(lon, lat)) continue;
    if (!["H", "R", "G", "D", "T"].includes(p.type)) continue;

    raw.push({
      validUtc: p.valid,
      lat: roundCoord(lat),
      lon: roundCoord(lon),
      typeCode: p.type,
      typeText: p.typetext,
      magnitude:
        p.magnitude !== null && p.magnitude !== undefined && p.magnitude !== ""
          ? Number(p.magnitude)
          : null,
      unit: p.unit || null,
      city: p.city || "",
      state: p.state || "CO",
      remark: String(p.remark || "").trim(),
    });
  }

  raw.sort((a, b) => Date.parse(a.validUtc) - Date.parse(b.validUtc));

  const seen = new Set();
  const filtered = [];
  for (const item of raw) {
    const key = `${item.typeCode}|${item.city}|${item.validUtc.slice(0, 16)}|${item.magnitude}`;
    if (seen.has(key)) continue;
    seen.add(key);
    filtered.push(item);
  }

  return filtered;
}

async function fetchKlmoMetars() {
  const url =
    "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=LMO&data=tmpf&data=dwpf&data=drct&data=sknt&data=gust&data=alti&data=mslp&data=vsby&data=wxcodes&data=metar&year1=2023&month1=5&day1=10&year2=2023&month2=5&day2=10&tz=Etc%2FUTC&format=onlycomma&latlon=no&elev=no&missing=M&trace=T&direct=no&report_type=3&report_type=4";
  const csv = await fetchText(url);
  const lines = csv.trim().split(/\r?\n/);
  const metars = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    if (cols.length < 12) continue;
    const validStr = cols[1]; // YYYY-MM-DD HH:MM
    if (!validStr.startsWith("2023-05-10 ")) continue;
    const hhmm = validStr.slice(11, 16);
    if (hhmm < "03:30" || hhmm > "06:30") continue;

    metars.push({
      validUtc: `${validStr.slice(0, 10)}T${hhmm}:00Z`,
      tempF: parseNullableFloat(cols[2]),
      dewpointF: parseNullableFloat(cols[3]),
      windDirDeg: parseNullableFloat(cols[4]),
      windKt: parseNullableFloat(cols[5]),
      gustKt: parseNullableFloat(cols[6]),
      altimeterInHg: parseNullableFloat(cols[7]),
      mslpHpa: parseNullableFloat(cols[8]),
      visibilityMi: parseNullableFloat(cols[9]),
      wxCodes: cols[10] && cols[10] !== "M" ? cols[10] : null,
      rawMetar: cols.slice(11).join(",").trim(),
    });
  }

  return metars;
}

async function fetchEra5Hourly() {
  const url =
    "https://archive-api.open-meteo.com/v1/archive?latitude=40.1672&longitude=-105.1019&start_date=2023-05-10&end_date=2023-05-10&hourly=temperature_2m,dew_point_2m,pressure_msl,wind_speed_10m,wind_direction_10m,wind_speed_100m,wind_direction_100m,wind_gusts_10m,precipitation&timezone=UTC";
  const data = await fetchJson(url);
  const h = data.hourly;
  const rows = [];

  for (let i = 0; i < (h.time || []).length; i++) {
    const t = h.time[i];
    if (t < "2023-05-10T03:00" || t > "2023-05-10T07:00") continue;
    rows.push({
      validUtc: `${t}:00Z`,
      tempC: h.temperature_2m[i],
      dewpointC: h.dew_point_2m[i],
      mslpHpa: h.pressure_msl[i],
      wind10mKmh: h.wind_speed_10m[i],
      windDir10mDeg: h.wind_direction_10m[i],
      wind100mKmh: h.wind_speed_100m[i],
      windDir100mDeg: h.wind_direction_100m[i],
      gust10mKmh: h.wind_gusts_10m[i],
      precipMm: h.precipitation[i],
    });
  }

  return rows;
}

async function main() {
  console.log(
    "Fetching real historical May 9, 2023 (2023-05-10 04:07Z–05:55Z UTC) Longmont 2\"+ hail storm data..."
  );

  const [{ frames }, { srmFrames }, warnings, lsrReports, metars, era5Hourly] =
    await Promise.all([
      fetchN0bFrames(),
      fetchN0sFrames(),
      fetchWarnings(),
      fetchLsrReports(),
      fetchKlmoMetars(),
      fetchEra5Hourly(),
    ]);

  // Match each reflectivity frame to the temporally closest SRM velocity scan
  for (const frame of frames) {
    const t0 = Date.parse(frame.validUtc);
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < srmFrames.length; i++) {
      const diff = Math.abs(Date.parse(srmFrames[i].validUtc) - t0);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    frame.srmIndex = bestIdx;
  }

  // Build continuous hail core progression track from tracked primary Longmont–Erie–Frederick core
  const hailTrack = frames
    .filter((f) => f.hailCore !== null)
    .map((f) => ({
      validUtc: f.validUtc,
      lon: f.hailCore.lon,
      lat: f.hailCore.lat,
      maxDbz: f.hailCore.maxDbz,
      hailCoreCells: f.hailCore.hailCoreCells,
      giantHailCells: f.hailCore.giantHailCells,
      estHailInches: f.hailCore.estHailInches,
    }));

  const payload = {
    event: {
      id: "longmont-2023-05-09-hail",
      title: 'May 9, 2023 Longmont 2"+ Hail Storm',
      subtitle:
        'Historical KFTG WSR-88D Base Reflectivity (N0B), Storm-Relative Velocity (N0S), Hail Core Progression, NWS Boulder Warnings & 2.00" LSRs, KLMO METARs & ERA5 Shear',
      date: "2023-05-09",
      utcDate: "2023-05-10",
      wfo: "BOU",
      radarSite: "KFTG",
      radarLat: 39.7867,
      radarLon: -104.5458,
      timezoneLabel: "UTC / MDT (UTC-6)",
    },
    bounds: {
      ...BBOX,
      cols: COLS,
      rows: ROWS,
    },
    landmarks: [
      { id: "lyons", name: "Lyons", lat: 40.2247, lon: -105.2714, kind: "city" },
      { id: "boulder", name: "Boulder", lat: 40.015, lon: -105.2705, kind: "city" },
      { id: "niwot", name: "Niwot", lat: 40.1039, lon: -105.1708, kind: "city" },
      { id: "klmo", name: "KLMO Vance Brand", lat: 40.1642, lon: -105.1636, kind: "airport" },
      { id: "longmont", name: "Longmont", lat: 40.1672, lon: -105.1019, kind: "landmark" },
      { id: "berthoud", name: "Berthoud", lat: 40.3083, lon: -105.0811, kind: "city" },
      { id: "erie", name: "Erie", lat: 40.0503, lon: -105.05, kind: "landmark" },
      { id: "frederick", name: "Frederick", lat: 40.0992, lon: -104.9372, kind: "landmark" },
      { id: "fort-lupton", name: "Fort Lupton", lat: 40.0847, lon: -104.813, kind: "city" },
    ],
    waterways: [
      {
        id: "st-vrain",
        name: "St. Vrain Creek",
        kind: "creek",
        coords: [
          [-105.36, 40.24],
          [-105.27, 40.22],
          [-105.18, 40.19],
          [-105.11, 40.16],
          [-105.02, 40.16],
          [-104.94, 40.19],
          [-104.86, 40.23],
          [-104.76, 40.26],
        ],
      },
      {
        id: "boulder-creek",
        name: "Boulder Creek",
        kind: "creek",
        coords: [
          [-105.35, 40.01],
          [-105.27, 40.015],
          [-105.19, 40.03],
          [-105.12, 40.06],
          [-105.05, 40.09],
          [-104.98, 40.14],
          [-104.94, 40.19],
        ],
      },
      {
        id: "i25",
        name: "I-25 Corridor",
        kind: "highway",
        coords: [
          [-104.985, 39.88],
          [-104.985, 40.02],
          [-104.982, 40.14],
          [-104.98, 40.28],
          [-104.978, 40.42],
        ],
      },
    ],
    frames,
    srmFrames,
    hailTrack,
    warnings,
    lsrReports,
    metars,
    era5Hourly,
    sources: [
      "Iowa Environmental Mesonet (IEM) — KFTG WSR-88D RIDGE N0B/N0S, SBW & WFO BOU LSR Archives",
      "Iowa Environmental Mesonet / FAA — KLMO Longmont Vance Brand AWOS METARs",
      "Open-Meteo ERA5 Reanalysis — Hourly Surface & 100m Wind Shear Profile",
    ],
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const jsonText = JSON.stringify(payload);
  fs.writeFileSync(OUT_FILE, jsonText, "utf8");

  const sizeKb = (Buffer.byteLength(jsonText, "utf8") / 1024).toFixed(1);
  const peakMaxDbz = Math.max(...frames.map((f) => f.maxDbz));
  const twoInchLsrs = lsrReports.filter(
    (r) => r.typeCode === "H" && (r.magnitude || 0) >= 2.0
  ).length;
  console.log(
    `Cached ${path.relative(ROOT, OUT_FILE)} (${sizeKb} KB): ` +
      `${frames.length} N0B frames (peak ${peakMaxDbz} dBZ), ${srmFrames.length} N0S SRM frames, ` +
      `${hailTrack.length} hailTrack points, ${warnings.length} warnings, ` +
      `${lsrReports.length} LSRs (${twoInchLsrs} >= 2.00" hail), ` +
      `${metars.length} KLMO METARs, ${era5Hourly.length} ERA5 hours.`
  );
}

main().catch((err) => {
  console.error("Failed to fetch/cache Longmont storm dataset:", err);
  process.exit(1);
});
