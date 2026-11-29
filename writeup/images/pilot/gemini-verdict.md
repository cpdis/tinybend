# Pilot LoRA klein-v1-s0: which checkpoint is best

Date: 2026-11-29. Judges: Gemini 4 Neon (`models/gemini-4-neon`, thinking level `EXTRA_HIGH`) and Claude. Gemini saw one contact sheet per frame (`klein-v1-s0-frames/*.webp`), with no reference images and no word of Claude's pick.

**Both pick step 1250.** Gemini ranked it best on 5 of 7 frames and gave it the highest mean score (6.71 of 10). Claude's pick, made before the Gemini run, was also 1250, then 1500 and 1000.

## Gemini's mean score per checkpoint (0 to 10, 7 frames)

| Step | Mean | Per frame (mirror pond, west village, cinder cone, rimrock, eastside, shevlin, widgi) |
| ---: | ---: | --- |
| 0 | 3.14 | 3 4 3 3 3 3 3 |
| 250 | 4.71 | 5 5 4 5 4 5 5 |
| 500 | 5.57 | 5 6 6 5 5 6 6 |
| 750 | 5.71 | 6 6 6 5 5 6 6 |
| 1000 | 6.00 | 6 6 7 6 5 6 6 |
| **1250** | **6.71** | 7 7 6 7 6 7 7 |
| 1500 | 5.86 | 6 6 5 6 6 6 6 |
| 1750 | 4.00 | 5 3 3 4 6 3 4 |
| 2000 | 4.71 | 6 4 3 5 7 3 5 |

## Best and second best per frame

| Frame | Best | Second |
| --- | --- | --- |
| landmark-mirror-pond | 1250 | 1000 |
| landmark-west-village | 1250 | 1000 |
| test-cinder-cone | 1000 | 750 |
| test-deschutes-rimrock | 1250 | 1500 |
| test-eastside-subdivision | 2000 | 1750 |
| test-shevlin-park | 1250 | 1000 |
| test-widgi-creek | 1250 | 1000 |

## Where Gemini and Claude differ

- **Eastside subdivision: Gemini picks 2000.** It scores 2000 at 7 and 1250 at 6, for "well-muted high-desert tones". This frame is mostly houses and roads, with little forest, so the late checkpoints' fall back to photo texture shows least here. Claude still prefers 1250 here: the gap is one point, and 2000 is the worst or near worst on every forest frame.
- **Cinder cone: Gemini picks 1000 over 1250** (7 against 6), because 1250 "scatters shrub dots" on the bare slope. Claude sees the same dots and rates them as minor.

## Where they agree

- Steps 1750 and 2000 fall back to noisy, photographic texture in forest and on the cinder cone. Gemini's words: "collapse back into noisy photographic textures". They are out.
- Steps 250 to 750 have the style, but turn some dry sagebrush too green and lack the cool blue-violet shadows.
- No memorisation on the five test places: each follows its own render's layout.

## Cost

7 calls, 11,803 input, 13,056 thinking and 3,282 output tokens. About $0.22 at an assumed $2 in and $12 out per million tokens. The AI Studio balance has the real figure.

## Note on the thinking level

The API accepted `EXTRA_HIGH`, `XHIGH`, `MAX` and `HIGH` without error, so it may ignore names it does not know. The thinking tokens per call (1,369 to 2,636) were in the same range across frames.
