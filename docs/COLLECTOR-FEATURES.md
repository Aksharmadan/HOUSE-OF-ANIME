# House of Anime collector experiences

See the [film, photo-to-3D and reporting guide](STUDIO-OPERATIONS.md) for the local reconstruction worker and review process.

## Owner workflow

1. In **Store operations → Inventory**, create or edit the figure. Save its base photo, price and stock first.
2. Open **Media Studio** from its inventory row. Add approved photos, a poster, close-up chapters or a silent MP4. Preview the draft, then publish it. Saving a draft preserves the current public showcase. Publishing with Showcase enabled cleared hides the showcase.
3. Add 8–36 ordered photographs for a true photographic turntable. An ordinary photo supports zoom, a photo reel and an optional AI reconstruction. Unseen angles are estimates. A GLB enables interactive 3D and owner-defined hotspots. Standalone .gltf manifests must be exported as self-contained GLB files.
4. For room viewing, export the GLB and optional USDZ upright, in metres at the verified physical scale. Use preview scale 1 and zero orientation offsets. Choose floor or wall placement, confirm the dimensions, and enable AR. Browser 3D bounds must match the stated height within 5% for the AR action to appear on supported devices over HTTPS. Apple uses the uploaded USDZ and its scale must be checked separately on hardware.
5. Configure **Drops** in Store operations. Enter release times in IST, add associated products, caps and an optional campaign photograph, then preview and publish. For a draft release, associate unlaunched stock before making the product public. Existing allocations protect the SKU association and preorder terms. Release metrics update when refreshed.

Prepare short MP4s with embedded H.264 video and no soundtrack for the simplest browser compatibility. Kit limits are 4 MB per still photo, 8 MB per GLB, 12 MB per USDZ, 15 MB per video and 65 MB per product, including uploaded drafts. Photos are re-encoded. GLB geometry and textures must be embedded. Use smaller geometry and KTX2 textures where appropriate. Keep texture resolution within the intended device budget. Decoder assets are same-origin and fetched only when required.

## Business rules

- The collection counts paid, delivered order lines. Multiple purchases of the same SKU show as one collectible with quantities summed. Returns and cancellations clear the associated units. Material from an archived or repriced product is read from the order snapshot where available. Older orders can fall back to the existing series label. A share link shows the chosen title and figure names, series and images. Private notes and order information stay private. Disabling sharing revokes the link.
- Layouts are saved as accessible shelf order and room style. Compatible models can be inspected in their shelf position, one loaded at a time. Shelf arrangements use discrete slots. Milestones and statistics derive from current eligible purchases. Discovery ranks the existing catalogue by preferences, wishlist and prior purchases. The recent list is kept on the current device.
- Drops use persisted timestamps and validated customer sessions. Early access recognizes invitations or collectors with a paid, delivered order. Waitlist signup is independent of release eligibility. Stock and edition allocation use the same checkout transaction. Failed, cancelled, or expired reservations release their allocation. A returned unit stays counted against the limited edition. Preorders require explicit terms acceptance, use separate edition stock and cannot dispatch before their configured date.
- Waitlist launch and restock notifications run through the local worker and test delivery channel. Hosted Neon simulator instances intentionally omit the polling worker. Real email, WhatsApp, external waiting-room services, and commercial traffic qualification require separate configuration and validation. The release dashboard counts recorded payment exceptions, not every decline at an external provider.

## Verification boundaries

Local checks passed on the isolated build. The integration suite ran 22 tests. The established store regression covered 39 views, 10 viewport widths and 78 automated accessibility scans. The added browser journey covered owner upload and publish, WebGL, photorotation by touch, release scheduling, waitlist, simulator checkout and delivery, room settings, private notes and share-link revocation. Axe left some image-backed contrast for manual assessment.


Use the isolated `hoa_test` database for automated checks. The Chrome harness uses synthetic PNG rotation frames and an original test GLB on a disposable product configuration. The fixture is never included in the catalogue or deployed. Production catalogue photos, measured multi-angle sets, verified GLB and USDZ models, and character films still need owner approval and uploads.

Chrome desktop verified the genuine WebGL viewer and the unavailable-AR fallback. A synthetic silent MP4 played in Chrome and the media route returned the requested byte range. Touch rotation is exercised with Chrome mobile emulation. No Android ARCore or Apple Quick Look hardware was available. Camera permission denial, physical placement, native handoff and actual scale on hardware remain to be verified.

Official platform references are [model-viewer AR](https://modelviewer.dev/examples/augmentedreality/), [Android Scene Viewer](https://developers.google.com/ar/develop/scene-viewer) and [Apple AR Quick Look](https://developer.apple.com/augmented-reality/quick-look/).
