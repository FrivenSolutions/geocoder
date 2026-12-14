# Geocoder

Offline city/state/country → latitude/longitude. A single HTML file opened straight from
disk, with a per-country gazetteer beside it. No server, no API, no network at run time.

`src/locate.js` is the whole resolver and the file to read first. `scripts/build-gazetteer.mjs`
turns the GeoNames dumps into the shards it reads.

## Commands

```bash
node scripts/build-app.mjs                                   # inline src/ into dist/geocoder.html, instant
node scripts/build-gazetteer.mjs <dir with GeoNames dumps>   # ~10 min, only when refreshing data
node scripts/build-zips.mjs <dir with GeoNames postal US.txt> # seconds; writes dist/data/zip-US.js
node test/table-tests.mjs                                    # the file reader; needs nothing, runs in ms
node test/run-tests.mjs                                      # the resolver; needs dist/data/
node scripts/geocode.mjs in.csv out.csv [flags]              # streaming CLI, no row ceiling
```

The data is **not** in the repository. Get it from the latest release and unzip into `dist/`
so `dist/data/` sits beside `dist/geocoder.html`.

## Standing decisions — do not relitigate these

- **No outside API.** Ever. The point of the project is that it runs with no network.
- **Never guess.** A row that cannot be resolved comes back blank with a reason in `Status`,
  not with a plausible coordinate. Every rule that picks among candidates is **off by default**
  and says so in the output when it fires.
- **Wrong source data is not this app's problem.** Rows labelled JAPAN holding Dutch towns
  are the user's data to fix, not ours to detect. Same for GeoNames' own alternate names:
  `South Santee` answering to `Santee` is upstream, and we leave it.
- **`Springfield, USA` must stay ambiguous** at every combination of settings. Missouri,
  Massachusetts and Illinois are 167,882 / 153,606 / 116,565, and there is no honest pick.
  It is the canary for every ambiguity rule — if a change resolves it, the change is wrong.

## Things the code will not tell you

- **`src/fold.js` has exactly one copy**, imported by both the importer and the app. The Flow
  Map project this mirrors keeps two hand-synced copies; that drift is the bug this avoids.
  The same applies to `describeStatus` in `locate.js` — there were two, they drifted, now one.
- **`file://` allows classic `<script src>` but blocks `fetch` and module imports.** That is
  why shards are `.js` files that call `GAZ(cc, payload)` / `GAZIDX(payload)` rather than JSON.
  It is load-bearing, not legacy.
- **Shards are per country, loaded on demand.** The run resolves every row's *country* in a
  first pass so a US-only file loads 27 MB instead of 305 MB. Territories redirect first —
  `PR` means Puerto Rico, which GeoNames files as its own country, not a US subdivision.
- **The importer is three passes** over the dumps: split by country, filter
  `alternateNamesV2` by language, then build shards. Names are chosen by **language**, never
  by position — the embedded `alternatenames` column is alphabetical, so Rome lists
  `An Roimh` first and `Roma` fifteenth.
- **The lookup output's key is the original cells, unnormalized.** A source holding both
  `Boston` and `BOSTON` yields two rows, because a join matches the bytes that are there.

## Ambiguity and fallback settings

All off by default. They compose, and they run in this order, because **an exact answer always
beats an approximate one**:

1. `ambiguity: dominant` — one candidate ≥50,000 **and** ≥20× the next.
2. `ambiguity: inhabited` — the same 20:1 ratio with the population floor removed.
3. `ambiguousFallback: area` — every surviving candidate shares one administrative area, so
   use that area's centre. County before state. Keyed on a *shared* area, never climbing to
   the country, which is what keeps Springfield ambiguous.
4. `fallback: state|country` — only for places that were not found at all.

A population of 0 in GeoNames means **not recorded**, not uninhabited. 84% of US places have
none. Any rule reading population is a real guess and must be labelled as one.

## ZIP codes

A mapped ZIP column changes the order for US rows: a ZIP whose point is precise and agrees
with the town (a same-name place within 20 km) **outranks** the town, because it is finer.
A ZIP that is estimated, or shares its point with other ZIPs (PO boxes), yields to the town
and only breaks ties. A ZIP that contradicts the row is still used, marked `Check:`. The
thresholds are measured — see the comments on `ZIP_AGREE_KM` in `locate.js`. Without a ZIP,
nothing changes, and the sample output is byte-identical to before ZIPs existed.

`zip-US.js` comes from GeoNames' **postal** export, not the place dump, and is built by its own
script. Data downloads made before it existed lack it; the ZIP tests fail until it is built.

## Landmines, each of which has already cost a day

- **Verify UI in a real browser, with real clicks.** A hidden element still responds to
  `element.click()` in JavaScript, so a scripted test passed while the Geocode button was
  invisible to the user. Use the browser pane, take a screenshot, click by coordinate or ref.
- **Seed tier comparisons from `Infinity`, not a literal.** `let best = 2` kept working until
  a tier was added below it, then filtered every match away and returned `NaN` coordinates
  with no error.
- **Feature codes must be matched class-qualified** (`"L.MILB"`, `"H.HBR"`). A bare code list
  silently dropped `HBR` (6,220 harbours), `AIRS` and `LTER` because the filter kept only
  classes P/S/L.
- **Never `git add -A`.** It swept the user's untracked container files into an unrelated
  commit. Stage files explicitly, by name.
- **`table.js` had no tests for months**, which is how both delimiter bugs shipped. Anything
  touching file reading gets a case in `test/table-tests.mjs`.
- **Delimiter sniffing is decided by the header.** One column of `ABANCAY||PER` and three
  pipe-delimited fields are identical by separator count; a delimiter absent from the first
  line is content.
- **Exact header names outrank loose substrings** in `detectColumns`. `LocationUID` contains
  "location" and comes first, so it stole the combined role and the tool geocoded `L-1`.
- **Prefer a ratio to a count.** "Exactly one candidate has a population" worked until more
  alternate names brought a third namesake in, then silently stopped firing.

## Releasing

```bash
node scripts/build-app.mjs && node test/table-tests.mjs && node test/run-tests.mjs
git tag -a vX.Y.Z -m "..." && git push origin vX.Y.Z
gh release create vX.Y.Z --title "..." --notes-file notes.md --latest dist/geocoder.html geocoder-data.zip
```

Both assets go on every release, because the README points at `/releases/latest` and each
release has to stand alone. When the data has not changed, say so in the notes — the zip is
90 MB and people should know they need only the new HTML.

## Conventions

- **Commit messages explain why, at length.** The symptom, the cause, what was rejected and
  what it cost. These are the project's design record; the code comments carry the rest.
- End commits with `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
- Comments explain reasoning, not mechanics, and name the concrete case that forced the code
  to be that way. Figures in comments are measured, not estimated.
- Never commit `dist/data/` or `*.zip`. `dist/geocoder.html` **is** committed, and the build
  is deterministic, so rebuilding never produces a spurious diff.
