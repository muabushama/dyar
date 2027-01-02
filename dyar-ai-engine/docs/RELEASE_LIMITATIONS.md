# Release limitations

Sanitized. Development measurement plus one owner-authorized blind holdout. Do not retrain on that holdout.

## Status

**CONDITIONAL INTERNAL PILOT.** The default is historical retrieval `v1sel_median` on `etl/v3`. It is not a neural network and does not meet the owner's aspirational commercial targets.

## Accuracy (eval-2, contracted, retrieval-corrected)

Required precision 0.5701, recall 0.5896, F1 0.5724. All-target quantity error 0.5398. Comparable cost error 0.6851. Owner goals (0.85 / 0.90 / 0.87 F1, 0.15 quantity, 0.10 cost) are unmet.

Blind holdout (`anon-9144a7141eff`, contracted): precision 0.4731, recall 0.6984, F1 0.5641, quantity error 0.5119, comparable cost error 0.7482. Certificate reconciliation unsupported. See [BLIND_EVALUATION_REPORT.md](BLIND_EVALUATION_REPORT.md).

Previously published quantity 0.5356 and cost 0.6756 are not this runtime.

## Geometry

Floor area and perimeter exist on 4 of 8 development drawings. Ceiling, wall, door and window quantities are missing. Drawing-derived lines on the engineering overlay: 28 of 690. Historical fallback is not engineering success. The default does not use that overlay.

## What the product will not do

- Invent missing dimensions, rates, or certificate payments.
- Convert foreign selling prices to EGP.
- Auto-approve canonical item mappings (51 candidates remain provisional).
- Train on unapproved corrections.
- Retrain or tune on the locked ninth project.
- Call remote vision APIs unless the owner sets `DYAR_VISION_REMOTE_AUTHORIZED=owner-approved`.
- Bind to the ERP, Supabase, Hostinger, 3ds Max, or 2D-to-3D generation.
- Present a forecast certificate as an approved payment (banner: مستخلص متوقع — غير معتمد للصرف).

## Hardware

CPU. Python 3.12. No paid GPU. Optional local vision cache; the app never starts long vision inference.

## Eight projects

CatBoost stays gated (gate is 20 independent projects). Worst-project required F1 is the fold `anon-3ff6`.
