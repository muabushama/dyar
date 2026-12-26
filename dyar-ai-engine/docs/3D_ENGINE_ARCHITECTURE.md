# 3D engine architecture (hooks only)

Phase 0A does **not** install 3ds Max, V-Ray, Autodesk viewers, Blender, or any commercial 3D runtime. ERP docs list 3ds Max integration depth as an open decision; this package does not resolve it.

## Goal

Later phases may attach open, file-based 3D so room volumes and openings can feed **measured** takeoff. Until then, part `three_d_engine_hooks` is an interface namespace.

## Planned adapters (unimplemented)

| Adapter | Input | Output kind |
| --- | --- | --- |
| `GltfSceneAdapter` | `.gltf` / `.glb` | measured mesh metadata |
| `IfcStubAdapter` | `.ifc` (future optional dep) | measured spaces |
| `RasterFallback` | plan images | stays in 2D OpenCV/Shapely |

Each adapter must return provenance with `kind=measured` only when units and scale are known. Otherwise return no quantity.

## Non-goals

- Shipping 3ds Max maxscript or a vendor plugin
- Calling paid cloud render/viewer APIs
- Treating a pretty 3D view as a quantity source without scale
- Storing large meshes in git

## Runtime later

Dependencies such as `trimesh` or `pygltflib` may be added as optional extras. They are not Phase 0A requirements.
