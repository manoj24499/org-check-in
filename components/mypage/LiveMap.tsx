"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { Circle, MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import { setLiveFix } from "@/lib/liveFix";
import "leaflet/dist/leaflet.css";

type Office = { latitude: number; longitude: number; radiusMeters: number };
type Fix = { latitude: number; longitude: number; accuracy: number };

// Plain HTML markers: Leaflet's default marker images break under the bundler.
const meIcon = L.divIcon({
  className: "",
  iconSize: [26, 26],
  iconAnchor: [13, 13],
  html: '<span class="lm-me"><i></i><b></b></span>',
});
const officeIcon = L.divIcon({
  className: "",
  iconSize: [34, 34],
  iconAnchor: [17, 17],
  html: '<span class="lm-office">🏢</span>',
});

const homeIcon = L.divIcon({
  className: "",
  iconSize: [34, 34],
  iconAnchor: [17, 17],
  html: '<span class="lm-office">🏠</span>',
});

/** The geofence circle plus a margin, so the whole allowed area fits on screen. */
const areaBounds = (o: Office) => L.latLng(o.latitude, o.longitude).toBounds(Math.max(o.radiusMeters, 60) * 2.6);

/**
 * Frames the assigned place as soon as it is known (it loads after the map has mounted, and Leaflet only reads its
 * starting centre once, which is why the map used to sit on all of India). Then follows the person until they drag
 * the map themselves, and redraws when the card's size changes (it flips).
 */
function Follow({ fix, active, place }: { fix: Fix | null; active: boolean; place: Office | null }) {
  const map = useMap();
  const first = useRef(true);
  const dragged = useRef(false);
  const framedPlace = useRef<string | null>(null);
  useEffect(() => {
    if (!place || fix || dragged.current) return;
    const id = `${place.latitude},${place.longitude},${place.radiusMeters}`;
    if (framedPlace.current === id) return;
    framedPlace.current = id;
    map.fitBounds(areaBounds(place), { animate: false });
  }, [place, fix, map]);
  useEffect(() => {
    const onDrag = () => {
      dragged.current = true;
    };
    map.on("dragstart", onDrag);
    return () => {
      map.off("dragstart", onDrag);
    };
  }, [map]);
  useEffect(() => {
    if (active) setTimeout(() => map.invalidateSize(), 50);
  }, [active, map]);
  useEffect(() => {
    if (!fix) return;
    if (first.current) {
      first.current = false;
      // Near the assigned place (within ~3 km): show both the person and the whole area; farther away, just them.
      const near = place && map.distance([fix.latitude, fix.longitude], [place.latitude, place.longitude]) < 3_000;
      if (near) map.fitBounds(areaBounds(place).extend([fix.latitude, fix.longitude]), { animate: false, padding: [30, 30], maxZoom: 17 });
      else map.setView([fix.latitude, fix.longitude], 17, { animate: false });
    } else if (!dragged.current) {
      map.panTo([fix.latitude, fix.longitude], { animate: true });
    }
    // Only the first reading decides the framing; later ones just pan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fix, map]);
  return null;
}

/**
 * The live map on the My Page "today" card: the person's own position (kept up to date while the map is showing),
 * the accuracy of the reading, and, when it applies, the office and its allowed area.
 */
/**
 * `office` is drawn (geofence circle and marker). `focus` is the place to open the map on when there's no reading
 * yet; it defaults to `office` and is passed separately so employees the office isn't drawn for (WFH) still open
 * on their organization's area instead of the whole country.
 */
export default function LiveMap({
  office,
  homes = [],
  focus,
  active,
}: {
  office: Office | null;
  homes?: Office[];
  focus?: Office | null;
  active: boolean;
}) {
  const place = office ?? homes[0] ?? focus ?? null;
  const [fix, setFix] = useState<Fix | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // Watching the position only while the map is on screen: a phone shouldn't keep the GPS warm for a hidden face.
  useEffect(() => {
    if (!active || !navigator.geolocation) {
      if (active) setTimeout(() => setProblem("This browser can't share your location."), 0);
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setProblem(null);
        const next = { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy };
        setLiveFix(next);
        setFix(next);
      },
      (err) => {
        setProblem(
          err.code === 1
            ? "Allow location for this site to see where you are."
            : "Can't find your location yet. Turn on location services.",
        );
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active]);

  const center: [number, number] = fix ? [fix.latitude, fix.longitude] : place ? [place.latitude, place.longitude] : [20.5937, 78.9629];

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <MapContainer className="lm-map" center={center} zoom={fix || place ? 16 : 5} scrollWheelZoom={false} style={{ height: "100%", width: "100%" }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Follow fix={fix} active={active} place={place} />
        {office && (
          <>
            <Circle
              center={[office.latitude, office.longitude]}
              radius={office.radiusMeters}
              pathOptions={{ color: "#ef6c00", weight: 2, dashArray: "6 6", fillColor: "#ff8f2e", fillOpacity: 0.12 }}
            />
            <Marker position={[office.latitude, office.longitude]} icon={officeIcon} />
          </>
        )}
        {homes.map((h, i) => (
          <Fragment key={`${h.latitude},${h.longitude}`}>
            <Circle
              center={[h.latitude, h.longitude]}
              radius={h.radiusMeters}
              pathOptions={{ color: "#2563eb", weight: 2, dashArray: "6 6", fillColor: "#3b82f6", fillOpacity: 0.12 }}
            />
            <Marker position={[h.latitude, h.longitude]} icon={homeIcon} zIndexOffset={i} />
          </Fragment>
        ))}
        {fix && (
          <>
            <Circle center={[fix.latitude, fix.longitude]} radius={fix.accuracy} pathOptions={{ color: "#ef6c00", weight: 1, fillColor: "#ef6c00", fillOpacity: 0.12 }} />
            <Marker position={[fix.latitude, fix.longitude]} icon={meIcon} />
          </>
        )}
      </MapContainer>
      <span
        style={{
          position: "absolute", left: 10, bottom: 24, zIndex: 1000, display: "inline-flex", alignItems: "center", gap: 7, padding: "5px 12px", borderRadius: 999, fontSize: 12, fontWeight: 600,
          background: "rgba(255,255,255,0.92)", backdropFilter: "blur(6px)", boxShadow: "0 4px 12px rgba(26,21,18,0.18)", color: problem ? "#c94444" : "#1a1512",
        }}
      >
        <span className={fix && !problem ? "live" : undefined} aria-hidden style={{ width: 8, height: 8, borderRadius: 999, background: problem ? "#c94444" : fix ? "#2e7d5b" : "#a0938b" }} />
        {problem ?? (fix ? `Live Location · Accurate to ${Math.round(fix.accuracy)} m` : "Finding your location…")}
      </span>
    </div>
  );
}
