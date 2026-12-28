# 3D engine architecture (hooks only)

**Deferred:** 2D-to-3D conversion, 3ds Max, Blender, furniture generation, photorealistic rendering, and native MAX files are postponed until the owner requests them. Existing 3D *render images* may still be read for estimation.

Phase 0A does **not** install 3ds Max, V-Ray, Autodesk viewers, Blender, or any commercial 3D runtime. ERP docs list 3ds Max integration depth as an open decision; this package does not resolve it.

## Goal

Later phases may attach open, file-based 3D so room volumes and openings can feed **measured** takeoff. Until then, part `three_d_engine_hooks` is an interface namespace.

Phase 3 stores 2D `CanonicalDrawing` (metres after written-dimension scale) as the input contract for later extrusion. DXF/IFC loaders are Protocol stubs in `dyar_ai_engine.drawing.adapters` and raise `DrawingAdapterError`. Phase 4 `CanonicalDesignVision` records visible appearance from render PDFs; it is not a 3D mesh and not a verified specification.

## Planned adapters (unimplemented)

| Adapter | Input | Output kind |
| --- | --- | --- |
| `GltfSceneAdapter` | `.gltf` / `.glb` | measured mesh metadata |
| `DxfAdapter` / `IfcAdapter` | `.dxf` / `.ifc` | interface only in Phase 3 |
| `RasterFallback` | plan images | stays in 2D OpenCV/Shapely |

Each adapter must return provenance with `kind=measured` only when units and scale are known. Otherwise return no quantity.

## Non-goals

- Shipping 3ds Max maxscript or a vendor plugin
- Calling paid cloud render/viewer APIs
- Treating a pretty 3D view as a quantity source without scale
- Storing large meshes in git

## Runtime later

Dependencies such as `trimesh` or `pygltflib` may be added as optional extras. They are not Phase 0A requirements.
