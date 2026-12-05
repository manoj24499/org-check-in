"use client";

import { useEffect, useRef, useState } from "react";
import { Circle, MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import { setLiveFix } from "@/lib/liveFix";
import "leaflet/dist/leaflet.css";

type Office = { latitude: number; longitude: number; radiusMeters: number };
type Fix = { latitude: number; longitude: number; accuracy: number };

// Plain HTML markers: Leaflet's default marker images break under the bundler.
const meIcon = L.divIcon({
  className: "",
  iconSize: [22, 22],
  iconAnchor: [11, 11],
  html: '<span style="display:block;width:22px;height:22px;border-radius:50%;background:#ef6c00;border:3px solid #fff;box-shadow:0 0 0 6px rgba(239,108,0,.25),0 2px 6px rgba(0,0,0,.35)"></span>',
});
const officeIcon = L.divIcon({
  className: "",
  iconSize: [20, 20],
  iconAnchor: [10, 10],
  html: '<span style="display:block;width:20px;height:20px;border-radius:5px;background:#1a1512;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)"></span>',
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
export default function LiveMap({ office, focus, active }: { office: Office | null; focus?: Office | null; active: boolean }) {
  const place = office ?? focus ?? null;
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
      <MapContainer center={center} zoom={fix || place ? 16 : 5} scrollWheelZoom={false} style={{ height: "100%", width: "100%" }}>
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
              pathOptions={{ color: "#ef6c00", weight: 1.5, dashArray: "5 5", fillOpacity: 0.07 }}
            />
            <Marker position={[office.latitude, office.longitude]} icon={officeIcon} />
          </>
        )}
        {fix && (
          <>
            <Circle center={[fix.latitude, fix.longitude]} radius={fix.accuracy} pathOptions={{ color: "#ef6c00", weight: 1, fillOpacity: 0.1 }} />
            <Marker position={[fix.latitude, fix.longitude]} icon={meIcon} />
          </>
        )}
      </MapContainer>
      <span
        style={{
          position: "absolute", left: 10, bottom: 22, zIndex: 1000, padding: "3px 10px", borderRadius: 999, fontSize: 12,
          background: "var(--mp-side)", border: "1px solid var(--mp-border)", color: problem ? "var(--mp-danger)" : "var(--mp-text)",
        }}
      >
        {problem ?? (fix ? `Live Location · Accurate to ${Math.round(fix.accuracy)} m` : "Finding your location…")}
      </span>
    </div>
  );
}
