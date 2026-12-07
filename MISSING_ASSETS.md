# Missing canonical assets — Pages-first intake

Inventory of tracked paths at main commit `6e3f3dea3bf3c22d88e60e2824bcab9196590d39`, checked 2026-12-01. The 20 missing production pose files below are derived from `src/types/companions.ts` and `src/constants/companionManifest.ts`. Only the three neutral PNG paths exist in the declared production pose directories. File presence and manifest status are not a visual review or proof of identity.

## Exact files to supply

| Existing compatibility directory | Required missing path | Status |
|---|---|---|
| raylene | `assets/images/companions/teen/raylene/happy.png` | missing |
| raylene | `assets/images/companions/teen/raylene/listening.png` | missing |
| raylene | `assets/images/companions/teen/raylene/thinking.png` | missing |
| raylene | `assets/images/companions/teen/raylene/writing.png` | missing |
| raylene | `assets/images/companions/teen/raylene/encouraging.png` | missing |
| raylene | `assets/images/companions/teen/raylene/sleepy.png` | missing |
| rylane | `assets/images/companions/teen/rylane/happy.png` | missing |
| rylane | `assets/images/companions/teen/rylane/listening.png` | missing |
| rylane | `assets/images/companions/teen/rylane/thinking.png` | missing |
| rylane | `assets/images/companions/teen/rylane/writing.png` | missing |
| rylane | `assets/images/companions/teen/rylane/encouraging.png` | missing |
| rylane | `assets/images/companions/teen/rylane/calm.png` | missing |
| night | `assets/images/companions/teen/night/happy.png` | missing |
| night | `assets/images/companions/teen/night/headphones.png` | missing |
| night | `assets/images/companions/teen/night/thinking.png` | missing |
| night | `assets/images/companions/teen/night/listening.png` | missing |
| night | `assets/images/companions/teen/night/writing.png` | missing |
| night | `assets/images/companions/teen/night/comfort.png` | missing |
| night | `assets/images/companions/teen/night/window.png` | missing |
| night | `assets/images/companions/teen/night/rain.png` | missing |

## Separate visual-approval gate

- Ja: an isolated, founder-approved character portrait with matching production path is not established by the inspected registry. No filename is prescribed by the inspected authority. Keep the already documented symbolic continuity view; do not invent a face.
- Cloud: existing luminous mascot system is retained; the teen human-pose manifest does not define a new Cloud pose set. No missing Cloud filenames are asserted.
- The requested identity mapping reverses the checked-in mapping documented in `docs/COMPANION_NAME_CANON.md`, `docs/SCRAPBOOK_UI_CANON.md`, and runtime profile/asset aliases. Do not swap saved profiles, faces, room actors, prompts, or IDs until the exact superseding identity-to-asset mapping is reviewed and migration is approved. The directories above are compatibility keys, not a new identity approval.
- `sekret-bip-character-canon/registry.json` binds individual production references; world posters and full-screen mockups are not character authorities. `docs/characters/CANONICAL_CHARACTER_ASSETS.md` specifies Pages first, then Rooms, then the public website. Existing assets must not be deleted, overwritten, or repurposed as a new identity.
- No artwork is added or substituted by this PR. Existing runtime asset behavior is unchanged; no claim that existing assets satisfy the newest visual review.

## Integration and verification gates

For each approved transparent PNG, inspect identity and silhouette against its exact reference, add to the corresponding production directory, wire the static import in `src/constants/companionImages.ts`, mark production in `src/constants/companionManifest.ts`, and run the existing asset, canon, type, build and room/navigation checks. Preserve auth, consent, privacy, and saved journal state. Do not use design-reference mockups as runtime images.

This is a scoped pose inventory, not an exhaustive audit of every possible screen asset. No runtime or deployment acceptance is asserted.
