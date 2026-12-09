"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { VenueMapRow } from "@/lib/admin/venue-map-data";

const CITY_COLORS: Record<string, string> = {
  Rotterdam: "#5A0F1B",
  "Den Haag": "#D94F8B",
  Utrecht: "#C08A2E",
  Amsterdam: "#2F6F73",
  Eindhoven: "#6B4FA0",
};
const OTHER_COLOR = "#7A6A5F";
const colorOf = (city: string) => CITY_COLORS[city] ?? OTHER_COLOR;

const monthLabel = (key: string) =>
  new Intl.DateTimeFormat("nl-NL", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`));
const dateLabel = (iso: string) =>
  new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Amsterdam" })
    .format(new Date(iso))
    .replace(".", "");

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

type Hover = { id: string; x: number; y: number; w: number; h: number };

/** Every bar where a Sunday took place, on a map of the Netherlands, with a month slider to watch it grow. */
export function VenueGrowthMap({ venues, now }: { venues: VenueMapRow[]; now: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [hover, setHover] = useState<Hover | null>(null);

  const months = useMemo(() => {
    const first = venues.reduce((min, v) => (v.editions[0] && v.editions[0].month < min ? v.editions[0].month : min), now);
    return monthsBetween(first, now);
  }, [venues, now]);
  const [index, setIndex] = useState(months.length - 1);
  const [playing, setPlaying] = useState(false);
  const month = months[Math.min(index, months.length - 1)];

  // Bars and numbers as they stood at the end of the chosen month.
  const shown = useMemo(
    () =>
      venues
        .map((v) => {
          const past = v.editions.filter((e) => e.month <= month);
          return { venue: v, editions: past.length, guests: past.reduce((sum, e) => sum + e.guests, 0) };
        })
        .filter((s) => s.editions > 0),
    [venues, month],
  );
  const totals = {
    venues: shown.length,
    cities: new Set(shown.map((s) => s.venue.city)).size,
    editions: shown.reduce((sum, s) => sum + s.editions, 0),
    guests: shown.reduce((sum, s) => sum + s.guests, 0),
  };
  const byId = useMemo(() => new Map(venues.map((v) => [v.id, v])), [venues]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || venues.length === 0) return;
    const map = new maplibregl.Map({
      container,
      style: "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json",
      center: [5.3, 52.1],
      zoom: 6.6,
      attributionControl: { compact: true },
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("load", () => {
      map.addSource("venues", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "venue-dots",
        type: "circle",
        source: "venues",
        paint: {
          "circle-radius": ["+", 6, ["*", 3, ["min", ["get", "editions"], 5]]],
          "circle-color": ["case", ["get", "partner"], ["get", "color"], "#ffffff"],
          "circle-stroke-color": ["get", "color"],
          "circle-stroke-width": ["case", ["get", "partner"], 2, 3],
          "circle-opacity": 0.9,
        },
      });
      const bounds = new maplibregl.LngLatBounds();
      venues.forEach((v) => bounds.extend([v.lng, v.lat]));
      map.fitBounds(bounds, { padding: 60, maxZoom: 9, duration: 0 });
      map.on("mousemove", "venue-dots", (e) => {
        const id = e.features?.[0]?.properties?.id;
        map.getCanvas().style.cursor = "pointer";
        if (typeof id === "string") {
          const canvas = map.getCanvas();
          setHover({ id, x: e.point.x, y: e.point.y, w: canvas.clientWidth, h: canvas.clientHeight });
        }
      });
      map.on("mouseleave", "venue-dots", () => {
        map.getCanvas().style.cursor = "";
        setHover(null);
      });
      setLoaded(true);
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      setLoaded(false);
    };
  }, [venues]);

  useEffect(() => {
    const source = mapRef.current?.getSource("venues") as maplibregl.GeoJSONSource | undefined;
    if (!loaded || !source) return;
    source.setData({
      type: "FeatureCollection",
      features: shown.map((s) => ({
        type: "Feature" as const,
        properties: { id: s.venue.id, editions: s.editions, partner: s.venue.partner, color: colorOf(s.venue.city) },
        geometry: { type: "Point" as const, coordinates: [s.venue.lng, s.venue.lat] },
      })),
    });
  }, [shown, loaded]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setIndex((i) => {
        if (i >= months.length - 1) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, 900);
    return () => clearInterval(timer);
  }, [playing, months.length]);

  if (venues.length === 0) return <p className="text-sm text-wine/60">–</p>;

  const hovered = hover ? byId.get(hover.id) : null;
  const cities = [...new Set(venues.map((v) => v.city))];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Zaken", value: totals.venues },
          { label: "Steden", value: totals.cities },
          { label: "Edities", value: totals.editions },
          { label: "Gasten aan tafel", value: totals.guests },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-border-subtle bg-beige/60 p-4">
            <p className="text-xs font-medium text-wine/55">{s.label}</p>
            <p className="font-serif text-3xl leading-tight tabular-nums text-burgundy">{s.value.toLocaleString("nl-NL")}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border-subtle bg-beige/60 px-4 py-3">
        <button
          type="button"
          onClick={() => {
            if (!playing && index >= months.length - 1) setIndex(0);
            setPlaying((p) => !p);
          }}
          className="rounded-full border border-burgundy/30 bg-cream px-3 py-1.5 text-sm text-burgundy hover:bg-beige"
        >
          {playing ? "Pauze" : "Afspelen"}
        </button>
        <input
          type="range"
          min={0}
          max={months.length - 1}
          value={index}
          onChange={(e) => {
            setPlaying(false);
            setIndex(Number(e.target.value));
          }}
          className="min-w-40 flex-1 accent-burgundy"
          aria-label="Maand"
        />
        <span className="w-36 text-right text-sm font-semibold first-letter:uppercase text-wine">{monthLabel(month)}</span>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-border-subtle">
        <div ref={containerRef} className="h-[560px] w-full bg-[#f5f3ef]" />
        {hovered && hover ? (
          <div
            className="pointer-events-none absolute z-10 w-72 rounded-xl border border-border-subtle bg-cream p-4 text-sm shadow-lg"
            style={{
              left: Math.min(hover.x + 16, hover.w - 300),
              top: Math.max(8, Math.min(hover.y - 40, hover.h - 280)),
            }}
          >
            {hovered.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={hovered.imageUrl} alt="" className="mb-3 h-28 w-full rounded-lg object-cover" />
            ) : null}
            <p className="font-serif text-lg leading-tight text-burgundy">{hovered.name}</p>
            <p className="text-wine/65">{hovered.address ?? hovered.city}</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-wine">
              <dt className="text-wine/55">Partner</dt>
              <dd>{hovered.partner ? "Ja" : "Nee"}</dd>
              <dt className="text-wine/55">Edities</dt>
              <dd className="tabular-nums">{hovered.editions.length}</dd>
              <dt className="text-wine/55">Gasten</dt>
              <dd className="tabular-nums">{hovered.editions.reduce((sum, e) => sum + e.guests, 0)}</dd>
              <dt className="text-wine/55">Eerste</dt>
              <dd>{dateLabel(hovered.firstAt)}</dd>
              <dt className="text-wine/55">Laatste</dt>
              <dd>{dateLabel(hovered.lastAt)}</dd>
              <dt className="text-wine/55">Sterren</dt>
              <dd className="tabular-nums">{hovered.stars === null ? "–" : `${hovered.stars.toLocaleString("nl-NL")} / 5 (${hovered.rated})`}</dd>
              <dt className="text-wine/55">Leuke middag</dt>
              <dd className="tabular-nums">{hovered.moods === 0 ? "–" : `${hovered.happy} van ${hovered.moods}`}</dd>
              <dt className="text-wine/55">Contact</dt>
              <dd className="break-all">{[hovered.contactName, hovered.email].filter(Boolean).join(", ") || "–"}</dd>
            </dl>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-wine/70">
        {cities.map((c) => (
          <span key={c} className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full" style={{ background: colorOf(c) }} />
            {c}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border-2 border-wine/60 bg-white" />
          Geen partner meer
        </span>
      </div>
    </div>
  );
}
