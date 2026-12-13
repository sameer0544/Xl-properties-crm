import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../services/attendance_service.dart';
import 'duty_screen.dart';
import 'leads_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final _db = Supabase.instance.client;
  late final AttendanceService _attendance = AttendanceService(_db);
  Map<String, dynamic>? _profile;
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final p = await _db.from('profiles').select().eq('id', _db.auth.currentUser!.id).maybeSingle();
    if (!mounted) return;
    if (p == null || p['active'] != true) {
      await _db.auth.signOut();
      return;
    }
    setState(() => _profile = p);
    if (p['is_field_staff'] == true) await _attendance.restore();
  }

  Future<void> _signOut() async {
    if (_attendance.onDuty) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: const Text('Check out first?'),
          content: const Text('You are checked in. Check out and stop sharing location before signing out?'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Check out & sign out')),
          ],
        ),
      );
      if (ok != true) return;
      await _attendance.checkOut();
    }
    _attendance.stopLocal();
    await _db.auth.signOut();
  }

  @override
  void dispose() {
    _attendance.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final profile = _profile;
    if (profile == null) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    final fieldStaff = profile['is_field_staff'] == true;
    final pages = [
      LeadsScreen(isAdmin: profile['role'] == 'admin'),
      if (fieldStaff) DutyScreen(service: _attendance),
    ];
    final tab = _tab.clamp(0, pages.length - 1);

    return Scaffold(
      appBar: AppBar(
        title: Text(tab == 0 ? 'My leads' : 'Duty'),
        actions: [
          if (fieldStaff)
            ListenableBuilder(
              listenable: _attendance,
              builder: (_, _) => Padding(
                padding: const EdgeInsets.only(right: 4),
                child: Chip(
                  label: Text(_attendance.onDuty ? 'On duty' : 'Off duty'),
                  backgroundColor: _attendance.onDuty ? Colors.green.shade100 : null,
                ),
              ),
            ),
          PopupMenuButton<String>(
            onSelected: (v) => v == 'out' ? _signOut() : null,
            itemBuilder: (_) => [
              PopupMenuItem(enabled: false, child: Text(profile['full_name'] as String? ?? '')),
              const PopupMenuItem(value: 'out', child: Text('Sign out')),
            ],
          ),
        ],
      ),
      body: IndexedStack(index: tab, children: pages),
      bottomNavigationBar: fieldStaff
          ? NavigationBar(
              selectedIndex: tab,
              onDestinationSelected: (i) => setState(() => _tab = i),
              destinations: const [
                NavigationDestination(icon: Icon(Icons.people_outline), label: 'Leads'),
                NavigationDestination(icon: Icon(Icons.badge_outlined), label: 'Duty'),
              ],
            )
          : null,
    );
  }
}
