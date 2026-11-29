#!/usr/bin/env bash
# Download regional OSM snapshots (no Overpass requests), retain exact nodes
# and directed highway geometry for the western motorway ring.
set -euo pipefail
OUT="${1:-/tmp/west-ring-osm.json}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
BASE=https://download.geofabrik.de/europe/germany
for region in nordrhein-westfalen/koeln-regbez rheinland-pfalz; do
  name="${region##*/}"
  curl --fail --location --retry 4 --retry-all-errors --connect-timeout 20 --max-time 600 \
    "$BASE/$region-latest.osm.pbf" -o "$WORK/$name.osm.pbf"
  osmium extract --strategy complete_ways --bbox 6.69,50.57,7.09,50.96 \
    "$WORK/$name.osm.pbf" -o "$WORK/$name-box.osm.pbf"
  osmium tags-filter "$WORK/$name-box.osm.pbf" \
    'w/highway=motorway,motorway_link,trunk,trunk_link,primary,primary_link,secondary,secondary_link,tertiary,tertiary_link,unclassified,residential,living_street' \
    -o "$WORK/$name-roads.osm.pbf"
done
osmium merge "$WORK/koeln-regbez-roads.osm.pbf" "$WORK/rheinland-pfalz-roads.osm.pbf" -o "$WORK/roads.osm.pbf"
osmium cat "$WORK/roads.osm.pbf" -f osm -o - | python3 scripts/osm-xml-to-json.py - "$WORK/nodes.json"
python3 - "$WORK/nodes.json" "$OUT" <<'PY'
import json,sys
from pathlib import Path
raw=json.loads(Path(sys.argv[1]).read_text())
nodes={e["id"]:e for e in raw["elements"] if e["type"]=="node"}
ways={e["id"]:e for e in raw["elements"] if e["type"]=="way"}
for w in ways.values():
    if all(n in nodes for n in w.get("nodes",[])):
        w["geometry"]=[{"lat":nodes[n]["lat"],"lon":nodes[n]["lon"]} for n in w["nodes"]]
roads=[w for w in ways.values() if w.get("geometry")]
assert any(w.get("tags",{}).get("highway")=="motorway" and "A 1" in w.get("tags",{}).get("ref","") for w in roads)
assert any(w.get("tags",{}).get("highway")=="motorway" and "A 61" in w.get("tags",{}).get("ref","") for w in roads)
# Retain all roadway vertices, signposts and public street node IDs.
Path(sys.argv[2]).write_text(json.dumps({"source":"Geofabrik / OpenStreetMap contributors (ODbL)","elements":[*nodes.values(),*roads]},separators=(",",":")))
print("Geofabrik snapshot:",len(nodes),"nodes",len(roads),"complete ways",flush=True)
PY
