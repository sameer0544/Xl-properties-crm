"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useState } from "react";
import { MapContainer, Marker, Popup, TileLayer, Circle } from "react-leaflet";
import { createClient } from "@/lib/supabase/client";
import type { LiveLocation } from "@/lib/types";

const icon = L.divIcon({
  className: "",
  html: '<div style="width:16px;height:16px;border-radius:50%;background:#0f4c81;border:3px solid #fff;box-shadow:0 0 4px rgba(0,0,0,.4)"></div>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

export default function LiveMap({
  initial, names, center,
}: { initial: LiveLocation[]; names: Record<string, string>; center: [number, number] }) {
  const [locations, setLocations] = useState<Record<string, LiveLocation>>(
    Object.fromEntries(initial.map((l) => [l.user_id, l])),
  );

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel("live-locations")
      .on("postgres_changes", { event: "*", schema: "public", table: "staff_live_locations" }, (payload) => {
        setLocations((prev) => {
          const next = { ...prev };
          if (payload.eventType === "DELETE") {
            const old = payload.old as Partial<LiveLocation>;
            if (old.user_id) delete next[old.user_id];
          } else {
            const row = payload.new as LiveLocation;
            next[row.user_id] = row;
          }
          return next;
        });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  const list = Object.values(locations);
  const first = list[0];

  return (
    <MapContainer center={first ? [first.lat, first.lng] : center} zoom={12} className="map">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {list.map((l) => (
        <Marker key={l.user_id} position={[l.lat, l.lng]} icon={icon}>
          <Popup>
            <b>{names[l.user_id] ?? "Staff"}</b><br />
            Updated {new Date(l.recorded_at).toLocaleTimeString()}
            {l.accuracy_m ? <><br />±{Math.round(l.accuracy_m)} m</> : null}
          </Popup>
          {l.accuracy_m && l.accuracy_m > 30 ? <Circle center={[l.lat, l.lng]} radius={l.accuracy_m} /> : null}
        </Marker>
      ))}
    </MapContainer>
  );
}
