#!/usr/bin/env node
/**
 * Reduces GeoNames' US postal-code file into dist/data/zip-US.js.
 *
 *   node scripts/build-zips.mjs <path to US.txt, or the folder holding it>
 *
 * The input is US.txt from https://download.geonames.org/export/zip/US.zip - a different file
 * from the place dump's US.txt, despite the name, so keep the two in separate folders. CC BY
 * 4.0, the same terms as the rest of the data. Seconds to run, and independent of
 * build-gazetteer.mjs, so the ZIP table can be refreshed without the ten-minute place import.
 *
 * Written as a GAZZIP() call rather than JSON for the same reason as the shards: file:// lets a
 * classic script tag load a sibling file and blocks fetch().
 *
 * Two flags are worked out here because they need the whole file at once:
 *
 *   ESTIMATED   GeoNames' own accuracy column says 1, "estimated". Measured against the
 *               gazetteer these are much rougher: 937 ZIPs, a 99th percentile of 127 km from
 *               the town they are named for, against 20 km for the rest.
 *   SHARED      the point is identical to another ZIP's. That is what a PO-box or
 *               single-building ZIP looks like - El Paso has 137 ZIPs at 27 points - and such a
 *               point is the post office or a city default, no finer than the town itself.
 *               4,326 ZIPs. A proxy, not something GeoNames records.
 *
 * Military mail (APO, FPO, DPO) is kept and flagged rather than dropped, so a row carrying one
 * can be told "that is a mail route, not a place" instead of "no such ZIP".
 */

import { readFileSync, writeFileSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let input = process.argv[2];
if (!input) {
    console.error("usage: node scripts/build-zips.mjs <GeoNames postal US.txt, or its folder>");
    process.exit(1);
}
if (existsSync(join(input, "US.txt"))) {
    input = join(input, "US.txt");
}

const SCALE = 10000;
const ESTIMATED = 1;
const SHARED = 2;
const MILITARY = 4;

/**
 * The fifty states and DC. The file also carries two Marshall Islands ZIPs; those, and Puerto
 * Rico and the other territories, are GeoNames countries of their own, outside the US shard
 * this table is matched against.
 */
const STATES = new Set(("AK AL AR AZ CA CO CT DC DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN "
    + "MO MS MT NC ND NE NH NJ NM NV NY OH OK OR PA RI SC SD TN TX UT VA VT WA WI WV WY").split(" "));

const rows = [];
let dropped = 0;
for (const line of readFileSync(input, "utf8").split("\n")) {
    const f = line.split("\t");
    if (f.length < 11 || f[0] !== "US" || !/^\d{5}$/.test(f[1])) {
        continue;
    }
    const military = /^(APO|FPO|DPO)\b/.test(f[2]);
    if (!military && !STATES.has(f[4])) {
        dropped++;
        continue;
    }
    rows.push({
        zip: Number(f[1]),
        name: f[2],
        state: military ? "" : f[4],
        county: military ? "" : f[5],
        lat: Math.round(Number(f[9]) * SCALE),
        lon: Math.round(Number(f[10]) * SCALE),
        flags: (military ? MILITARY : 0) | (f[11] === "1" ? ESTIMATED : 0),
    });
}
rows.sort((a, b) => a.zip - b.zip);

const atPoint = new Map();
for (const r of rows) {
    if (!(r.flags & MILITARY)) {
        const key = r.lat + "," + r.lon;
        atPoint.set(key, (atPoint.get(key) || 0) + 1);
    }
}
for (const r of rows) {
    if (!(r.flags & MILITARY) && atPoint.get(r.lat + "," + r.lon) > 1) {
        r.flags |= SHARED;
    }
}

const stateList = [...new Set(rows.map((r) => r.state))].sort();
const countyList = [...new Set(rows.map((r) => r.county))].sort();
const delta = (values) => values.map((v, i) => (i ? v - values[i - 1] : v));
const payload = {
    scale: SCALE,
    z: delta(rows.map((r) => r.zip)),
    lat: delta(rows.map((r) => r.lat)),
    lon: delta(rows.map((r) => r.lon)),
    n: rows.map((r) => r.name).join("\n"),
    s: rows.map((r) => stateList.indexOf(r.state)),
    st: stateList,
    c: rows.map((r) => countyList.indexOf(r.county)),
    cn: countyList,
    f: rows.map((r) => r.flags),
};
const target = join(root, "dist", "data", "zip-US.js");
writeFileSync(target, "GAZZIP(\"US\"," + JSON.stringify(payload) + ")\n");

const count = (bit) => rows.filter((r) => r.flags & bit).length;
console.log("  " + target);
console.log("  " + rows.length.toLocaleString() + " ZIPs, " + (statSync(target).size / 1024).toFixed(0) + " KB");
console.log("  " + count(ESTIMATED).toLocaleString() + " estimated, " + count(SHARED).toLocaleString()
    + " sharing a point, " + count(MILITARY).toLocaleString() + " military mail, "
    + dropped + " outside the 50 states and DC dropped");
