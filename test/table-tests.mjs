#!/usr/bin/env node
/**
 * Exercises the table reader: delimiter sniffing, column detection, header detection.
 *
 *   node test/table-tests.mjs
 *
 * Separate from run-tests.mjs because none of this needs the gazetteer, so it runs in
 * milliseconds without 305 MB of shards - and because the absence of any test here is what
 * let a one-column file of "ABANCAY||PER" be read as three pipe-delimited columns.
 */

import { sniffDelimiter, parseDelimited, detectColumns, looksLikeHeader } from "../src/table.js";

let pass = 0;
let fail = 0;

function check(label, got, want) {
    const a = JSON.stringify(got);
    const b = JSON.stringify(want);
    if (a === b) {
        pass++;
        console.log("  ok    " + label.padEnd(50) + a);
    } else {
        fail++;
        console.log("  FAIL  " + label.padEnd(50) + a + "   want " + b);
    }
}

const named = (d) => ({ "\t": "tab", ",": "comma", ";": "semicolon", "|": "pipe" }[d] || d);

console.log("\nDelimiter sniffing");
check("plain CSV", named(sniffDelimiter("City,State\nBoston,MA\n")), "comma");
check("TSV", named(sniffDelimiter("City\tState\nBoston\tMA\n")), "tab");
check("semicolon", named(sniffDelimiter("City;State\nBoston;MA\n")), "semicolon");
// The header carries the delimiter, so this really is three columns.
check("pipe-delimited, pipes in the header", named(sniffDelimiter("City|State|Country\nABANCAY||PER\n")), "pipe");
/**
 * The reported bug. One column of combined values is indistinguishable from three
 * pipe-delimited columns by counting alone - two pipes on every data line either way - and
 * the header is what settles it.
 */
check("one column of combined values", named(sniffDelimiter("Location\nABANCAY||PER\nBOSTON|MA|USA\n")), "comma");
check("combined values beside a UID", named(sniffDelimiter("LocationUID,Location\nL-1,ABANCAY||PER\n")), "comma");
check("commas inside a single column", named(sniffDelimiter("Location\nBoston, MA, USA\nParis, , FRA\n")), "comma");

console.log("\nThe one-column file survives a round trip");
// What the bug destroyed: the cell has to come back out byte for byte, or it no longer
// matches the source it is meant to join to.
const solo = "Location\nABANCAY||PER\nBOSTON|MA|USA\n";
check("parsed as one column", parseDelimited(solo, sniffDelimiter(solo)), [["Location"], ["ABANCAY||PER"], ["BOSTON|MA|USA"]]);
const real = "City|State|Country\nABANCAY||PER\n";
check("pipe-delimited still splits", parseDelimited(real, sniffDelimiter(real)), [["City", "State", "Country"], ["ABANCAY", "", "PER"]]);

console.log("\nColumn detection");
check("separate columns", detectColumns(["City", "State", "Country"]), { city: 0, state: 1, county: -1, country: 2, combined: -1, zip: -1 });
check("combined alone", detectColumns(["Location"]), { city: -1, state: -1, county: -1, country: -1, combined: 0, zip: -1 });
/**
 * "LocationUID" contains "location" and comes first, so a single loose pass handed it the
 * combined role and every row tried to geocode "L-1". An exact name outranks a substring.
 */
check("UID must not steal the combined role", detectColumns(["LocationUID", "Location"]), { city: -1, state: -1, county: -1, country: -1, combined: 1, zip: -1 });
check("UID before separate columns", detectColumns(["LocationUID", "City", "State", "Country"]), { city: 1, state: 2, county: -1, country: 3, combined: -1, zip: -1 });
check("loose names still match", detectColumns(["Shipment Location"]), { city: -1, state: -1, county: -1, country: -1, combined: 0, zip: -1 });
check("city and country beat combined", detectColumns(["Location", "City", "Country"]), { city: 1, state: -1, county: -1, country: 2, combined: -1, zip: -1 });
check("county does not become the state", detectColumns(["City", "County", "Country"]), { city: 0, state: -1, county: 1, country: 2, combined: -1, zip: -1 });
check("nothing recognized", detectColumns(["A", "B"]), { city: -1, state: -1, county: -1, country: -1, combined: -1, zip: -1 });
check("a ZIP column", detectColumns(["City", "State", "ZIP Code"]), { city: 0, state: 1, county: -1, country: -1, combined: -1, zip: 2 });
check("ZIP by its other names", ["Zip", "zip_code", "ZIP+4", "Postal Code", "Postcode"].map((h) => detectColumns(["City", h]).zip), [1, 1, 1, 1, 1]);
check("ZIP kept beside a combined column", detectColumns(["Location", "Zip"]), { city: -1, state: -1, county: -1, country: -1, combined: 0, zip: 1 });
// "Postal Address" holds the whole address, and the combined role claims it first.
check("a postal address is not a ZIP", detectColumns(["Postal Address"]), { city: -1, state: -1, county: -1, country: -1, combined: 0, zip: -1 });

console.log("\nHeader detection");
check("titles", looksLikeHeader(["City", "State", "Country"]), true);
check("a UID title", looksLikeHeader(["LocationUID", "Location"]), true);
check("data, not titles", looksLikeHeader(["ABANCAY||PER"]), false);

console.log("\n  " + pass + " passed, " + fail + " failed\n");
process.exit(fail ? 1 : 0);
