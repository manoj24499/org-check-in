import { Space_Grotesk } from "next/font/google";
import { MARK_VIEWBOX, TRACKS } from "./logoPaths";
import "./admin-preloader.css";

const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["600"] });

/** Full-screen "Opening admin console" screen, shown from the moment the admin's password is accepted. */
export default function AdminPreloader() {
  return (
    <main className="ap-root" role="status" aria-live="polite" aria-label="Opening admin console">
      <span className="ap-tag">ADMIN CONSOLE</span>

      <div className="ap-mark">
        <div className="ap-rp" style={{ animationDelay: "0s" }} />
        <div className="ap-rp" style={{ animationDelay: "1.2s" }} />
        <div className="ap-rp" style={{ animationDelay: "2.4s" }} />
<<<<<<< HEAD
        <svg className="ap-lg" width="200" height="200" viewBox="16 16 72 72" fill="none" role="img" aria-label="Trawos logo">
=======
        <svg className="ap-lg" width="200" height="200" viewBox={MARK_VIEWBOX} fill="none" role="img" aria-label="Trawos logo">
>>>>>>> 9ada87acb60fb98eb32db8f044d47fd837d1c3f5
          <defs>
            <clipPath id="ap-zc">
              <path d={TRACKS.left + TRACKS.right} />
            </clipPath>
            <linearGradient id="ap-shg" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset=".5" stopColor="#fff" stopOpacity=".85" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <g opacity=".1" fill="#1A1512">
            <path d={TRACKS.left + TRACKS.right} />
          </g>
          <g clipPath="url(#ap-zc)">
            <path className="ap-ll" d={TRACKS.left} fill="#1A1512" />
            <path className="ap-lr" d={TRACKS.right} fill="#EF6C00" />
            <rect className="ap-sh" x="6" y="0" width="33" height="126" fill="url(#ap-shg)" />
          </g>
        </svg>
      </div>

      <div className="ap-text">
        <h1 className={`ap-title ${grotesk.className}`}>Opening admin console</h1>
        <div className="ap-msgs">
          <div className="ap-m" style={{ animationDelay: "0s" }}>Authenticating administrator</div>
          <div className="ap-m" style={{ animationDelay: "2s" }}>Loading live attendance &amp; locations</div>
          <div className="ap-m" style={{ animationDelay: "4s" }}>Preparing dashboards and reports</div>
        </div>
        <div className="ap-track">
          <div className="ap-bar" />
        </div>
      </div>
      <div className="ap-foot">
        <span className="ap-live" />
        Secure session · Admin access
      </div>
    </main>
  );
}
