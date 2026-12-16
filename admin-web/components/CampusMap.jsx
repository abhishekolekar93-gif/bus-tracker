'use client';

import React, { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';

const DEFAULT_CENTER = [12.9716, 77.5946];

/**
 * Reusable interactive Leaflet map for live fleet tracking, route preview, and stop picking.
 * Supports OpenStreetMap street tiles and Esri World Imagery satellite tiles without API keys.
 */
export default function CampusMap({
  buses = [],
  stops = [],
  selectedBusId = null,
  onSelectBus = null,
  pickerPosition = null,
  onPickLocation = null,
  center = null,
  zoom = 15,
  height = '100%',
  mapStyle = 'street',
  focusKey = null,
  zoomCommand = null,
  hideDefaultZoom = false,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const busLayerRef = useRef(null);
  const stopLayerRef = useRef(null);
  const pickerLayerRef = useRef(null);
  const leafletRef = useRef(null);
  const onPickRef = useRef(onPickLocation);
  const onSelectBusRef = useRef(onSelectBus);
  const [ready, setReady] = useState(false);

  onPickRef.current = onPickLocation;
  onSelectBusRef.current = onSelectBus;

  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      const L = (await import('leaflet')).default;
      if (cancelled || !containerRef.current || mapRef.current) return;

      leafletRef.current = L;

      const initialCenter = center || DEFAULT_CENTER;
      const map = L.map(containerRef.current, {
        center: initialCenter,
        zoom,
        zoomControl: !hideDefaultZoom,
      });

      busLayerRef.current = L.layerGroup().addTo(map);
      stopLayerRef.current = L.layerGroup().addTo(map);
      pickerLayerRef.current = L.layerGroup().addTo(map);

      map.on('click', (e) => {
        if (onPickRef.current) {
          onPickRef.current({
            lat: Number(e.latlng.lat.toFixed(6)),
            lng: Number(e.latlng.lng.toFixed(6)),
          });
        }
      });

      mapRef.current = map;
      setReady(true);

      // Ensure Leaflet recalculates size when rendered inside modals or flex layouts.
      if (typeof requestAnimationFrame !== 'undefined') {
        requestAnimationFrame(() => map.invalidateSize());
      }
      setTimeout(() => {
        map.invalidateSize();
      }, 150);
      setTimeout(() => {
        map.invalidateSize();
      }, 350);

      let resizeObserver = null;
      if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
        resizeObserver = new ResizeObserver(() => {
          map.invalidateSize();
        });
        resizeObserver.observe(containerRef.current);
      }
      map._campusResizeObserver = resizeObserver;
    }

    initMap();

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current._campusResizeObserver?.disconnect();
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Switch between street and satellite tile layers cleanly.
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!ready || !map || !L) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const tileUrl =
      mapStyle === 'satellite'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

    const attribution =
      mapStyle === 'satellite'
        ? 'Tiles &copy; Esri'
        : '&copy; OpenStreetMap contributors';

    tileLayerRef.current = L.tileLayer(tileUrl, {
      attribution,
      maxZoom: 19,
    }).addTo(map);
  }, [ready, mapStyle]);

  // Pan/zoom when explicitly requested via center + focusKey.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !center) return;
    map.invalidateSize();
    map.setView(center, zoom, { animate: true });
  }, [ready, focusKey]);

  // Handle imperative zoom/recenter commands from floating controls.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !zoomCommand) return;
    if (zoomCommand.type === 'in') map.zoomIn();
    else if (zoomCommand.type === 'out') map.zoomOut();
    else if (zoomCommand.type === 'invalidate') {
      setTimeout(() => map.invalidateSize(), 120);
    }
  }, [ready, zoomCommand]);

  // Render route stops and real road connecting polyline (via OSRM with straight-line fallback).
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    const layer = stopLayerRef.current;
    if (!ready || !map || !L || !layer) return;

    let cancelled = false;
    layer.clearLayers();

    const validStops = (stops || [])
      .filter((s) => Number.isFinite(Number(s.latitude)) && Number.isFinite(Number(s.longitude)))
      .sort((a, b) => (a.stop_order || 0) - (b.stop_order || 0));

    if (validStops.length === 0) return;

    const latLngs = validStops.map((s) => [Number(s.latitude), Number(s.longitude)]);

    validStops.forEach((stop) => {
      const icon = L.divIcon({
        className: 'campus-stop-marker',
        html: `<div style="width:24px;height:24px;border-radius:50%;background:#1d4ed8;color:#fff;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${stop.stop_order || '•'}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      L.marker([Number(stop.latitude), Number(stop.longitude)], { icon })
        .bindPopup(
          `<div style="font-size:12px;"><strong>Stop ${stop.stop_order}: ${stop.stop_name}</strong><br/>ETA: +${stop.estimated_arrival_minutes ?? 0} mins</div>`
        )
        .addTo(layer);
    });

    async function drawRoadPolyline() {
      if (latLngs.length < 2) return;
      try {
        const coordsParam = validStops
          .map((s) => `${Number(s.longitude)},${Number(s.latitude)}`)
          .join(';');
        const res = await fetch(
          `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson`
        );
        const json = await res.json();
        if (cancelled) return;

        if (json?.code === 'Ok' && json.routes?.[0]?.geometry?.coordinates) {
          const roadLatLngs = json.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
          L.polyline(roadLatLngs, {
            color: '#2563eb',
            weight: 4,
            opacity: 0.85,
          }).addTo(layer);
          return;
        }
      } catch {
        // Fallback to straight dashed line below
      }

      if (!cancelled) {
        L.polyline(latLngs, {
          color: '#2563eb',
          weight: 4,
          opacity: 0.75,
          dashArray: '8, 6',
        }).addTo(layer);
      }
    }

    drawRoadPolyline();

    // If no live buses or picker pin are overriding view, fit bounds to stops on initial load.
    if (buses.length === 0 && !pickerPosition && !center) {
      map.fitBounds(latLngs, { padding: [36, 36], maxZoom: 16 });
    }

    return () => {
      cancelled = true;
    };
  }, [ready, stops]);

  // Render live bus markers.
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    const layer = busLayerRef.current;
    if (!ready || !map || !L || !layer) return;

    layer.clearLayers();

    buses.forEach((bus) => {
      const lat = Number(bus.latitude);
      const lng = Number(bus.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const isSelected = bus.bus_id === selectedBusId;
      const ageSec = bus.updated_at
        ? (Date.now() - new Date(bus.updated_at).getTime()) / 1000
        : Infinity;
      const isStale = ageSec > 60;
      const dotColor = isStale ? '#F59E0B' : '#22C55E';
      const bg = isSelected ? '#1E3A8A' : '#101A2B';
      const border = isSelected ? '#3B82F6' : dotColor;
      const label = bus.bus_number || 'BUS';

      const icon = L.divIcon({
        className: 'campus-bus-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
          <div style="background:${bg};color:#F8FAFC;border:2px solid ${border};border-radius:999px;padding:4px 9px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.45);display:flex;align-items:center;gap:5px;">
            <span style="width:7px;height:7px;border-radius:50%;background:${dotColor};display:inline-block;"></span>
            <span>${label}</span>
          </div>
          <div style="margin-top:2px;background:rgba(11,18,32,0.9);color:#94A3B8;font-size:10px;padding:1px 6px;border-radius:4px;border:1px solid #263449;white-space:nowrap;">
            ${Math.round(bus.speed || 0)} km/h
          </div>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([lat, lng], { icon }).addTo(layer);
      marker.bindPopup(
        `<div style="font-size:12px;">
          <strong>${label}</strong> (${bus.plate_number || 'N/A'})<br/>
          Route: ${bus.route_name || 'Unassigned'}<br/>
          Speed: ${Math.round(bus.speed || 0)} km/h • Heading: ${Math.round(bus.heading || 0)}°<br/>
          Coords: ${lat.toFixed(6)}, ${lng.toFixed(6)}
        </div>`
      );
      marker.on('click', () => {
        if (onSelectBusRef.current) onSelectBusRef.current(bus);
      });
    });
  }, [ready, buses, selectedBusId]);

  // Render interactive stop-picker pin (when placing stops on /routes).
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    const layer = pickerLayerRef.current;
    if (!ready || !map || !L || !layer) return;

    layer.clearLayers();
    if (!pickerPosition) return;

    const lat = Number(pickerPosition.lat);
    const lng = Number(pickerPosition.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const icon = L.divIcon({
      className: 'campus-picker-marker',
      html: `<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;background:#ef4444;border:3px solid #fff;transform:rotate(-45deg);box-shadow:0 3px 10px rgba(0,0,0,0.4);"></div>`,
      iconSize: [22, 22],
      iconAnchor: [11, 22],
    });

    const marker = L.marker([lat, lng], { icon, draggable: !!onPickLocation }).addTo(layer);
    if (onPickLocation) {
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onPickRef.current?.({
          lat: Number(pos.lat.toFixed(6)),
          lng: Number(pos.lng.toFixed(6)),
        });
      });
    }
  }, [ready, pickerPosition]);

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        width: '100%',
        maxWidth: '100%',
        height: typeof height === 'number' ? `${height}px` : height,
        minHeight: typeof height === 'number' ? `${height}px` : undefined,
        overflow: 'hidden',
        boxSizing: 'border-box',
        isolation: 'isolate',
        zIndex: 1,
        cursor: onPickLocation ? 'crosshair' : 'grab',
      }}
    />
  );
}
