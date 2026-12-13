import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../services/attendance_service.dart';

class DutyScreen extends StatelessWidget {
  const DutyScreen({super.key, required this.service});
  final AttendanceService service;

  @override
  Widget build(BuildContext context) {
    final time = DateFormat('HH:mm');
    return ListenableBuilder(
      listenable: service,
      builder: (context, _) {
        final s = service;
        final busy = s.state == DutyState.checkingIn || s.state == DutyState.checkingOut;
        return ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Icon(s.onDuty ? Icons.location_on : Icons.location_off,
                size: 72, color: s.onDuty ? Colors.green : Colors.grey),
            const SizedBox(height: 12),
            Text(
              s.onDuty ? 'Checked in since ${time.format(s.checkedInAt!)}' : 'You are off duty',
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 8),
            Text(
              s.onDuty
                  ? 'Your location is shared with the office until you check out. '
                      'Sharing stops automatically when work hours end.'
                  : 'Your location is not being shared. Check in when you start field work.',
              textAlign: TextAlign.center,
            ),
            if (s.onDuty && s.lastSentAt != null) ...[
              const SizedBox(height: 8),
              Text('Last update sent ${time.format(s.lastSentAt!)}',
                  textAlign: TextAlign.center, style: const TextStyle(color: Colors.black54)),
            ],
            const SizedBox(height: 32),
            SizedBox(
              height: 56,
              child: s.onDuty || s.state == DutyState.checkingOut
                  ? FilledButton.tonal(
                      onPressed: busy ? null : s.checkOut,
                      child: Text(busy ? 'Checking out…' : 'Check out'),
                    )
                  : FilledButton(
                      onPressed: busy ? null : s.checkIn,
                      child: Text(busy ? 'Checking in…' : 'Check in'),
                    ),
            ),
            if (s.message != null) ...[
              const SizedBox(height: 16),
              Text(s.message!, textAlign: TextAlign.center,
                  style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ],
          ],
        );
      },
    );
  }
}
