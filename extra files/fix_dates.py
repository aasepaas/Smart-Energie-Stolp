"""Zet de datums in een meterdata-CSV om van 14/12/2025 naar 2025-12-14.

De data processing service verwacht datums zoals in de export van de netbeheerder
(2025-12-14). In de gedecodeerde CSV staan ze als 14/12/2025, waarschijnlijk doordat
het bestand in Excel is opgeslagen. Dan weigert de service elke regel.

Alleen de drie datumkolommen veranderen (interval_start, nl_date, created_date).
Al het andere blijft precies hetzelfde: meter, tijden, "0,031" met komma en aanhalingstekens.

Met --exclude laat je meters met kapotte data helemaal weg, zodat ze niet in de
database komen (bijvoorbeeld GV02, waarvan de waarden niet kloppen).

Gebruik:
    python fix_dates.py 261010_meterdata.Benthuizen.decoded.csv
    python fix_dates.py 261010_meterdata.Benthuizen.decoded.csv --exclude GV02
    -> 261010_meterdata.Benthuizen.decoded.iso.csv
"""
import argparse
import csv
import re
import sys
from pathlib import Path

DATE_COLUMNS = ["interval_start", "nl_date", "created_date"]
DMY = re.compile(r"(\d{2})/(\d{2})/(\d{4})")


def main():
    p = argparse.ArgumentParser(description="Datums 14/12/2025 omzetten naar 2025-12-14.")
    p.add_argument("file", type=Path)
    p.add_argument("--exclude", nargs="*", default=[], help="meters die worden weggelaten, bijvoorbeeld GV02")
    args = p.parse_args()
    source = args.file
    exclude = set(args.exclude)
    if not source.exists():
        sys.exit(f"FOUT: {source} bestaat niet. Controleer de naam met: ls *.csv")
    target = source.with_suffix(".iso.csv")

    changed = unchanged = skipped = 0
    with source.open(newline="", encoding="utf-8-sig") as f_in, \
         target.open("w", newline="", encoding="utf-8") as f_out:
        reader = csv.reader(f_in)
        writer = csv.writer(f_out, lineterminator="\n")
        header = next(reader)
        missing = [c for c in DATE_COLUMNS if c not in header]
        if missing:
            sys.exit(f"FOUT: kolom(men) {', '.join(missing)} niet gevonden in {source}")
        writer.writerow(header)
        idx = [header.index(c) for c in DATE_COLUMNS]
        meter = header.index("meter_reference")
        for row in reader:
            if row and row[meter] in exclude:
                skipped += 1
                continue
            for i in idx:
                m = DMY.fullmatch(row[i]) if i < len(row) else None
                if m:
                    day, month, year = m.groups()
                    row[i] = f"{year}-{month}-{day}"
                    changed += 1
                else:
                    unchanged += 1
            writer.writerow(row)

    print(f"{changed:,} datums omgezet".replace(",", "."))
    if exclude:
        print(f"{skipped:,} regels weggelaten van {', '.join(sorted(exclude))}".replace(",", "."))
    if unchanged:
        print(f"{unchanged:,} waarden niet in de vorm 14/12/2025, ongewijzigd gelaten".replace(",", "."))
    print(f"Opgeslagen: {target}")


if __name__ == "__main__":
    main()
