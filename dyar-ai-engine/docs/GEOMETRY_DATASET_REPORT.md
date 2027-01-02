# Geometry dataset report

Swiss Dwellings v3.0.0, CC BY 4.0. Raw zip 931,868,205 bytes, MD5 `3b7915ecd5bf8e492a3e78c598b74123`, SHA-256 `382e528fae3220b7747f4e6bc7d79261fee1b5d4d7902f18c548c0e6f22ef80a`.

## Counts

- Geometry rows: 3,255,905
- Sites 1,466; buildings 3,184; plans 8,941; floors 13,905; apartments 45,242
- Kept residential unique-plan rows: 215,005 rooms, 701,878 walls, 351,578 openings
- Buildings with at least one kept room: 3,173
- Split by building before any variant: train 2,232 buildings / 147,399 rooms; val 464 / 33,288; test 477 / 34,318
- Repeated floors of the same plan were dropped: 1,079,503 rows. Non-residential rows dropped: 605,121

MSD JSON was not downloaded after repeated HTTP 429. It is derived from this dataset, so it would not add independent buildings.

Polygons, room types, heights and opening heights are source values. Areas, perimeters, wall lengths and opening widths are derived.

## Engine checks

Engine rules were not changed.

| Check | Compared | MAE | Max abs |
| --- | --- | --- | --- |
| Swiss room area, engine shoelace vs Shapely | 212,519 | 0.002506 m² | 0.005 m² |
| Swiss room perimeter | 212,519 | 0.002503 m | 0.005 m |
| Turkey wall finish vs published room takeoff | 26 | 0 m² | 0 m² |
| Duplex IFC space area vs published GSA area | 19 | 3.864630 m² | 15.577827 m² |
| Duplex IFC wall net area | 52 | 0.459222 m² | 1.2927 m² |
| Clinic IFC space area | 264 | 1.053474 m² | 11.015583 m² |
| Clinic IFC wall net area | 1,001 | 0.325364 m² | 1.371579 m² |

2,486 Swiss rooms were skipped because Shapely rejected the polygon. 167 rooms differ by more than 1 percent, mostly small rooms where 0.01 m² rounding is large relative to area.

IFC space footprints from the extruded profile do not match the published GSA BIM Area. On the duplex, living-room footprint 27.66 m² vs published 30.14 m². Stair spaces are worse. This is a measured defect in using the raw profile as the published area.

IFC wall net area using published length, extrusion height and nominal door/window sizes is close but not equal to the published net area.

## What this can help

- Room polygons, types, areas, wall lengths and opening sizes for geometry learning
- Checking area and perimeter arithmetic
- Checking wall-finish deduction when segment lengths, height and openings are known

It does not provide Egyptian prices, DYAR BOQ text, or paired DYAR drawings.
