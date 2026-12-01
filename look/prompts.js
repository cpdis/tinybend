// Teacher prompts. These say how to draw, never what to draw, and name no place.
// BASE and A's styling are Tiny Perth's (cpdis/tinyperth), whose Phase 1 sheet chose them; the
// colours in BASE were sampled from tiny.london's tiles, and the wording is our own. Bend's
// summer variants (Phase 1) add one paragraph each to A.

export const BASE = `Redraw the attached image as isometric pixel art. It is a 3D render from an orthographic camera, tilted 45 degrees.

Accuracy rules, which override everything below:
- Every shape stays where it is, at the size and angle it has in the attached image. Trace it, then restyle it.
- Add nothing the image does not contain. Remove nothing it does contain.
- A plain area stays plain. Do not invent detail, objects, markings or text to fill it.
- Keep the same framing, right to the edges. No border, caption, signature or logo.

How to draw:
- Grain: built from visible square pixels about 2 image pixels wide. Hard edges only, with no gradients, blur, glow or photo texture anywhere.
- Fills: each surface is 2 to 4 flat tones laid in clean clusters, like cel shading. Use almost no dithering: at most a short run of checker where two tones meet on a large curved surface.
- Line: a dark, near-black line 1 to 2 pixels wide around the outline of every raised form, with thinner dark lines for its main internal edges. Lines are slightly hand-wobbled, not ruler-straight.
- Light: one sun, from the direction the shadows in the image imply. Lit faces are one tone up, shaded faces one to two tones down, cast shadows a single flat dark shape with a hard edge.
- Foliage: rounded clumps with a lit tone, a mid tone and a dark tone, each clump outlined. Never leaf-level noise.
- Linear markings, where the image has them: a clean light line of even width.
- Base palette, shifted only as the styling notes below say: water #486858 #485858 #486868; dark line #182818 #282828; hard surfaces #383838 #585858 #686868 #787878 #888888 #989888; foliage #284818 #386828 #487828 #487838 #5a8c3c; warm paving #c8a884 #b89878.`;

// The fine-detail paragraph that G, H and I share.
const DETAIL = `Fine detail, which overrides any wish to simplify: work at the smallest scale the grain allows, with square pixels 1 to 2 image pixels wide. Any shape 3 pixels or wider in the image keeps its own outline or its own tone. Do not merge neighbouring shapes into one mass. Every plane and ridge on a raised form keeps its edge. Break foliage into many clumps 8 to 20 pixels wide that follow the crowns and gaps in the image.`;

// Perth's chosen look (its variant K, 2026-11-11): every colour from the image, no named
// ground colours. Bend's variants all start from it, so the sheet shows what each added
// paragraph does.
const NEUTRAL_STYLING = `Styling notes: every surface, raised or flat, keeps the hue and darkness it has in the image, rounded to the nearest flat tone. A lit face is one tone lighter within its own hue, and a cast shadow is one flat darker tone of the surface it falls on, with a hard edge. Ignore the base palette's water colours and use only the water colours in the open-water sentence at the end of this prompt.

${DETAIL}`;

// Bend's added paragraphs. Each says how to draw a kind of form when the image shows it,
// never that the form is there, and names no ground colour.
const HARD_LIGHT = `Light: hard, dry, high-altitude sun. Raise the contrast by one step: a lit face is one tone lighter within its own hue, and every cast shadow is one flat cool blue-violet, #2c3048, with a razor edge, whatever it falls on. This overrides the shadow rule above.`;

const OPEN_CANOPY = `Trees and shrubs: where the image shows separate tree crowns standing over open ground, draw each crown as its own outlined clump, give it its own flat cast shadow on the ground beside it, and keep the ground between crowns showing in its own tone. Never join separate crowns into one continuous canopy. Where the image shows low shrubs scattered over open ground, draw each as one small clump 3 to 6 pixels wide, with no outline, spaced as the image spaces them.`;

const TERRAIN = `Rock, slopes and snow: draw relief as flat facets. Where the image shows a rock ledge, cliff or steep bank, give each face its own flat tone, with a dark line along its upper edge, stepping down like terraces. Where the image shows snow, keep it exactly where the image has it, as two flat tones split by the way each slope faces, with no outline. Add no snow the image does not show, and never draw snow as water or cloud.`;

const COLOURED_LINE = `Line, which overrides the base line: 1 pixel wide, in a dark tone of the colour it borders rather than near-black. Shadows are mid tones, never close to black.`;

