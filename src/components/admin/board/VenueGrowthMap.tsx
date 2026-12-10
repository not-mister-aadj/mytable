"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { ProspectMapRow, VenueMapRow } from "@/lib/admin/venue-map-data";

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

type Hover = { kind: "venue" | "prospect"; id: string; x: number; y: number; w: number; h: number };

const NO = "#D0312D";
const NEW = "#1F9D55";
const openedLabel = (opened: string) =>
  opened.length === 4
    ? opened
    : new Intl.DateTimeFormat("nl-NL", { month: "short", year: "numeric", timeZone: "UTC" })
        .format(new Date(`${opened}-15T12:00:00Z`))
        .replace(".", "");
const WINE_LABEL: Record<string, string> = { goed: "Goed", basis: "Basis", onbekend: "Onbekend", geen: "Geen" };
const STATUS_LABEL: Record<string, string> = {
  new: "Nog niet gemaild",
  contacted: "Gemaild",
  interested: "Geïnteresseerd",
  not_interested: "Nee gezegd",
};

/** Every bar where a Sunday took place, on a map of the Netherlands, with a month slider to watch it grow.
 * Outreach bars that could host one are drawn as rings, by how good their wine list is. */
export function VenueGrowthMap({ venues, prospects, now }: { venues: VenueMapRow[]; prospects: ProspectMapRow[]; now: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [hover, setHover] = useState<Hover | null>(null);
  // A clicked bar stays open so its links can be clicked; a click elsewhere on the map closes it.
  const [pinned, setPinned] = useState<Hover | null>(null);
  const pinnedRef = useRef<Hover | null>(null);
  useEffect(() => {
    pinnedRef.current = pinned;
  }, [pinned]);
  const [showProspects, setShowProspects] = useState(true);
  const [onlyNew, setOnlyNew] = useState(false);
  const [kinds, setKinds] = useState<Set<ProspectMapRow["kind"]>>(new Set(["wijnbar", "bistro", "restaurant"]));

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
        .filter((s) => s.editions > 0 || (s.venue.nextAt !== null && month === months[months.length - 1])),
    [venues, month, months],
  );
  const totals = useMemo(() => {
    const customers = new Set<string>();
    let extra = 0;
    for (const s of shown) {
      for (const e of s.venue.editions) {
        if (e.month > month) continue;
        e.customers.forEach((c) => customers.add(c));
        extra += e.extra;
      }
    }
    const held = shown.filter((s) => s.editions > 0);
    return {
      venues: held.length,
      cities: new Set(held.map((s) => s.venue.city)).size,
      editions: shown.reduce((sum, s) => sum + s.editions, 0),
      guests: shown.reduce((sum, s) => sum + s.guests, 0),
      unique: customers.size + extra,
    };
  }, [shown, month]);
  const byId = useMemo(() => new Map(venues.map((v) => [v.id, v])), [venues]);
  // A prospect at the same spot as one of our bars is that bar: leave it out.
  const openProspects = useMemo(
    () => prospects.filter((p) => !venues.some((v) => Math.hypot((v.lat - p.lat) * 111_000, (v.lng - p.lng) * 69_000) < 40)),
    [prospects, venues],
  );
  const prospectById = useMemo(() => new Map(openProspects.map((p) => [p.id, p])), [openProspects]);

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
      const FONT = ["Montserrat SemiBold", "Open Sans Bold", "Noto Sans Regular"];
      map.addSource("venues", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        cluster: true,
        clusterRadius: 30,
        clusterMaxZoom: 14,
        clusterProperties: {
          color: [["coalesce", ["accumulated"], ["get", "color"]], ["get", "color"]],
        },
      });
      map.addSource("cities", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addSource("prospects", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "prospect-new",
        type: "circle",
        source: "prospects",
        filter: ["get", "isNew"],
        paint: {
          "circle-radius": 11,
          "circle-color": NEW,
          "circle-opacity": 0.18,
          "circle-stroke-color": NEW,
          "circle-stroke-width": 1.5,
        },
      });
      map.addLayer({
        id: "prospect-new-label",
        type: "symbol",
        source: "prospects",
        filter: ["get", "isNew"],
        minzoom: 11.5,
        layout: {
          "text-field": "nieuw",
          "text-font": FONT,
          "text-size": 10,
          "text-anchor": "left",
          "text-offset": [1.2, 0],
          "text-allow-overlap": true,
        },
        paint: { "text-color": NEW, "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
      });
      map.addLayer({
        id: "prospect-rings",
        type: "circle",
        source: "prospects",
        filter: ["!", ["get", "no"]],
        paint: {
          "circle-radius": ["match", ["get", "wine"], "goed", 6, "basis", 4.5, 4],
          "circle-color": "#ffffff",
          "circle-opacity": ["match", ["get", "wine"], "onbekend", 0, 0.85],
          "circle-stroke-color": ["match", ["get", "wine"], "onbekend", "#9A8B84", ["get", "color"]],
          "circle-stroke-width": ["match", ["get", "wine"], "goed", 2.5, 1.25],
          "circle-stroke-opacity": ["match", ["get", "wine"], "goed", 1, 0.75],
        },
      });
      map.addLayer({
        id: "prospect-kind",
        type: "circle",
        source: "prospects",
        filter: ["all", ["!", ["get", "no"]], ["!=", ["get", "kind"], "restaurant"]],
        paint: {
          "circle-radius": ["match", ["get", "kind"], "wijnbar", ["match", ["get", "wine"], "goed", 3.5, 2.75], 1.5],
          "circle-color": ["match", ["get", "wine"], "onbekend", "#9A8B84", ["get", "color"]],
        },
      });
      map.addLayer({
        id: "prospect-no",
        type: "symbol",
        source: "prospects",
        filter: ["get", "no"],
        layout: { "text-field": "×", "text-font": FONT, "text-size": 20, "text-allow-overlap": true, "text-ignore-placement": true },
        paint: { "text-color": NO, "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
      });
      map.addLayer({
        id: "venue-clusters",
        type: "circle",
        source: "venues",
        filter: ["has", "point_count"],
        paint: {
          "circle-radius": ["+", 12, ["*", 3, ["min", ["get", "point_count"], 6]]],
          "circle-color": ["get", "color"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
          "circle-opacity": 0.92,
        },
      });
      map.addLayer({
        id: "venue-cluster-count",
        type: "symbol",
        source: "venues",
        filter: ["has", "point_count"],
        layout: { "text-field": ["get", "point_count"], "text-font": FONT, "text-size": 14, "text-allow-overlap": true },
        paint: { "text-color": "#ffffff" },
      });
      map.addLayer({
        id: "venue-dots",
        type: "circle",
        source: "venues",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-radius": ["+", 6, ["*", 3, ["min", ["get", "editions"], 5]]],
          "circle-color": ["case", ["any", ["get", "planned"], ["get", "partner"]], ["get", "color"], "#ffffff"],
          "circle-stroke-color": ["get", "color"],
          "circle-stroke-width": ["case", ["any", ["get", "planned"], ["get", "partner"]], 2, 3],
          "circle-opacity": ["case", ["get", "planned"], 0.3, 0.9],
        },
      });
      map.addLayer({
        id: "city-labels",
        type: "symbol",
        source: "cities",
        maxzoom: 11,
        layout: {
          "text-field": ["get", "city"],
          "text-font": FONT,
          "text-size": 13,
          "text-anchor": "bottom",
          "text-offset": [0, -2.2],
          "text-allow-overlap": true,
        },
        paint: { "text-color": ["get", "color"], "text-halo-color": "#ffffff", "text-halo-width": 2 },
      });
      map.on("click", "venue-clusters", async (e) => {
        const feature = e.features?.[0];
        const clusterId = feature?.properties?.cluster_id;
        if (!feature || typeof clusterId !== "number" || feature.geometry.type !== "Point") return;
        const source = map.getSource("venues") as maplibregl.GeoJSONSource;
        const zoom = await source.getClusterExpansionZoom(clusterId);
        map.easeTo({ center: feature.geometry.coordinates as [number, number], zoom: Math.max(zoom + 1, map.getZoom() + 1.5) });
      });
      map.on("mouseenter", "venue-clusters", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "venue-clusters", () => {
        map.getCanvas().style.cursor = "";
      });
      const bounds = new maplibregl.LngLatBounds();
      venues.forEach((v) => bounds.extend([v.lng, v.lat]));
      map.fitBounds(bounds, { padding: 70, maxZoom: 12, duration: 0 });
      map.on("mousemove", "venue-dots", (e) => {
        const id = e.features?.[0]?.properties?.id;
        map.getCanvas().style.cursor = "pointer";
        if (typeof id === "string") {
          const canvas = map.getCanvas();
          setHover({ kind: "venue", id, x: e.point.x, y: e.point.y, w: canvas.clientWidth, h: canvas.clientHeight });
        }
      });
      map.on("mouseleave", "venue-dots", () => {
        map.getCanvas().style.cursor = "";
        setHover(null);
      });
      const pin = (kind: Hover["kind"]) => (e: maplibregl.MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id;
        if (typeof id !== "string") return;
        e.originalEvent.stopPropagation();
        const canvas = map.getCanvas();
        setPinned({ kind, id, x: e.point.x, y: e.point.y, w: canvas.clientWidth, h: canvas.clientHeight });
      };
      map.on("click", "venue-dots", pin("venue"));
      map.on("click", (e) => {
        const hit = map.queryRenderedFeatures(e.point, {
          layers: ["venue-dots", "venue-clusters", "prospect-new", "prospect-rings", "prospect-kind", "prospect-no"],
        });
        if (hit.length === 0) setPinned(null);
      });
      for (const layer of ["prospect-new", "prospect-rings", "prospect-kind", "prospect-no"]) {
        map.on("mousemove", layer, (e) => {
          const id = e.features?.[0]?.properties?.id;
          map.getCanvas().style.cursor = "pointer";
          if (typeof id === "string") {
            const canvas = map.getCanvas();
            setHover({ kind: "prospect", id, x: e.point.x, y: e.point.y, w: canvas.clientWidth, h: canvas.clientHeight });
          }
        });
        map.on("mouseleave", layer, () => {
          map.getCanvas().style.cursor = "";
          setHover(null);
        });
        map.on("click", layer, pin("prospect"));
      }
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
    const map = mapRef.current;
    const source = map?.getSource("prospects") as maplibregl.GeoJSONSource | undefined;
    if (!loaded || !map || !source) return;
    source.setData({
      type: "FeatureCollection",
      features: openProspects.filter((p) => kinds.has(p.kind) && (!onlyNew || p.isNew)).map((p) => ({
        type: "Feature" as const,
        properties: { id: p.id, wine: p.wineList, kind: p.kind, isNew: p.isNew, no: p.status === "not_interested", color: colorOf(p.city) },
        geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
      })),
    });
    for (const layer of ["prospect-new", "prospect-new-label", "prospect-rings", "prospect-kind", "prospect-no"]) map.setLayoutProperty(layer, "visibility", showProspects ? "visible" : "none");
  }, [openProspects, showProspects, kinds, onlyNew, loaded]);

  useEffect(() => {
    const source = mapRef.current?.getSource("venues") as maplibregl.GeoJSONSource | undefined;
    const citySource = mapRef.current?.getSource("cities") as maplibregl.GeoJSONSource | undefined;
    if (!loaded || !source || !citySource) return;
    const byCity = new Map<string, { lng: number; lat: number; n: number }>();
    for (const s of shown) {
      const c = byCity.get(s.venue.city) ?? { lng: 0, lat: 0, n: 0 };
      byCity.set(s.venue.city, { lng: c.lng + s.venue.lng, lat: c.lat + s.venue.lat, n: c.n + 1 });
    }
    citySource.setData({
      type: "FeatureCollection",
      features: [...byCity].map(([city, c]) => ({
        type: "Feature" as const,
        properties: { city, color: colorOf(city) },
        geometry: { type: "Point" as const, coordinates: [c.lng / c.n, c.lat / c.n] },
      })),
    });
    source.setData({
      type: "FeatureCollection",
      features: shown.map((s) => ({
        type: "Feature" as const,
        properties: {
          id: s.venue.id,
          editions: s.editions,
          partner: s.venue.partner,
          planned: s.editions === 0,
          color: colorOf(s.venue.city),
        },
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

  const shownCard = pinned ?? hover;
  const hovered = shownCard?.kind === "venue" ? byId.get(shownCard.id) : null;
  const hoveredProspect = shownCard?.kind === "prospect" ? prospectById.get(shownCard.id) : null;
  // Below the middle the card opens upwards, so it never runs off the bottom of the map.
  const cardY = (c: Hover) => (c.y > c.h / 2 ? { bottom: Math.max(8, c.h - c.y - 40) } : { top: Math.max(8, c.y - 40) });
  const cardClass = `absolute z-10 max-h-[540px] overflow-y-auto rounded-xl border bg-cream p-4 text-sm shadow-lg ${
    pinned ? "pointer-events-auto border-burgundy/40" : "pointer-events-none border-border-subtle"
  }`;
  const mapsLink = (name: string, address: string | null, city: string, url: string | null) =>
    url ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${address ?? city}`)}`;
  const links = (website: string | null, maps: string) => (
    <div className="mt-3 flex flex-wrap gap-2">
      {website ? (
        <a href={website} target="_blank" rel="noopener noreferrer" className="rounded-full border border-burgundy/30 px-3 py-1 text-burgundy hover:bg-beige">
          Website
        </a>
      ) : null}
      <a href={maps} target="_blank" rel="noopener noreferrer" className="rounded-full border border-burgundy/30 px-3 py-1 text-burgundy hover:bg-beige">
        Google Maps
      </a>
    </div>
  );
  const closeButton = pinned ? (
    <button
      type="button"
      onClick={() => setPinned(null)}
      aria-label="Sluiten"
      className="absolute right-2 top-1 text-lg leading-none text-wine/50 hover:text-wine"
    >
      ×
    </button>
  ) : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Zaken", value: totals.venues },
          { label: "Steden", value: totals.cities },
          { label: "Edities", value: totals.editions },
          { label: "Gasten", value: totals.guests },
          { label: "Unieke gasten", value: totals.unique },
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
        {hovered && shownCard ? (
          <div
            className={`${cardClass} w-72`}
            style={{ left: Math.min(shownCard.x + 16, shownCard.w - 300), ...cardY(shownCard) }}
          >
            {closeButton}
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
              <dt className="text-wine/55">Unieke gasten</dt>
              <dd className="tabular-nums">
                {new Set(hovered.editions.flatMap((e) => e.customers)).size +
                  hovered.editions.reduce((sum, e) => sum + e.extra, 0)}
              </dd>
              <dt className="text-wine/55">Eerste</dt>
              <dd>{hovered.firstAt ? dateLabel(hovered.firstAt) : "–"}</dd>
              <dt className="text-wine/55">Laatste</dt>
              <dd>{hovered.lastAt ? dateLabel(hovered.lastAt) : "–"}</dd>
              <dt className="text-wine/55">Gepland</dt>
              <dd>{hovered.nextAt ? dateLabel(hovered.nextAt) : "–"}</dd>
              <dt className="text-wine/55">Sterren</dt>
              <dd className="tabular-nums">{hovered.stars === null ? "–" : `${hovered.stars.toLocaleString("nl-NL")} / 5 (${hovered.rated})`}</dd>
              <dt className="text-wine/55">Leuke middag</dt>
              <dd className="tabular-nums">{hovered.moods === 0 ? "–" : `${hovered.happy} van ${hovered.moods}`}</dd>
              <dt className="text-wine/55">Contact</dt>
              <dd className="break-all">{[hovered.contactName, hovered.email].filter(Boolean).join(", ") || "–"}</dd>
            </dl>
            {links(hovered.website, mapsLink(hovered.name, hovered.address, hovered.city, hovered.mapsUrl))}
          </div>
        ) : null}
        {hoveredProspect && shownCard ? (
          <div
            className={`${cardClass} w-64`}
            style={{ left: Math.min(shownCard.x + 16, shownCard.w - 270), ...cardY(shownCard) }}
          >
            {closeButton}
            <p className="font-serif text-lg leading-tight text-burgundy">{hoveredProspect.name}</p>
            <p className="text-wine/65">{hoveredProspect.address?.replace(/,\s*Nederland$/, "") ?? hoveredProspect.city}</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-wine">
              <dt className="text-wine/55">Soort</dt>
              <dd className={hoveredProspect.kind === "wijnbar" ? "font-semibold" : ""}>{hoveredProspect.category ?? "–"}</dd>
              {hoveredProspect.opened ? (
                <>
                  <dt className="text-wine/55">Geopend</dt>
                  <dd className={hoveredProspect.isNew ? "font-semibold text-[#1F9D55]" : ""}>{openedLabel(hoveredProspect.opened)}</dd>
                </>
              ) : null}
              <dt className="text-wine/55">Status</dt>
              <dd className={hoveredProspect.status === "not_interested" ? "font-semibold text-[#D0312D]" : ""}>
                {STATUS_LABEL[hoveredProspect.status] ?? hoveredProspect.status}
              </dd>
              <dt className="text-wine/55">Wijnkaart</dt>
              <dd>{WINE_LABEL[hoveredProspect.wineList] ?? hoveredProspect.wineList}</dd>
              {hoveredProspect.wineListNote ? (
                <>
                  <dt className="text-wine/55" />
                  <dd className="text-wine/70">{hoveredProspect.wineListNote}</dd>
                </>
              ) : null}
              <dt className="text-wine/55">Google</dt>
              <dd className="tabular-nums">
                {hoveredProspect.rating ? `${hoveredProspect.rating.replace(".", ",")} (${hoveredProspect.reviews ?? 0})` : "–"}
              </dd>
            </dl>
            {links(hoveredProspect.website, mapsLink(hoveredProspect.name, hoveredProspect.address, hoveredProspect.city, hoveredProspect.mapsUrl))}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-wine/70">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border-2 border-wine/60 bg-white" />
          Geen partner meer
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border-2 border-wine/70 bg-wine/25" />
          Gepland
        </span>
        <label className="ml-auto flex cursor-pointer items-center gap-1.5 font-semibold text-wine">
          <input type="checkbox" checked={showProspects} onChange={(e) => setShowProspects(e.target.checked)} className="accent-burgundy" />
          Potentie ({openProspects.length})
        </label>
        {showProspects ? (
          <>
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full border-[2.5px] border-wine bg-white" />
              Goede wijnkaart
            </span>
            <button
              type="button"
              onClick={() => setOnlyNew((v) => !v)}
              className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 ${onlyNew ? "border-[#1F9D55] bg-[#1F9D55]/10 text-[#1F9D55]" : "border-wine/40 bg-cream text-wine"}`}
            >
              <span className="h-3 w-3 rounded-full border-[1.5px] border-[#1F9D55] bg-[#1F9D55]/20" />
              {onlyNew ? "Alleen nieuw" : "Nieuw geopend"} ({openProspects.filter((p) => p.isNew).length})
            </button>
            <span className="flex items-center gap-1.5">
              {(
                [
                  ["wijnbar", "Wijnbar", "h-1.5 w-1.5"],
                  ["bistro", "Bistro / bar", "h-[3px] w-[3px]"],
                  ["restaurant", "Restaurant", ""],
                ] as const
              ).map(([kind, label, dot]) => {
                const on = kinds.has(kind);
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() =>
                      setKinds((prev) => {
                        const next = new Set(prev);
                        if (next.has(kind)) next.delete(kind);
                        else next.add(kind);
                        return next;
                      })
                    }
                    className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 ${on ? "border-wine/40 bg-cream text-wine" : "border-wine/15 text-wine/40"}`}
                  >
                    <span className="flex h-3 w-3 items-center justify-center rounded-full border-2 border-wine bg-white">
                      {dot ? <span className={`${dot} rounded-full bg-wine`} /> : null}
                    </span>
                    {label} ({openProspects.filter((p) => p.kind === kind).length})
                  </button>
                );
              })}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border border-wine/70 bg-white" />
              Basis
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border border-[#9A8B84]" />
              Wijnkaart onbekend
            </span>
            <span className="flex items-center gap-1.5">
              <span className="text-base font-bold leading-none text-[#D0312D]">×</span>
              Nee gezegd
            </span>
          </>
        ) : null}
      </div>
    </div>
  );
}
