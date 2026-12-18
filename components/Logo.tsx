import { LETTERS, MARK_VIEWBOX, O_RIGHT, TRACKS, TRACKS_SMALL, WORDMARK_RATIO, WORDMARK_VIEWBOX } from "./logoPaths";

/**
 * "animated" plays the one-shot build-in once on mount and holds its settled
 * state: use only for genuine once-per-view moments (the home page hero).
 * "static" (default) renders the settled logo directly: use anywhere that
 * remounts often (page headers/nav), where replaying it would be distracting.
 */
type Variant = "animated" | "static";

function Tracks({ small = false, animated = false }: { small?: boolean; animated?: boolean }) {
  const shape = small ? TRACKS_SMALL : TRACKS;
  return (
    <>
      <path d={shape.left} fill="currentColor" className={animated ? "logo-anim-left" : undefined} />
      <path d={shape.right} className={animated ? "fill-primary logo-anim-right" : "fill-primary"} />
    </>
  );
}

/**
<<<<<<< HEAD
 * The Trawos "Z-gate" mark: a top bar, a bottom bar, and an orange diagonal
 * stroke between them. Imported from the "Trawos Z-gate — Animated" Claude
 * Design project; see app/globals.css for the logo-top/logo-bottom/logo-wipe
 * keyframes this uses in "animated" mode.
=======
 * The Trawos T on its own (it replaced the "Slant T" on 17 Dec 2026). At 32px
 * and below it switches to the solid small version by itself. The build-in
 * keyframes are in app/globals.css (logo-draw).
>>>>>>> 9ada87acb60fb98eb32db8f044d47fd837d1c3f5
 */
export function Logo({
  variant = "static",
  size = 24,
  className,
}: {
  variant?: Variant;
  size?: number;
  className?: string;
}) {
  return (
    <svg width={size} height={size} viewBox={MARK_VIEWBOX} fill="none" className={className} role="img" aria-label="Trawos">
      <Tracks small={size <= 32} animated={variant === "animated"} />
    </svg>
  );
}

/**
 * The full "Trawos" logo: the T is its first letter, so never put `Logo` or the
 * word "Trawos" beside it. `lettersClassName` styles everything after the T
 * (the admin sidebar fades it out when it collapses to a rail).
 */
export function Wordmark({
  variant = "static",
  height = 28,
  className = "",
  lettersClassName,
}: {
  variant?: Variant;
  height?: number;
  className?: string;
  lettersClassName?: string;
}) {
  return (
    <svg
      width={Math.round(height * WORDMARK_RATIO)}
      height={height}
      viewBox={WORDMARK_VIEWBOX}
      fill="none"
      className={`shrink-0 ${className}`}
      role="img"
      aria-label="Trawos"
    >
      <Tracks animated={variant === "animated"} />
      <g className={lettersClassName}>
        {LETTERS.map((letter) => (
          <path key={letter.x} transform={`translate(${letter.x} 0)`} d={letter.d} fill="currentColor" />
        ))}
        <path transform={`translate(${O_RIGHT.x} 0)`} d={O_RIGHT.d} className="fill-primary" />
      </g>
    </svg>
  );
}