export const VARIANTS = [
  {
    id: "a",
    name: "Perth's look, unchanged",
    note: "Tiny Perth's teacher prompt (its K) as it was: every colour from the image, no named ground colours. The control for the others.",
    styling: NEUTRAL_STYLING,
  },
  {
    id: "b",
    name: "A, with hard high-desert light",
    note: "A plus one paragraph: stronger contrast and every cast shadow one flat blue-violet.",
    styling: `${NEUTRAL_STYLING}\n\n${HARD_LIGHT}`,
  },
  {
    id: "c",
    name: "A, with open canopy",
    note: "A plus one paragraph on separate tree crowns over open ground, each with its own shadow, and scattered low shrubs.",
    styling: `${NEUTRAL_STYLING}\n\n${OPEN_CANOPY}`,
  },
  {
    id: "d",
    name: "A, with rock and snow facets",
    note: "A plus one paragraph on ledges and cliffs as stepped flat faces, and snow kept exactly where the render has it.",
    styling: `${NEUTRAL_STYLING}\n\n${TERRAIN}`,
  },
  {
    id: "e",
    name: "A, with a thin coloured line",
    note: "A with a 1-pixel line in a dark tone of the colour it borders, and mid-tone shadows: softer and lighter.",
    styling: `${NEUTRAL_STYLING}\n\n${COLOURED_LINE}`,
  },
  {
    id: "f",
    name: "B, C and D together",
    note: "A with all three Bend paragraphs: hard light, open canopy, rock and snow facets.",
    styling: `${NEUTRAL_STYLING}\n\n${HARD_LIGHT}\n\n${OPEN_CANOPY}\n\n${TERRAIN}`,
  },
  {
    id: "g",
    name: "B and C together",
    note: "Added after the first sheet: B's light with C's open canopy, without D's rock and snow paragraph, which F suggested caused stray contour lines and white blobs. B was dark and dense in the forest; C kept separate crowns over open ground.",
    styling: `${NEUTRAL_STYLING}\n\n${HARD_LIGHT}\n\n${OPEN_CANOPY}`,
  },
  {
    id: "h",
    name: "B, with the measured green sentence",
    note: "Added after the Phase 2 check (2026-11-28): B painted grey-olive shrubland and tan dry grass bright green on 16 of 313 frames, and left some dense dark forest photographic. H is B plus the frame's measured green sentence (look/check.js sentence). Used only to redraw the frames B failed on.",
    styling: `${NEUTRAL_STYLING}\n\n${HARD_LIGHT}`,
    ground: true,
  },
];

// Winter (2026-12-01). The input is no longer a render but the finished summer map: the teacher
// repaints a drawing in another season, keeping every outline, so summer and winter stay
// pixel-aligned for the toggle. Same rules as summer: how to draw, never what, no place names.
// Each frame adds two generated sentences (look/clear.js): where water is open or frozen, and
// where ground stays clear of snow and how deep the snow lies.
export const WINTER_BASE = `Repaint the attached image as the same scene the morning after a heavy snowstorm. It is isometric pixel art, seen from an orthographic camera tilted 45 degrees.

Accuracy rules, which override everything below:
- Every shape stays where it is, at the size and angle it has in the attached image. Keep every outline; change colours, and lay snow on the surfaces that would hold it.
- Add no object, building, tree, road or marking the image does not contain. Remove nothing it does contain.
- Keep the same framing, right to the edges. No border, caption, signature or logo.
- Keep the image's square pixel grain, its line weight and its flat cel-shaded fills. The result must look like the same artist's drawing of another season, not a photo or a painting.

How snow lies:
- Fresh, unbroken snow covers open ground, lawns, fields, bare soil, scrub and flat or gently sloping roofs, in 2 or 3 flat tones split by the way each surface faces. Never one flat white over everything, and never pure #ffffff except on the brightest lit faces.
- Every roof keeps its ridge line and its outline; snow fills its faces, and its eaves keep a thin dark edge.
- Conifer crowns stay dark green, one tone darker than in the image, with snow resting in small flat patches on the upper side of each clump. Broad rounded crowns in bright greens lose their leaves: draw them as grey-brown twig masses of the same outline, with snow on top.
- Low shrubs on open ground become small soft mounds of snow with a dark tip or edge showing.
- Streets not named as cleared below are packed snow, one tone greyer than open snow, with two darker tyre tracks along each lane.
- Vehicles, fences, poles and walls keep their colour, with a thin cap of snow on their tops.
- Light lines on cleared roads stay visible; on snow-covered roads they are hidden.`;

const WINTER_SHADOW = (shadow) => `Shadows on snow: every cast shadow that falls on snow is one flat ${shadow}, with a hard edge. Cast shadows on cleared ground, water or rock stay as they are in the image.`;

