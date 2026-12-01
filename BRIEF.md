# BRIEF — Tiny Robot Coffee Buddy Art Jam

Draw ONE square picture (1024×1024 PNG) of the cutest tiny robot buddy
holding a cup of coffee, as a cozy indie-game icon.

Composition: one small round robot, dead centre, filling most of the frame.
Cream-white rounded body with soft mint accents, a little antenna with a
warm glowing amber bulb, big dark expressive eyes with white sparkle
highlights, pink blush cheeks, and a small happy open smile. Two little
arms reach forward and cradle a big warm terracotta coffee mug at its
belly, both hands wrapped around the cup, with a cream latte heart on the
mug and two gentle steam curls rising above it. A small saucer sits under
the mug. Two tiny rounded feet peek out at the bottom.

Palette: warm and cozy — cream, peach, soft amber and terracotta against a
soft cream-to-peach background with a gentle radial glow behind the robot,
a soft floor shadow, and a few tiny sparkles. Clean, deliberate shapes
with tidy edges and a readable silhouette, so the picture still reads
clearly as a game icon at small size.

The program (main.ts) draws everything programmatically at runtime with a
small software rasterizer (signed-distance shapes with antialiased edges)
and a pure-TypeScript PNG encoder — no external assets, no network, fully
deterministic. It writes exactly one file, /output/entry.png (from
$MAKEFUN_OUTPUT_DIR), 1024×1024, under 1 MiB.
