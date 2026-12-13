import 'dart:async';
import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

enum DutyState { offDuty, checkingIn, onDuty, checkingOut }

/// Check-in / check-out and location tracking for field staff.
///
/// Location is only collected while a check-in session is open. The server
/// (record_location RPC) is the source of truth: it rejects pings outside work
/// hours or without an open session, and this service stops tracking as soon
/// as that happens. Nothing is tracked before check-in or after check-out.
class AttendanceService extends ChangeNotifier {
  AttendanceService(this._db);

  final SupabaseClient _db;

  DutyState state = DutyState.offDuty;
  DateTime? checkedInAt;
  Position? lastPosition;
  DateTime? lastSentAt;
  String? message;

  Duration _pingInterval = const Duration(seconds: 60);
  StreamSubscription<Position>? _positionSub;
  Timer? _timer;
  Position? _pending; // newest position not yet sent
  final List<Position> _offlineQueue = [];
  bool _sending = false;

  bool get onDuty => state == DutyState.onDuty;

  /// Call after sign-in: resumes tracking if a session is still open.
  Future<void> restore() async {
    final uid = _db.auth.currentUser?.id;
    if (uid == null) return;
    await _loadSettings();
    final open = await _db
        .from('attendance_sessions')
        .select('check_in_at')
        .eq('user_id', uid)
        .isFilter('check_out_at', null)
        .maybeSingle();
    if (open != null) {
      checkedInAt = DateTime.parse(open['check_in_at'] as String).toLocal();
      state = DutyState.onDuty;
      notifyListeners();
      if (await _ensurePermission()) {
        _startTracking();
      } else {
        message = 'Location permission is needed while you are checked in.';
        notifyListeners();
      }
    }
  }

  Future<void> checkIn() async {
    message = null;
    state = DutyState.checkingIn;
    notifyListeners();
    try {
      if (!await _ensurePermission()) {
        state = DutyState.offDuty;
        notifyListeners();
        return;
      }
      await _loadSettings();
      final pos = await _currentPosition();
      final session = await _db.rpc('check_in', params: {
        'p_lat': pos?.latitude,
        'p_lng': pos?.longitude,
      });
      checkedInAt = DateTime.parse(session['check_in_at'] as String).toLocal();
      lastPosition = pos;
      state = DutyState.onDuty;
      _startTracking();
    } on PostgrestException catch (e) {
      state = DutyState.offDuty;
      message = _friendly(e.message);
    } catch (e) {
      state = DutyState.offDuty;
      message = 'Could not check in: $e';
    }
    notifyListeners();
  }

  Future<void> checkOut() async {
    message = null;
    state = DutyState.checkingOut;
    notifyListeners();
    await _flush(); // send what we have before closing the session
    _stopTracking();
    try {
      final pos = lastPosition;
      await _db.rpc('check_out', params: {
        'p_lat': pos?.latitude,
        'p_lng': pos?.longitude,
      });
    } on PostgrestException catch (e) {
      if (!e.message.contains('not_checked_in')) message = _friendly(e.message);
    }
    _reset();
    notifyListeners();
  }

  /// Stop tracking locally (e.g. on sign-out). The server auto-closes the
  /// session at the end of work hours.
  void stopLocal() {
    _stopTracking();
    _reset();
  }

  // ---------------------------------------------------------------------------

  Future<void> _loadSettings() async {
    try {
      final s = await _db.from('org_settings').select('location_ping_seconds').single();
      _pingInterval = Duration(seconds: (s['location_ping_seconds'] as num).toInt());
    } catch (_) {/* keep default */}
  }