export const WINTER_VARIANTS = [
  {
    id: "wa",
    season: "winter",
    name: "Summer's light, with snow",
    note: "The summer pick's hard high-desert sun carried over: the same lit and shaded faces, snow in cool white and blue tones, blue-violet shadows on snow. The control for the others.",
    styling: `Light: keep the image's sun, contrast and shadow shapes exactly. Lit snow is a very light cool white, close to #f2f4f8, shaded snow a pale blue-grey, close to #c6cde0. ${WINTER_SHADOW("cool blue-violet, close to #8088b0")}`,
  },
  {
    id: "wb",
    season: "winter",
    name: "Bluebird cold",
    note: "A clear, very cold day: crisp, saturated cyan-blue shadows and blue-tinted shaded faces, everything else one step colder.",
    styling: `Light: a cloudless, very cold day. Keep the image's sun direction and shadow shapes. Shift every colour one step cooler. Lit snow is bright white, close to #f8fbff, shaded snow a clear pale blue, close to #b8d4f0. ${WINTER_SHADOW("saturated cyan-blue, close to #5c9ad8")}`,
  },
  {
    id: "wc",
    season: "winter",
    name: "Overcast after the storm",
    note: "Soft, flat light under cloud: no cast shadows at all, snow in pale grey-lavender tones, dark trees and buildings standing out against it. The least like summer.",
    styling: `Light: flat and soft, under a high grey sky. Draw no cast shadows anywhere: where the image has a cast shadow, paint the surface beneath in its own unshaded tone. Faces still differ by one tone from the way they face. Lit snow is a soft grey-white, close to #e8e8ee, shaded snow a pale grey-lavender, close to #c4c4d4. Trees, walls and roofs' dark edges go one tone darker so they read against the snow.`,
  },
  {
    id: "wd",
    season: "winter",
    name: "Low winter sun",
    note: "Warm, low light: lit snow a pale peach-cream, shadows a clear violet, a warm-cold contrast that summer doesn't have.",
    styling: `Light: a low winter sun in the image's sun direction, with warm light and cold shade. Keep the image's shadow shapes. Lit snow is a warm cream, close to #fff0dc, lit faces of walls and trees one step warmer, shaded snow a cool lilac, close to #c8bedc. ${WINTER_SHADOW("clear violet, close to #7a6aa8")}`,
  },
  {
    id: "we",
    season: "winter",
    name: "A, with deeper, rounded snow",
    note: "A with a heavier load: thick rounded caps on roofs and crowns, banks along cleared roads, small things half buried.",
    styling: `Light: keep the image's sun, contrast and shadow shapes exactly. Lit snow is a very light cool white, close to #f2f4f8, shaded snow a pale blue-grey, close to #c6cde0. ${WINTER_SHADOW("cool blue-violet, close to #8088b0")}

Snow load: snow lies thick and rounded. Every roof and wall top carries a rounded cap 2 to 3 pixels deep that softens its edge without moving it. Every cleared road and car park has a bank of piled snow 2 to 4 pixels wide along each edge, one tone darker than open snow on its road side. Kerbs, low fences and small shrubs show only as a short dark line or dot through the snow.`,
  },
  {
    id: "wf",
    season: "winter",
    name: "wb, with standing forest and a shadow that isn't water",
    note: "Added after the winter teacher run (2026-12-01): wb buried dense Bachelor forest under deep snow (19 frames) and drew its cyan shadow as invented pools (5 frames). wf is wb with a deeper blue shadow and one paragraph on conifers. Used only to redraw the frames wb failed on.",
    styling: `Light: a cloudless, very cold day. Keep the image's sun direction and shadow shapes. Shift every colour one step cooler. Lit snow is bright white, close to #f8fbff, shaded snow a clear pale blue, close to #b8d4f0. ${WINTER_SHADOW("deep cold blue, close to #4a5a98, never a water colour")} Never add water, pools or ice where the image has none.

Forest under snow: every conifer crown in the image stays standing, at its own size and in its own place, as a dark green clump with its outline, one tone darker than in the image. Snow lies only in small flat patches on the upper side of each crown and on the ground between crowns. However deep the snow, never turn a stand of conifers into open snow, bare twigs or a few scattered clumps.`,
  },
];

// The winter variant Colin picked from the winter look sheet (2026-12-01): wb, bluebird cold.
export const WINTER_TEACHER_VARIANT = "wb";
// Frames wb failed on are redrawn with wf; a winter pair uses wf's drawing where there is one.
export const WINTER_FIX_VARIANT = "wf";

// Every variant, both seasons. draw.js picks a season with --season.
export const ALL_VARIANTS = [...VARIANTS, ...WINTER_VARIANTS];

// Sent before the base prompt when a variant carries a draft of the same frame.
export const GUIDE_NOTE = `Two images are attached. The first is a rough, blurry draft of this exact scene, already in the right colours: use its colour for every surface, and keep each shape where the draft has it. The second is the image to redraw, which shows the detail the draft lacks.`;

// The variant Colin picked from the Phase 1 sheet for summer teacher calls (2026-11-28): B,
// Perth's look with hard high-desert light. Keep modal_app/common.py in step.
export const TEACHER_VARIANT = "b";
// Frames B failed the check on are redrawn with H; a training pair uses H's drawing where there is one.
export const FIX_VARIANT = "h";

export function buildPrompt(variant, waterSentence, groundSentence, clearSentence) {
  // No style reference image goes into any call (CLAUDE.md, "Look and originality"). A guide is
  // a draft of the same frame, for the winter tint trial.
  if (variant.season === "winter") return [WINTER_BASE, variant.styling, clearSentence, waterSentence].filter(Boolean).join("\n\n");
  const base = variant.guide ? BASE.replaceAll("the attached image", "the second attached image") : BASE;
  const parts = [variant.guide && GUIDE_NOTE, base, variant.styling, variant.ground && groundSentence, waterSentence];
  return parts.filter(Boolean).join("\n\n");
}
