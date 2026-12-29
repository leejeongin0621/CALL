"""Prepare a browser-readable snapshot of the national safety bell CSV."""

import argparse
import csv
import gzip
import io
import json
from pathlib import Path

OUTPUT = Path(__file__).resolve().parent / 'public' / 'assets' / 'safety-bells.json.gz'


def prepare(source, output):
    raw = source.read_bytes()
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('cp949')
    reader = csv.DictReader(io.StringIO(text))
    reader.fieldnames = [name.strip() for name in (reader.fieldnames or [])]
    if not {'위도', '경도'}.issubset(reader.fieldnames):
        raise ValueError('CSV에 위도·경도 열이 필요합니다. WGS84 위경도가 있는 표준데이터를 사용하세요.')

    bells = set()
    for row in reader:
        try:
            lat = float(row['위도'])
            lon = float(row['경도'])
        except (ValueError, TypeError):
            continue
        if not (32 < lat < 40 and 123 < lon < 133):
            continue
        name = (row.get('설치장소') or row.get('설치장소유형') or '').strip()
        address = (row.get('소재지도로명주소') or row.get('소재지지번주소') or '').strip()
        bells.add((round(lat, 6), round(lon, 6), name, address))
    if not bells:
        raise ValueError('사용할 수 있는 위경도가 없습니다.')
    temporary = output.with_suffix('.tmp')
    temporary.write_bytes(gzip.compress(json.dumps({'bells': sorted(bells)}, ensure_ascii=False,
                                                   separators=(',', ':')).encode('utf-8'), mtime=0))
    temporary.replace(output)
    return len(bells)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('csv', type=Path)
    parser.add_argument('--output', type=Path, default=OUTPUT)
    args = parser.parse_args()
    print(f'안심벨 {prepare(args.csv, args.output):,}곳 저장: {args.output}')
