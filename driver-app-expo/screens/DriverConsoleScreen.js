import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  Modal,
  FlatList,
  AppState,
} from 'react-native';
import * as Location from 'expo-location';
import api, { API_BASE_URL } from '../lib/api';
import { createSpeedTracker } from '../lib/speed';

export default function DriverConsoleScreen({ profile, driver, onLogout }) {
  const [buses, setBuses] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [selectedBusId, setSelectedBusId] = useState('');
  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [assignedBusId, setAssignedBusId] = useState('');
  const [activeTrip, setActiveTrip] = useState(null);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [pickerModal, setPickerModal] = useState(null); // 'bus' | 'route' | null
  const [useSimulation, setUseSimulation] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [geofenceStatus, setGeofenceStatus] = useState(null);
  const [currentStopOrder, setCurrentStopOrder] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [telemetry, setTelemetry] = useState({
    latitude: null,
    longitude: null,
    accuracy: null,
    speed: 0,
    heading: 0,
    lastPing: null,
    pingCount: 0,
  });

  const locationSubRef = useRef(null);
  const simIntervalRef = useRef(null);
  const stepIndexRef = useRef(0);
  const speedTrackerRef = useRef(createSpeedTracker({ alpha: 0.4 }));
  const activeTripRef = useRef(null);
  const routesRef = useRef([]);
  const useSimulationRef = useRef(false);

  activeTripRef.current = activeTrip;
  routesRef.current = routes;
  useSimulationRef.current = useSimulation;

  useEffect(() => {
    loadDriverData();
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (
        nextState === 'active' &&
        activeTripRef.current &&
        !useSimulationRef.current
      ) {
        startGpsTracking(
          activeTripRef.current,
          routesRef.current,
          false
        );
      }
    });
    return () => {
      appStateSub?.remove();
      stopGpsTracking();
    };
  }, []);

  const loadDriverData = async () => {
    try {
      setLoadingData(true);
      setLoadError('');
      const [busRes, routeRes, myCurrentRes] = await Promise.all([
        api.get('/buses'),
        api.get('/routes'),
        api.get('/trips/my-current').catch(() => ({ data: { data: null } })),
      ]);

      const busList = busRes.data?.data || [];
      const routeList = routeRes.data?.data || [];
      const myCurrent = myCurrentRes.data?.data || {};
      const existing = myCurrent.active_trip || null;
      const assignment = myCurrent.assignment || null;

      setBuses(busList);
      setRoutes(routeList);
      setAssignedBusId(assignment?.bus?.id || '');

      const preferredBusId =
        existing?.bus?.id || assignment?.bus?.id || busList[0]?.id || '';
      const preferredRouteId =
        existing?.route?.id || assignment?.route?.id || routeList[0]?.id || '';

      if (preferredBusId) setSelectedBusId(preferredBusId);
      if (preferredRouteId) setSelectedRouteId(preferredRouteId);

      if (existing) {
        setActiveTrip(existing);
        setCurrentStopOrder(Number(existing.current_stop_order || 0));
        startGpsTracking(existing, routeList, useSimulation);
      } else {
        setCurrentStopOrder(0);
      }
    } catch (err) {
      setLoadError(
        `Cannot reach backend (${API_BASE_URL}). Make sure backend is running and .env has your laptop LAN IP.`
      );
      console.error('Failed to load driver console data:', err.message);
    } finally {
      setLoadingData(false);
    }
  };

  const transmitLocation = async (
    tripId,
    busId,
    lat,
    lng,
    speed,
    heading,
    accuracy = null,
    recordedAt = new Date().toISOString()
  ) => {
    try {
      const res = await api.post('/location/update', {
        trip_id: tripId,
        bus_id: busId,
        latitude: lat,
        longitude: lng,
        speed: speed || 0,
        heading: heading || 0,
        recorded_at: recordedAt,
      });

      const payload = res.data || {};
      setGeofenceStatus({
        inside: payload.inside_geofence !== false,
        shared: payload.shared !== false,
        distanceKm: payload.distance_km ?? 0,
        maxRadiusKm: payload.max_radius_km ?? 60,
        message: payload.message || '',
      });

      if (typeof payload.current_stop_order === 'number') {
        setCurrentStopOrder((prev) =>
          Math.max(prev, payload.current_stop_order)
        );
      }

      // If admin reassigned this bus to a different route, sync routes & active trip
      const currentTrip = activeTripRef.current;
      if (
        payload.route_id &&
        currentTrip &&
        payload.route_id !== (currentTrip.route_id || currentTrip.route?.id)
      ) {
        setActiveTrip((prev) => (prev ? { ...prev, route_id: payload.route_id } : prev));
        api.get('/routes').then((r) => {
          if (r.data?.data) setRoutes(r.data.data);
        }).catch(() => {});
      }

      setGpsError('');
      setTelemetry((prev) => ({
        latitude: lat,
        longitude: lng,
        accuracy,
        speed: speed || 0,
        heading: heading || 0,
        lastPing: new Date(),
        pingCount: payload.shared === false ? prev.pingCount : prev.pingCount + 1,
      }));
    } catch (err) {
      console.warn('GPS ping failed:', err.message);
      setGpsError(`Backend ping failed: ${err.message}`);
    }
  };

  const stopGpsTracking = () => {
    if (locationSubRef.current) {
      locationSubRef.current.remove();
      locationSubRef.current = null;
    }
    if (simIntervalRef.current) {
      clearInterval(simIntervalRef.current);
      simIntervalRef.current = null;
    }
    speedTrackerRef.current.reset();
  };

  const startGpsTracking = async (
    trip,
    availableRoutes = routes,
    forceSimulation = useSimulation
  ) => {
    stopGpsTracking();
    setGpsError('');

    const targetBusId = trip.bus_id || trip.bus?.id || selectedBusId;
    const targetRoute = availableRoutes.find(
      (r) => r.id === (trip.route_id || trip.route?.id || selectedRouteId)
    );
    const stops = targetRoute?.bus_stops || [];

    if (forceSimulation && stops.length > 0) {
      stepIndexRef.current = 0;
      const sendSimStep = () => {
        const currentStop = stops[stepIndexRef.current % stops.length];
        const jitterLat =
          Number(currentStop.latitude) + (Math.random() - 0.5) * 0.0008;
        const jitterLng =
          Number(currentStop.longitude) + (Math.random() - 0.5) * 0.0008;
        const simulatedSpeed = Math.floor(25 + Math.random() * 20);
        const simulatedHeading = Math.floor(Math.random() * 360);

        transmitLocation(
          trip.id,
          targetBusId,
          jitterLat,
          jitterLng,
          simulatedSpeed,
          simulatedHeading,
          null
        );
        stepIndexRef.current += 1;
      };
      sendSimStep();
      simIntervalRef.current = setInterval(sendSimStep, 4000);
      return;
    }

    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setGpsError(
          'Location permission denied. Enable GPS permission in phone settings or switch to Indoor Simulator.'
        );
        return;
      }

      locationSubRef.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: 4000,
          distanceInterval: 0,
        },
        (position) => {
          const { latitude, longitude, heading, accuracy } = position.coords;
          const { speedKmh } = speedTrackerRef.current.update(position);
          const fixTime = new Date(
            typeof position.timestamp === 'number' ? position.timestamp : Date.now()
          ).toISOString();
          transmitLocation(
            trip.id,
            targetBusId,
            latitude,
            longitude,
            speedKmh,
            heading || 0,
            accuracy,
            fixTime
          );
        }
      );
    } catch (err) {
      setGpsError(err.message || 'Unable to start device GPS.');
    }
  };

  const handleStartTrip = async () => {
    if (!selectedBusId || !selectedRouteId) {
      Alert.alert('Missing Selection', 'Please select both a bus and a route.');
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await api.post('/trips/start', {
        bus_id: selectedBusId,
        route_id: selectedRouteId,
      });

      const newTrip = res.data?.data;
      if (!newTrip) throw new Error('Failed to create active trip.');

      setActiveTrip(newTrip);
      setCurrentStopOrder(Number(newTrip.current_stop_order || 0));
      await startGpsTracking(newTrip, routes, useSimulation);
    } catch (err) {
      Alert.alert(
        'Start Trip Failed',
        err.response?.data?.message || err.message || 'Failed to start trip.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEndTrip = () => {
    Alert.alert(
      'End Trip',
      'Are you sure you want to end this trip and stop GPS broadcasting?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End Trip',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsSubmitting(true);
              stopGpsTracking();
              await api.post('/trips/end', { trip_id: activeTrip.id });
              setActiveTrip(null);
              setCurrentStopOrder(0);
              setTelemetry({
                latitude: null,
                longitude: null,
                accuracy: null,
                speed: 0,
                heading: 0,
                lastPing: null,
                pingCount: 0,
              });
              Alert.alert('Trip Completed', 'Bus status set to standby.');
              loadDriverData();
            } catch (err) {
              Alert.alert(
                'Error',
                err.response?.data?.message || err.message || 'Failed to end trip.'
              );
            } finally {
              setIsSubmitting(false);
            }
          },
        },
      ]
    );
  };

  const currentRoute = routes.find(
    (r) =>
      r.id === (activeTrip?.route_id || activeTrip?.route?.id || selectedRouteId)
  );
  const currentBus = buses.find(
    (b) => b.id === (activeTrip?.bus_id || activeTrip?.bus?.id || selectedBusId)
  );

  if (loadingData) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#10b981" />
        <Text style={styles.loadingText}>Loading Driver Console...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.bgGlowTop} pointerEvents="none" />
      <View style={styles.bgGlowBottom} pointerEvents="none" />
      {/* Top Bar */}
      <View style={styles.topBar}>
        <View style={styles.driverInfo}>
          <View
            style={[
              styles.avatarBadge,
              { backgroundColor: activeTrip ? '#10b981' : '#3b82f6' },
            ]}
          >
            <Text style={styles.avatarText}>BUS</Text>
          </View>
          <View>
            <Text style={styles.driverName}>
              {profile?.full_name || 'Driver'}
            </Text>
            <Text style={styles.driverStatus}>
              {activeTrip ? 'Shift Active • Live On Route' : 'Ready on Standby'}
            </Text>
          </View>
        </View>

        <TouchableOpacity style={styles.exitBtn} onPress={onLogout}>
          <Text style={styles.exitBtnText}>Exit</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollBody}
        showsVerticalScrollIndicator={false}
      >
        {loadError ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorCardText}>{loadError}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={loadDriverData}>
              <Text style={styles.retryBtnText}>Retry Connection</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {activeTrip ? (
          <>
            {/* Active Trip Banner */}
            <View style={styles.activeBanner}>
              <View>
                <Text style={styles.activeTag}>● TRIP IN PROGRESS</Text>
                <Text style={styles.activeBusTitle}>
                  {currentBus?.bus_number || 'College Bus'}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.pingLabel}>TELEMETRY PINGS</Text>
                <Text style={styles.pingCount}>#{telemetry.pingCount}</Text>
              </View>
            </View>

            {geofenceStatus ? (
              <View
                style={[
                  styles.geofencePill,
                  geofenceStatus.inside
                    ? styles.geofenceInside
                    : styles.geofenceOutside,
                ]}
              >
                <Text
                  style={[
                    styles.geofenceText,
                    { color: geofenceStatus.inside ? '#34d399' : '#fbbf24' },
                  ]}
                >
                  {geofenceStatus.inside
                    ? `● Inside ${geofenceStatus.maxRadiusKm} km Geofence (${geofenceStatus.distanceKm} km) • Sharing Active`
                    : `▲ Outside ${geofenceStatus.maxRadiusKm} km Geofence (${geofenceStatus.distanceKm} km) • Sharing Turned Off`}
                </Text>
              </View>
            ) : null}

            {/* Speedometer Card */}
            <View style={styles.card}>
              <Text style={styles.cardEyebrowCenter}>GROUND SPEED READOUT</Text>
              <Text style={styles.speedValue}>
                {Math.round(telemetry.speed || 0)}
              </Text>
              <Text style={styles.speedUnit}>KILOMETERS PER HOUR</Text>

              <View style={styles.subGaugeRow}>
                <Text style={styles.subGaugeText}>
                  Bearing: <Text style={styles.boldWhite}>{Math.round(telemetry.heading)}°</Text>
                </Text>
                <Text style={styles.subGaugeText}>
                  {telemetry.lastPing
                    ? telemetry.accuracy !== null
                      ? `GPS ±${Math.round(telemetry.accuracy)} m`
                      : 'Sim Active'
                    : 'Acquiring...'}
                </Text>
              </View>

              {telemetry.latitude !== null && telemetry.longitude !== null ? (
                <Text style={styles.coordsText}>
                  {Number(telemetry.latitude).toFixed(6)},{' '}
                  {Number(telemetry.longitude).toFixed(6)}
                </Text>
              ) : null}
            </View>

            {gpsError ? (
              <View style={styles.errorCard}>
                <Text style={styles.errorCardText}>{gpsError}</Text>
                {!useSimulation ? (
                  <TouchableOpacity
                    style={styles.simFallbackBtn}
                    onPress={() => {
                      setUseSimulation(true);
                      startGpsTracking(activeTrip, routes, true);
                    }}
                  >
                    <Text style={styles.retryBtnText}>
                      Switch to Indoor Simulator
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {/* Route Stops */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardTitle}>
                  Route: {currentRoute?.route_name || 'Assigned Corridor'}
                </Text>
                <Text style={styles.stopCountText}>
                  {currentRoute?.bus_stops?.length || 0} Stops
                </Text>
              </View>

              {(currentRoute?.bus_stops || []).map((stop) => {
                const stopOrder = Number(stop.stop_order);
                const isPassed = stopOrder <= currentStopOrder;
                const nextPending = (currentRoute?.bus_stops || []).find(
                  (s) => Number(s.stop_order) > currentStopOrder
                );
                const isNext = nextPending?.id === stop.id;

                return (
                  <View
                    key={stop.id}
                    style={[styles.stopRow, isNext && styles.stopRowFirst]}
                  >
                    <View style={styles.stopLeft}>
                      <View
                        style={[
                          styles.stopBadge,
                          isNext && styles.stopBadgeFirst,
                          isPassed && { backgroundColor: 'rgba(16, 185, 129, 0.25)' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.stopBadgeText,
                            isNext && styles.stopBadgeTextFirst,
                            isPassed && { color: '#34d399' },
                          ]}
                        >
                          {isPassed ? '✓' : stop.stop_order}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.stopName,
                          isPassed && { color: '#94a3b8' },
                        ]}
                      >
                        {stop.stop_name}
                        {isNext ? ' (Next)' : ''}
                      </Text>
                    </View>
                    <Text style={styles.stopEta}>
                      {isPassed ? 'Passed' : `+${stop.estimated_arrival_minutes}m`}
                    </Text>
                  </View>
                );
              })}
            </View>

            <TouchableOpacity
              style={[styles.endTripBtn, isSubmitting && styles.btnDisabled]}
              onPress={handleEndTrip}
              disabled={isSubmitting}
            >
              <Text style={styles.actionBtnText}>■ Complete & End Trip</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>SHIFT SETUP</Text>
              <Text style={styles.sectionTitle}>Initiate Route Run</Text>

              <Text style={styles.fieldLabel}>Select Vehicle</Text>
              <TouchableOpacity
                style={styles.selectorBtn}
                onPress={() => setPickerModal('bus')}
              >
                <Text style={styles.selectorText}>
                  {currentBus
                    ? `${currentBus.bus_number} (${currentBus.plate_number}) - ${currentBus.capacity} seats`
                    : 'No buses available'}
                </Text>
                <Text style={styles.chevron}>▼</Text>
              </TouchableOpacity>

              <Text style={styles.fieldLabel}>Select Route Corridor</Text>
              <TouchableOpacity
                style={styles.selectorBtn}
                onPress={() => setPickerModal('route')}
              >
                <Text style={styles.selectorText}>
                  {currentRoute
                    ? `${currentRoute.route_name} (${currentRoute.start_point} → ${currentRoute.end_point})`
                    : 'No routes available'}
                </Text>
                <Text style={styles.chevron}>▼</Text>
              </TouchableOpacity>

              <View style={styles.simBox}>
                <Text style={styles.fieldLabel}>GPS Telemetry Source</Text>
                <View style={styles.toggleRow}>
                  <TouchableOpacity
                    style={[
                      styles.toggleBtn,
                      !useSimulation && styles.toggleActiveGreen,
                    ]}
                    onPress={() => setUseSimulation(false)}
                  >
                    <Text
                      style={[
                        styles.toggleText,
                        !useSimulation && styles.toggleTextGreen,
                      ]}
                    >
                      Real Campus GPS
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.toggleBtn,
                      useSimulation && styles.toggleActiveBlue,
                    ]}
                    onPress={() => setUseSimulation(true)}
                  >
                    <Text
                      style={[
                        styles.toggleText,
                        useSimulation && styles.toggleTextBlue,
                      ]}
                    >
                      Indoor Simulator
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.helperText}>
                  {!useSimulation
                    ? 'Uses live smartphone GPS hardware via Expo Location.'
                    : 'Simulates movement along the selected route stops for indoor testing.'}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[styles.startTripBtn, isSubmitting && styles.btnDisabled]}
              onPress={handleStartTrip}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.actionBtnText}>▶ Start Bus Trip</Text>
              )}
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      {/* Bus / Route Picker Modal */}
      <Modal
        visible={pickerModal !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerModal(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>
              {pickerModal === 'bus' ? 'Select Vehicle' : 'Select Route'}
            </Text>
            <FlatList
              data={
                pickerModal === 'bus'
                  ? assignedBusId && profile?.role === 'driver'
                    ? buses.filter((b) => b.id === assignedBusId)
                    : buses
                  : routes
              }
              keyExtractor={(item) => String(item.id)}
              renderItem={({ item }) => {
                const isSelected =
                  pickerModal === 'bus'
                    ? item.id === selectedBusId
                    : item.id === selectedRouteId;
                return (
                  <TouchableOpacity
                    style={[
                      styles.modalItem,
                      isSelected && styles.modalItemSelected,
                    ]}
                    onPress={() => {
                      if (pickerModal === 'bus') setSelectedBusId(item.id);
                      else setSelectedRouteId(item.id);
                      setPickerModal(null);
                    }}
                  >
                    <Text style={styles.modalItemText}>
                      {pickerModal === 'bus'
                        ? `${item.bus_number} (${item.plate_number}) - ${item.capacity} seats`
                        : `${item.route_name} (${item.start_point} → ${item.end_point})`}
                    </Text>
                  </TouchableOpacity>
                );
              }}
            />
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setPickerModal(null)}
            >
              <Text style={styles.modalCloseText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#060b19' },
  bgGlowTop: {
    position: 'absolute',
    top: -80,
    left: -60,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
  },
  bgGlowBottom: {
    position: 'absolute',
    bottom: -90,
    right: -60,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(56, 189, 248, 0.09)',
  },
  centerContainer: {
    flex: 1,
    backgroundColor: '#060b19',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: { color: '#94a3b8', fontSize: 14 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  driverInfo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatarBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  driverName: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  driverStatus: { color: '#94a3b8', fontSize: 12 },
  exitBtn: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  exitBtnText: { color: '#cbd5e1', fontSize: 13, fontWeight: '600' },
  scrollBody: { padding: 18, gap: 16, paddingBottom: 36 },
  card: {
    backgroundColor: '#1e293b',
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  activeBanner: {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.4)',
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  activeTag: { color: '#34d399', fontSize: 11, fontWeight: '800' },
  activeBusTitle: { color: '#fff', fontSize: 18, fontWeight: '800', marginTop: 2 },
  pingLabel: { color: '#94a3b8', fontSize: 10, fontWeight: '700' },
  pingCount: { color: '#38bdf8', fontSize: 18, fontWeight: '800' },
  cardEyebrow: {
    color: '#38bdf8',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  cardEyebrowCenter: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textAlign: 'center',
  },
  speedValue: {
    color: '#ffffff',
    fontSize: 56,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: 6,
  },
  speedUnit: {
    color: '#38bdf8',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: 1,
  },
  subGaugeRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  subGaugeText: { color: '#cbd5e1', fontSize: 13 },
  boldWhite: { color: '#ffffff', fontWeight: '700' },
  coordsText: {
    color: '#94a3b8',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 10,
  },
  sectionTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '800',
    marginTop: 4,
    marginBottom: 16,
  },
  fieldLabel: {
    color: '#cbd5e1',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  selectorBtn: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    marginBottom: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  selectorText: { color: '#ffffff', fontSize: 14, flex: 1, paddingRight: 8 },
  chevron: { color: '#94a3b8', fontSize: 12 },
  simBox: {
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  toggleRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  toggleBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
  },
  toggleActiveGreen: {
    borderColor: '#10b981',
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
  },
  toggleActiveBlue: {
    borderColor: '#38bdf8',
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
  },
  toggleText: { color: '#94a3b8', fontSize: 13, fontWeight: '700' },
  toggleTextGreen: { color: '#34d399' },
  toggleTextBlue: { color: '#38bdf8' },
  helperText: { color: '#94a3b8', fontSize: 12, marginTop: 8 },
  startTripBtn: {
    backgroundColor: '#10b981',
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: 'center',
  },
  endTripBtn: {
    backgroundColor: '#ef4444',
    borderRadius: 14,
    paddingVertical: 18,
    alignItems: 'center',
  },
  btnDisabled: { opacity: 0.65 },
  actionBtnText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  cardTitle: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  stopCountText: { color: '#94a3b8', fontSize: 12 },
  stopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    marginBottom: 6,
  },
  stopRowFirst: {
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
  },
  stopLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stopBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopBadgeFirst: { backgroundColor: '#38bdf8' },
  stopBadgeText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  stopBadgeTextFirst: { color: '#0f172a' },
  stopName: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
  stopEta: { color: '#94a3b8', fontSize: 12 },
  errorCard: {
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.4)',
    borderRadius: 12,
    padding: 14,
    gap: 10,
  },
  errorCardText: { color: '#fecaca', fontSize: 13, lineHeight: 18 },
  retryBtn: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  simFallbackBtn: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  retryBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#1e293b',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '70%',
  },
  modalTitle: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 12,
  },
  modalItem: {
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 6,
  },
  modalItemSelected: {
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
  },
  modalItemText: { color: '#ffffff', fontSize: 14 },
  modalCloseBtn: {
    marginTop: 10,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 12,
  },
  modalCloseText: { color: '#cbd5e1', fontWeight: '700' },
  geofencePill: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
  },
  geofenceInside: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  geofenceOutside: {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: 'rgba(245, 158, 11, 0.45)',
  },
  geofenceText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
