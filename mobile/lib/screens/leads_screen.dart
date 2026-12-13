import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../models/lead.dart';
import 'lead_detail_screen.dart';

/// Live list of leads. RLS on the server means agents only receive their own.
class LeadsScreen extends StatefulWidget {
  const LeadsScreen({super.key, required this.isAdmin});
  final bool isAdmin;

  @override
  State<LeadsScreen> createState() => _LeadsScreenState();
}

class _LeadsScreenState extends State<LeadsScreen> {
  late final Stream<List<Lead>> _stream = Supabase.instance.client
      .from('leads')
      .stream(primaryKey: ['id'])
      .order('lead_created_at', ascending: false)
      .limit(500)
      .map((rows) => rows.map(Lead.fromMap).toList());

  String? _status; // filter
  final _fmt = DateFormat('d MMM, HH:mm');

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          child: Row(
            children: [
              _chip(null, 'All'),
              for (final s in leadStatuses) _chip(s, statusLabels[s]!),
            ],
          ),
        ),
        Expanded(
          child: StreamBuilder<List<Lead>>(
            stream: _stream,
            builder: (context, snap) {
              if (snap.hasError) return Center(child: Text('Error: ${snap.error}'));
              if (!snap.hasData) return const Center(child: CircularProgressIndicator());
              final leads = snap.data!.where((l) => _status == null || l.status == _status).toList();
              if (leads.isEmpty) {
                return const Center(child: Text('No leads assigned to you yet.'));
              }
              return ListView.separated(
                itemCount: leads.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (context, i) {
                  final l = leads[i];
                  final overdue = l.nextFollowUpAt != null && l.nextFollowUpAt!.isBefore(DateTime.now());
                  return ListTile(
                    title: Text(l.displayName),
                    subtitle: Text([
                      l.phone ?? 'no phone',
                      l.campaign ?? l.source,
                      if (l.nextFollowUpAt != null) 'follow-up ${_fmt.format(l.nextFollowUpAt!)}',
                    ].join(' · ')),
                    trailing: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(statusLabels[l.status] ?? l.status,
                            style: TextStyle(
                                fontWeight: FontWeight.w600,
                                color: l.status == 'new' ? Theme.of(context).colorScheme.primary : null)),
                        if (overdue) const Text('overdue', style: TextStyle(color: Colors.red, fontSize: 12)),
                      ],
                    ),
                    onTap: () => Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => LeadDetailScreen(leadId: l.id)),
                    ),
                  );
                },
              );
            },
          ),
        ),
      ],
    );
  }

  Widget _chip(String? value, String label) => Padding(
        padding: const EdgeInsets.only(right: 6),
        child: ChoiceChip(
          label: Text(label),
          selected: _status == value,
          onSelected: (_) => setState(() => _status = value),
        ),
      );
}
