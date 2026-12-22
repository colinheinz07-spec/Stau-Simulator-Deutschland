"""BASt JaweYYYY.csv and optional YYYY_A_S.zip -> offline motorway profile data.

Data © Bundesanstalt für Straßen- und Verkehrswesen, CC BY 4.0.
No network dependencies. Only aggregate traffic counts leave the importer.
"""
import argparse
import csv
import datetime as dt
import io
import json
import re
import zipfile
from pathlib import Path


def value(cell):
    try:
        return float(cell.strip().replace(".", "").replace(",", "."))
    except (ValueError, AttributeError):
        return 0


def annual(path):
    year = int(re.search(r'20\d\d', path.name)[0])
    raw = path.read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", errors="replace")
    rows = csv.DictReader(io.StringIO(text), delimiter=";")
    if not {"DZ_Nr","Str_Kl","DTV_Kfz_MobisSo_Q","Koor_WGS84_N","Koor_WGS84_E"}.issubset(rows.fieldnames or []):
        raise ValueError(f"{path}: unbekanntes BASt-Schema {rows.fieldnames[:10]}")
    stations = {}
    for row in rows:
        if (row.get("Str_Kl") or "").strip() != "A" or not row.get("DZ_Nr"):
            continue
        def num(key):
            return round(value(row.get(key)))
        lat, lon = (round(value(row["Koor_WGS84_"+axis]), 5) for axis in "NE")
        kfz, heavy = num("DTV_Kfz_MobisSo_Q"), num("DTV_SV_MobisSo_Q")
        road, sid, lanes = num("Str_Nr"), num("DZ_Nr"), num("Anz_Fs_Q")
        # Exclude isolated interchange turns, incomplete counts and misplaced points.
        if not (47 < lat < 56 and 5 < lon < 16 and 0 < road < 1000 and sid and
                1000 <= kfz <= 300000 and 0 <= heavy <= kfz and lanes >= 2):
            continue
        if re.search(r"Fbez|Fahrbez|[<>]|\bRampe\b", row["DZ_Name"], re.I):
            continue
        a, b = [num("DTV_Kfz_MobisSo_Ri"+str(i)) for i in [1,2]]
        hi = row.get("Hi_Ri1","").strip()
        if not (a and b and abs(a+b-kfz)<=3 and hi in ("N","O","S","W") and
                row.get("Hi_Ri2","").strip() == dict(N="S", S="N", O="W", W="O")[hi]):
            hi, a = "", round(kfz/2)
        night = num("Mn")
        stations[sid] = dict(id=sid, road=road, name=row["DZ_Name"].strip(), state=row["Land_Code"].strip(),
            lat=lat, lon=lon, year=year, lanes=lanes, dtv=kfz, sv=heavy or None,
            first=hi, dtv1=a, night=night if 0 < night < kfz/16 else None)
    if not stations:
        raise ValueError(f"{path}: keine brauchbaren Autobahnzählstellen")
    print(year, "stations", len(stations), "motorways", len(set(x["road"] for x in stations.values())), flush=True)
    return stations


def hourly(path, stations):
    # Mean Kfz/h for each direction, Sunday 00 to Saturday 23, German civil time.
    samples, dates = {}, {}
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            if not name.lower().endswith((".txt",".csv")):
                continue
            with archive.open(name) as stream:
                header = [s.strip().lower() for s in stream.readline().decode("latin1").split(";")]
                print(name, header[:16], flush=True)
                def column(label):
                    return header.index(label)
                iz, idate, ih, ir = map(column, ("zst", "datum", "stunde", "strnum"))
                fields = [(column("kfz_r"+i), column("k_kfz_r"+i)) for i in "12"]
                for line in stream:
                    row = line.split(b";")
                    if len(row) <= max(iz, idate, ih, ir, fields[-1][1]):
                        continue
                    sid = int(row[iz])
                    station = stations.get(sid)
                    if not station or not station["first"] or int(row[ir]) != station["road"]:
                        continue
                    date = row[idate]
                    if date not in dates:
                        day = dt.datetime.strptime(date.strip().decode("ascii"), "%y%m%d")
                        if day.year != station["year"]:
                            raise ValueError("Jahr der Stundenwerte prüfen")
                        dates[date] = ((day.isoweekday()%7)*24, day.month-1)
                    hour = int(row[ih])-1
                    if not 0 <= hour < 24:
                        continue
                    start, month = dates[date]
                    index = start+hour
                    if sid not in samples:
                        samples[sid] = ([0]*336, [0]*336, [0]*12, [0]*12)
                    sums, n, monthly, observed = samples[sid]
                    for col, flag in fields:
                        if row[flag].strip() in (b"-", b"u") and row[col].strip().isdigit() and 0 <= (k:=int(row[col])) <= 20000:
                            sums[index] += k
                            n[index] += 1
                            monthly[month] += k
                            observed[month] += 1
                        index += 168
    for sid, (sums, n, monthly, observed) in samples.items():
        if min(n) < 12:
            continue
        profile = [round(total/count) for total,count in zip(sums,n)]
        station = stations[sid]
        if all(.80 < sum(profile[i:i+168])/7/dtv < 1.20 for i, dtv in
               [(0, station["dtv1"]), (168, station["dtv"]-station["dtv1"])]):
            station["hours"] = profile
            # Retain monthly effects only for near-complete months. Annual mean = 1.
            if min(observed) >= 1220:
                daily = [total/count for total, count in zip(monthly, observed)]
                station["month"] = [round(x*12000/sum(daily)) for x in daily]
    print("Complete directional weeks:",sum("hours" in x for x in stations.values()))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("annual", type=Path, nargs="+")
    p.add_argument("--hours", type=Path)
    p.add_argument("--output", type=Path, required=True)
    args = p.parse_args()
    tables = [annual(path) for path in sorted(args.annual)]
    stations = tables.pop()

    if args.hours and args.hours.exists():
        hourly(args.hours, stations)
        if not any("hours" in s for s in stations.values()):
            raise ValueError("Keine vollständigen Stundenprofile im Archiv")
    for older in reversed(tables):
        for sid, station in older.items():
            stations.setdefault(sid, station)
    print("Included:", len(stations), "stations on", len({s['road'] for s in stations.values()}), "motorways")
    print("Selected stations:",[(s["name"],s["dtv"],s["sv"]) for s in stations.values()
                                if s["id"] in (7778,7130,7131,7133)])
    args.output.write_text(json.dumps(list(stations.values()), ensure_ascii=False, separators=(",",":"))+"\n")
