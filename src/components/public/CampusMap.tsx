import React, { useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map,
  Pin,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import { MapPin, Navigation } from 'lucide-react';

interface CampusMapProps {
  schoolName: string;
  address: string;
  lat: number;
  lng: number;
  quotaExceeded: boolean;
}

function CampusMarker({
  schoolName,
  address,
  lat,
  lng,
}: {
  schoolName: string;
  address: string;
  lat: number;
  lng: number;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(true);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat, lng }}
        title={schoolName}
        onClick={() => setOpen(true)}
      >
        <Pin background="#0f2347" borderColor="#c6922c" glyphColor="#ffffff" />
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)}>
          <div className="max-w-xs p-1 text-slate-900">
            <div className="text-xs font-bold text-[#0f2347]">{schoolName}</div>
            <div className="mt-0.5 text-[11px] leading-snug text-slate-600">{address}</div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

export function CampusMap({
  schoolName,
  address,
  lat,
  lng,
  quotaExceeded,
}: CampusMapProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const validLat = Number.isFinite(lat) ? lat : 28.6139;
  const validLng = Number.isFinite(lng) ? lng : 77.209;

  if (!apiKey || quotaExceeded) {
    return (
      <div className="flex h-[340px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-6 text-center dark:border-slate-800 dark:bg-slate-900">
        <MapPin className="h-8 w-8 text-[#0f2347] dark:text-[#c6922c]" />
        <h4 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">{schoolName}</h4>
        <p className="mt-1 max-w-sm text-xs text-slate-600 dark:text-slate-400">
          {address || 'Campus address configurable in School Administration Settings.'}
        </p>
        <p className="mt-2 font-mono text-[11px] text-slate-500">
          Coordinates: {validLat.toFixed(4)}, {validLng.toFixed(4)}
        </p>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${validLat},${validLng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0f2347] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1a3668]"
        >
          <Navigation className="h-3.5 w-3.5" />
          Open Directions
        </a>
      </div>
    );
  }

  return (
    <div className="h-[340px] w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
      <APIProvider apiKey={apiKey}>
        <Map
          defaultCenter={{ lat: validLat, lng: validLng }}
          defaultZoom={15}
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          gestureHandling="cooperative"
          className="h-full w-full"
        >
          <CampusMarker
            schoolName={schoolName}
            address={address}
            lat={validLat}
            lng={validLng}
          />
        </Map>
      </APIProvider>
    </div>
  );
}
