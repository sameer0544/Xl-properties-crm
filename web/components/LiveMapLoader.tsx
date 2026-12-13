"use client";

import dynamic from "next/dynamic";

// Leaflet touches `window`, so render it on the client only.
const LiveMap = dynamic(() => import("./LiveMap"), { ssr: false, loading: () => <div className="map panel">Loading map…</div> });
export default LiveMap;