  Future<bool> _ensurePermission() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      message = 'Turn on location services to check in.';
      return false;
    }
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) {
      perm = await Geolocator.requestPermission();
    }
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
      message = 'Location permission is required to check in. '
          'Your location is only shared while you are checked in during work hours.';
      if (perm == LocationPermission.deniedForever) await Geolocator.openAppSettings();
      return false;
    }
    return true;
  }

  Future<Position?> _currentPosition() async {
    try {
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 15),
        ),
      );
    } catch (_) {
      return Geolocator.getLastKnownPosition();
    }
  }

  LocationSettings _trackingSettings() {
    if (!kIsWeb && Platform.isAndroid) {
      return AndroidSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 15,
        intervalDuration: _pingInterval,
        // Foreground service: keeps tracking while the app is in the
        // background and shows a persistent "on duty" notification.
        foregroundNotificationConfig: const ForegroundNotificationConfig(
          notificationTitle: 'XL Properties: on duty',
          notificationText: 'Sharing your location until you check out.',
          enableWakeLock: true,
          setOngoing: true,
        ),
      );
    }
    if (!kIsWeb && Platform.isIOS) {
      return AppleSettings(
        accuracy: LocationAccuracy.high,
        activityType: ActivityType.otherNavigation,
        distanceFilter: 15,
        pauseLocationUpdatesAutomatically: false,
        showBackgroundLocationIndicator: true,
        allowBackgroundLocationUpdates: true,
      );
    }
    return const LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: 15);
  }

  void _startTracking() {
    _stopTracking();
    _positionSub = Geolocator.getPositionStream(locationSettings: _trackingSettings()).listen(
      (p) {
        lastPosition = p;
        _pending = p;
        notifyListeners();
      },
      onError: (Object e) {
        message = 'Location error: $e';
        notifyListeners();
      },
    );
    _timer = Timer.periodic(_pingInterval, (_) => _tick());
    if (lastPosition != null) _pending = lastPosition;
    _tick();
  }

  void _stopTracking() {
    _positionSub?.cancel();
    _positionSub = null;
    _timer?.cancel();
    _timer = null;
  }

  void _reset() {
    state = DutyState.offDuty;
    checkedInAt = null;
    _pending = null;
    _offlineQueue.clear();
    lastSentAt = null;
  }

  Future<void> _tick() async {
    // Heartbeat: if stationary (no new fix), resend the last fix every 5 min
    // so the dashboard knows the person is still on duty.
    final heartbeatDue =
        lastSentAt == null || DateTime.now().difference(lastSentAt!) > const Duration(minutes: 5);
    if (_pending == null && heartbeatDue && lastPosition != null) _pending = lastPosition;
    if (_pending != null) {
      _offlineQueue.add(_pending!);
      _pending = null;
    }
    await _flush();
  }

  Future<void> _flush() async {
    if (_sending || _offlineQueue.isEmpty) return;
    _sending = true;
    try {
      while (_offlineQueue.isNotEmpty) {
        final p = _offlineQueue.first;
        final String result = await _db.rpc('record_location', params: {
          'p_lat': p.latitude,
          'p_lng': p.longitude,
          'p_accuracy_m': p.accuracy,
          'p_speed_mps': p.speed,
          'p_heading': p.heading,
          'p_recorded_at': p.timestamp.toUtc().toIso8601String(),
        });
        _offlineQueue.removeAt(0);
        if (result != 'ok') {
          _stopTracking();
          _reset();
          message = result == 'outside_work_hours'
              ? 'Work hours have ended. You have been checked out and location sharing has stopped.'
              : 'You are no longer checked in. Location sharing has stopped.';
          notifyListeners();
          return;
        }
        lastSentAt = DateTime.now();
      }
      if (message?.startsWith('Offline') ?? false) message = null;
    } catch (_) {
      // Network problem: keep the queue (bounded) and retry on the next tick.
      if (_offlineQueue.length > 500) _offlineQueue.removeRange(0, _offlineQueue.length - 500);
      message = 'Offline: ${_offlineQueue.length} location update(s) waiting to send.';
    } finally {
      _sending = false;
      notifyListeners();
    }
  }

  String _friendly(String raw) {
    if (raw.contains('outside_work_hours')) return 'Check-in is only possible during work hours.';
    if (raw.contains('not_field_staff')) return 'Only field staff can check in.';
    if (raw.contains('not_allowed')) return 'Your account is inactive.';
    return raw;
  }

  @override
  void dispose() {
    _stopTracking();
    super.dispose();
  }
}
