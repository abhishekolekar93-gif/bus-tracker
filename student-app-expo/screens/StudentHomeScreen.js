import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Modal,
  FlatList,
  Linking,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api, { API_BASE_URL } from '../lib/api';
import { calculateEtaMinutes, fetchRoadEta, formatSecondsAgo } from '../lib/eta';

export default function StudentHomeScreen({ user, profile, onLogout }) {
  const [routes, setRoutes] = useState([]);
  const [buses, setBuses] = useState([]);
  const [activeTrips, setActiveTrips] = useState([]);
  const [liveLocations, setLiveLocations] = useState([]);

  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [selectedStopId, setSelectedStopId] = useState('');
  const [routeModalVisible, setRouteModalVisible] = useState(false);
  const [activeTab, setActiveTab] = useState('my-route'); // 'my-route' | 'all-buses'

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [roadEtaMap, setRoadEtaMap] = useState({});
  const isFetchingRef = useRef(false);
  const hasDataRef = useRef(false);
  const hasInitializedSelectionRef = useRef(false);
  const lastOsrmFetchRef = useRef({ time: 0, lat: null, lng: null, routeId: null });

  const routeStorageKey = `student_route_${user?.id || 'default'}`;
  const stopStorageKey = `student_stop_${user?.id || 'default'}`;

  const fetchAllData = useCallback(async (isInitial = false) => {
    if (isFetchingRef.current && !isInitial) return;
    isFetchingRef.current = true;

    try {
      if (isInitial) setLoading(true);

      const [routeRes, busRes, tripRes, locRes] = await Promise.all([
        api.get('/routes'),
        api.get('/buses'),
        api.get('/trips/active'),
        api.get('/location/all/live'),
      ]);

      const routeList = routeRes.data?.data || [];
      setRoutes(routeList);
      setBuses(busRes.data?.data || []);
      setActiveTrips(tripRes.data?.data || []);
      setLiveLocations(locRes.data?.data || []);
      hasDataRef.current = true;
      setError('');

      if (!hasInitializedSelectionRef.current && routeList.length > 0) {
        hasInitializedSelectionRef.current = true;
        const savedRouteId = await AsyncStorage.getItem(routeStorageKey);
        const savedStopId = await AsyncStorage.getItem(stopStorageKey);

        const matchedRoute =
          routeList.find((r) => String(r.id) === String(savedRouteId)) ||
          routeList[0];

        setSelectedRouteId(matchedRoute.id);
        const stops = matchedRoute.bus_stops || [];
        const matchedStop =
          stops.find((s) => String(s.id) === String(savedStopId)) || stops[0];
        if (matchedStop) setSelectedStopId(matchedStop.id);
      }
    } catch (err) {
      if (isInitial || !hasDataRef.current) {
        setError(
          `Unable to connect to backend (${API_BASE_URL}). Make sure backend is running.`
        );
      }
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [routeStorageKey, stopStorageKey]);

  useEffect(() => {
    fetchAllData(true);
    const interval = setInterval(() => {
      fetchAllData(false);
    }, 5000);
    return () => clearInterval(interval);
  }, [fetchAllData]);

  const handleSelectRoute = async (route) => {
    setSelectedRouteId(route.id);
    await AsyncStorage.setItem(routeStorageKey, String(route.id));

    const firstStop = route.bus_stops?.[0];
    if (firstStop) {
      setSelectedStopId(firstStop.id);
      await AsyncStorage.setItem(stopStorageKey, String(firstStop.id));
    } else {
      setSelectedStopId('');
    }
    setRouteModalVisible(false);
  };

  const handleSelectStop = async (stop) => {
    setSelectedStopId(stop.id);
    await AsyncStorage.setItem(stopStorageKey, String(stop.id));
  };

  const openInMaps = (lat, lng) => {
    const url =
      Platform.OS === 'ios'
        ? `https://maps.apple.com/?ll=${lat},${lng}&q=Campus+Bus`
        : `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    Linking.openURL(url).catch((err) =>
      console.error('Failed to open maps:', err)
    );
  };

  const selectedRoute = routes.find((r) => r.id === selectedRouteId);
  const selectedStops = selectedRoute?.bus_stops || [];
  const selectedStop =
    selectedStops.find((s) => s.id === selectedStopId) || selectedStops[0];

  const routeActiveTrips = activeTrips.filter(
    (t) => t.route?.id === selectedRouteId || t.route_id === selectedRouteId
  );
  const routeBuses = buses.filter((b) => b.route_id === selectedRouteId);

  const primaryTrip = routeActiveTrips[0] || null;
  const currentStopOrder = Number(primaryTrip?.current_stop_order || 0);
  const nextPendingStop = selectedStops.find(
    (s) => Number(s.stop_order) > currentStopOrder
  );
  const primaryBusId = primaryTrip?.bus?.id || routeBuses[0]?.id || null;
  const primaryLiveLoc = primaryTrip
    ? liveLocations.find((l) => l.bus_id === primaryTrip.bus?.id)
    : null;

  useEffect(() => {
    let cancelled = false;
    async function updateRoadEtas() {
      if (!primaryLiveLoc || selectedStops.length === 0) {
        setRoadEtaMap({});
        return;
      }

      const now = Date.now();
      const last = lastOsrmFetchRef.current;
      const movedFar =
        last.lat === null ||
        Math.abs(Number(primaryLiveLoc.latitude) - last.lat) > 0.0015 ||
        Math.abs(Number(primaryLiveLoc.longitude) - last.lng) > 0.0015;
      const routeChanged = last.routeId !== selectedRouteId;
      const stale = now - last.time > 30000;

      if (!routeChanged && !movedFar && !stale) {
        return;
      }

      lastOsrmFetchRef.current = {
        time: now,
        lat: Number(primaryLiveLoc.latitude),
        lng: Number(primaryLiveLoc.longitude),
        routeId: selectedRouteId,
      };

      const entries = await Promise.all(
        selectedStops
          .filter((s) => !primaryTrip || Number(s.stop_order) > currentStopOrder)
          .map(async (stop) => {
            const eta = await fetchRoadEta(primaryLiveLoc, stop);
            return [stop.id, eta];
          })
      );
      if (!cancelled) {
        setRoadEtaMap(Object.fromEntries(entries));
      }
    }
    updateRoadEtas();
    return () => {
      cancelled = true;
    };
  }, [
    primaryLiveLoc?.latitude,
    primaryLiveLoc?.longitude,
    selectedRouteId,
    currentStopOrder,
  ]);

  const selectedStopEta =
    primaryLiveLoc && selectedStop
      ? roadEtaMap[selectedStop.id] ||
        calculateEtaMinutes(primaryLiveLoc, selectedStop)
      : null;

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#38bdf8" />
        <Text style={styles.loadingText}>Loading live bus schedule...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.topBar}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <Text style={styles.studentName} numberOfLines={1}>
            Hi, {profile?.full_name || 'Student'}
          </Text>
          <Text style={styles.subText}>Live Campus Bus Tracker</Text>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'my-route' && styles.tabActive]}
          onPress={() => setActiveTab('my-route')}
        >
          <Text
            style={[
              styles.tabText,
              activeTab === 'my-route' && styles.tabTextActive,
            ]}
          >
            My Route & ETA
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'all-buses' && styles.tabActive]}
          onPress={() => setActiveTab('all-buses')}
        >
          <Text
            style={[
              styles.tabText,
              activeTab === 'all-buses' && styles.tabTextActive,
            ]}
          >
            All Buses ({buses.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollBody}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchAllData(false);
            }}
            tintColor="#38bdf8"
          />
        }
      >
        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {activeTab === 'my-route' ? (
          <>
            {/* Selected Route Card with Change Route Button */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.eyebrow}>MY SELECTED ROUTE</Text>
                  <Text style={styles.routeTitle}>
                    {selectedRoute?.route_name || 'No route selected'}
                  </Text>
                  {selectedRoute ? (
                    <Text style={styles.routeSub}>
                      {selectedRoute.start_point} → {selectedRoute.end_point}
                    </Text>
                  ) : null}
                </View>

                <TouchableOpacity
                  style={styles.changeRouteBtn}
                  onPress={() => setRouteModalVisible(true)}
                >
                  <Text style={styles.changeRouteText}>Change Route</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Live Bus & ETA Card */}
            <View
              style={[
                styles.card,
                primaryTrip ? styles.liveCardBorder : styles.standbyCardBorder,
              ]}
            >
              <View style={styles.rowBetween}>
                <View>
                  <Text
                    style={[
                      styles.statusBadge,
                      { color: primaryTrip ? '#34d399' : '#94a3b8' },
                    ]}
                  >
                    {primaryTrip ? '● BUS LIVE ON ROUTE' : '○ BUS ON STANDBY'}
                  </Text>
                  <Text style={styles.busTitle}>
                    {primaryTrip?.bus?.bus_number ||
                      routeBuses[0]?.bus_number ||
                      'No bus assigned'}
                  </Text>
                  <Text style={styles.busSub}>
                    {primaryTrip?.driver?.profile?.full_name
                      ? `Driver: ${primaryTrip.driver.profile.full_name}`
                      : routeBuses[0]?.assigned_driver
                        ? `Driver: ${routeBuses[0].assigned_driver}`
                        : 'Waiting for trip start'}
                  </Text>
                </View>

                {selectedStopEta ? (
                  <View style={styles.etaPill}>
                    <Text style={styles.etaValue}>{selectedStopEta.label}</Text>
                    <Text style={styles.etaSub}>
                      {selectedStopEta.distanceKm.toFixed(1)} km away
                    </Text>
                  </View>
                ) : selectedStop ? (
                  <View style={styles.etaPillMuted}>
                    <Text style={styles.etaValueMuted}>
                      +{selectedStop.estimated_arrival_minutes}m
                    </Text>
                    <Text style={styles.etaSub}>Scheduled</Text>
                  </View>
                ) : null}
              </View>

              {primaryLiveLoc ? (
                <View style={styles.telemetryBar}>
                  <Text style={styles.telemetryText}>
                    Speed: {Math.round(primaryLiveLoc.speed || 0)} km/h •{' '}
                    Updated {formatSecondsAgo(primaryLiveLoc.updated_at)}
                  </Text>
                  <TouchableOpacity
                    style={styles.mapBtn}
                    onPress={() =>
                      openInMaps(
                        primaryLiveLoc.latitude,
                        primaryLiveLoc.longitude
                      )
                    }
                  >
                    <Text style={styles.mapBtnText}>Open Live Map ↗</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>

            {/* Route Stops & Per-Stop ETA */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>
                Stops & Estimated Arrival (Tap your stop)
              </Text>
              {selectedStops.length === 0 ? (
                <Text style={styles.emptyText}>
                  No stops configured for this route.
                </Text>
              ) : (
                selectedStops.map((stop) => {
                  const isMyStop = stop.id === selectedStop?.id;
                  const isPassed =
                    Boolean(primaryTrip) &&
                    Number(stop.stop_order) <= currentStopOrder;
                  const isNext =
                    Boolean(primaryTrip) && nextPendingStop?.id === stop.id;
                  const eta =
                    !isPassed && primaryLiveLoc
                      ? roadEtaMap[stop.id] ||
                        calculateEtaMinutes(primaryLiveLoc, stop)
                      : null;

                  return (
                    <TouchableOpacity
                      key={stop.id}
                      style={[
                        styles.stopRow,
                        isMyStop && styles.stopRowSelected,
                        isPassed && { opacity: 0.65 },
                      ]}
                      onPress={() => handleSelectStop(stop)}
                    >
                      <View style={styles.stopLeft}>
                        <View
                          style={[
                            styles.stopOrderBadge,
                            isMyStop && styles.stopOrderBadgeSelected,
                            isPassed && { backgroundColor: '#10b981' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.stopOrderText,
                              (isMyStop || isPassed) && styles.stopOrderTextSelected,
                            ]}
                          >
                            {isPassed ? '✓' : stop.stop_order}
                          </Text>
                        </View>
                        <View>
                          <Text style={styles.stopName}>
                            {stop.stop_name}
                            {isNext ? ' (Next)' : ''}
                          </Text>
                          {isMyStop ? (
                            <Text style={styles.myStopTag}>
                              ★ Your Boarding Stop
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      <View style={{ alignItems: 'flex-end' }}>
                        <Text
                          style={[
                            styles.stopEta,
                            isPassed && { color: '#10b981', fontWeight: '700' },
                            eta && { color: '#34d399', fontWeight: '800' },
                          ]}
                        >
                          {isPassed
                            ? 'Passed'
                            : eta
                              ? eta.label
                              : `+${stop.estimated_arrival_minutes}m`}
                        </Text>
                        {eta ? (
                          <Text style={styles.stopDist}>
                            {eta.distanceKm.toFixed(1)} km
                          </Text>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </View>
          </>
        ) : (
          /* All Buses Overview Tab */
          <View style={{ gap: 12 }}>
            {buses.map((bus) => {
              const trip = activeTrips.find((t) => t.bus?.id === bus.id);
              const loc = liveLocations.find((l) => l.bus_id === bus.id);
              const isLive = Boolean(trip);

              return (
                <View key={bus.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <View>
                      <Text
                        style={[
                          styles.statusBadge,
                          { color: isLive ? '#34d399' : '#94a3b8' },
                        ]}
                      >
                        {isLive ? '● LIVE TRIP' : `○ ${bus.status.toUpperCase()}`}
                      </Text>
                      <Text style={styles.busTitle}>
                        {bus.bus_number} ({bus.plate_number})
                      </Text>
                      <Text style={styles.busSub}>
                        Route: {trip?.route?.route_name || bus.route_name || 'Unassigned'}
                      </Text>
                      {bus.assigned_driver ? (
                        <Text style={styles.busSub}>
                          Driver: {bus.assigned_driver}
                        </Text>
                      ) : null}
                    </View>

                    {loc && isLive ? (
                      <TouchableOpacity
                        style={styles.mapBtn}
                        onPress={() => openInMaps(loc.latitude, loc.longitude)}
                      >
                        <Text style={styles.mapBtnText}>Track ↗</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {loc && isLive ? (
                    <Text style={[styles.telemetryText, { marginTop: 8 }]}>
                      Speed: {Math.round(loc.speed || 0)} km/h • Updated{' '}
                      {formatSecondsAgo(loc.updated_at)}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Change Route Modal */}
      <Modal
        visible={routeModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setRouteModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Choose Your Bus Route</Text>
            <FlatList
              data={routes}
              keyExtractor={(item) => String(item.id)}
              renderItem={({ item }) => {
                const isSelected = item.id === selectedRouteId;
                return (
                  <TouchableOpacity
                    style={[
                      styles.modalItem,
                      isSelected && styles.modalItemSelected,
                    ]}
                    onPress={() => handleSelectRoute(item)}
                  >
                    <Text style={styles.modalItemTitle}>{item.route_name}</Text>
                    <Text style={styles.modalItemSub}>
                      {item.start_point} → {item.end_point} (
                      {item.bus_stops?.length || 0} stops)
                    </Text>
                  </TouchableOpacity>
                );
              }}
            />
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setRouteModalVisible(false)}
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
  container: { flex: 1, backgroundColor: '#eef6ff' },
  centerContainer: {
    flex: 1,
    backgroundColor: '#eef6ff',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: { color: '#475569', fontSize: 14 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
    backgroundColor: '#1e3a8a',
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  studentName: { color: '#ffffff', fontSize: 18, fontWeight: '800' },
  subText: { color: '#bfdbfe', fontSize: 12 },
  logoutBtn: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  logoutText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    paddingTop: 14,
    gap: 10,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#dbeafe',
    alignItems: 'center',
  },
  tabActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  tabText: { color: '#475569', fontSize: 13, fontWeight: '700' },
  tabTextActive: { color: '#ffffff' },
  scrollBody: { padding: 18, gap: 14, paddingBottom: 36 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#dbeafe',
    shadowColor: '#1e3a8a',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  liveCardBorder: { borderColor: '#34d399', borderWidth: 1.5 },
  standbyCardBorder: { borderColor: '#dbeafe' },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  eyebrow: { color: '#2563eb', fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  routeTitle: { color: '#0f172a', fontSize: 18, fontWeight: '800', marginTop: 4 },
  routeSub: { color: '#64748b', fontSize: 12, marginTop: 2 },
  changeRouteBtn: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#93c5fd',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  changeRouteText: { color: '#1d4ed8', fontSize: 12, fontWeight: '700' },
  statusBadge: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  busTitle: { color: '#0f172a', fontSize: 18, fontWeight: '800', marginTop: 4 },
  busSub: { color: '#475569', fontSize: 13, marginTop: 2 },
  etaPill: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#6ee7b7',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  etaValue: { color: '#059669', fontSize: 16, fontWeight: '800' },
  etaPillMuted: {
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
  },
  etaValueMuted: { color: '#334155', fontSize: 15, fontWeight: '800' },
  etaSub: { color: '#64748b', fontSize: 11, marginTop: 2 },
  telemetryBar: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  telemetryText: { color: '#475569', fontSize: 12, flex: 1 },
  mapBtn: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  mapBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  sectionTitle: {
    color: '#0f172a',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 12,
  },
  emptyText: { color: '#64748b', fontSize: 13 },
  stopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    marginBottom: 6,
    backgroundColor: '#f8fafc',
  },
  stopRowSelected: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#60a5fa',
  },
  stopLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  stopOrderBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopOrderBadgeSelected: { backgroundColor: '#2563eb' },
  stopOrderText: { color: '#334155', fontSize: 12, fontWeight: '700' },
  stopOrderTextSelected: { color: '#ffffff' },
  stopName: { color: '#0f172a', fontSize: 14, fontWeight: '600' },
  myStopTag: { color: '#2563eb', fontSize: 11, fontWeight: '700', marginTop: 2 },
  stopEta: { color: '#334155', fontSize: 13, fontWeight: '600' },
  stopDist: { color: '#64748b', fontSize: 11 },
  errorBox: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 12,
    padding: 12,
  },
  errorText: { color: '#dc2626', fontSize: 13 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
    maxHeight: '75%',
  },
  modalTitle: {
    color: '#0f172a',
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 14,
  },
  modalItem: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 8,
  },
  modalItemSelected: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#2563eb',
  },
  modalItemTitle: { color: '#0f172a', fontSize: 15, fontWeight: '700' },
  modalItemSub: { color: '#64748b', fontSize: 12, marginTop: 2 },
  modalCloseBtn: {
    marginTop: 10,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
  },
  modalCloseText: { color: '#475569', fontWeight: '700' },
});
