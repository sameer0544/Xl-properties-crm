import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/lead.dart';

class LeadDetailScreen extends StatefulWidget {
  const LeadDetailScreen({super.key, required this.leadId});
  final String leadId;

  @override
  State<LeadDetailScreen> createState() => _LeadDetailScreenState();
}

class _LeadDetailScreenState extends State<LeadDetailScreen> {
  final _db = Supabase.instance.client;
  final _fmt = DateFormat('d MMM yyyy, HH:mm');
  final _notes = TextEditingController();
  final _activityText = TextEditingController();

  Lead? _lead;
  List<Map<String, dynamic>> _activities = [];
  String _status = 'new';
  DateTime? _followUp;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final row = await _db.from('leads').select().eq('id', widget.leadId).maybeSingle();
    final acts = await _db
        .from('lead_activities')
        .select()
        .eq('lead_id', widget.leadId)
        .order('created_at', ascending: false);
    if (!mounted) return;
    if (row == null) {
      Navigator.pop(context); // no longer assigned to this user
      return;
    }
    final lead = Lead.fromMap(row);
    setState(() {
      _lead = lead;
      _status = lead.status;
      _followUp = lead.nextFollowUpAt;
      _notes.text = lead.notes ?? '';
      _activities = List<Map<String, dynamic>>.from(acts);
    });
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      await _db.from('leads').update({
        'status': _status,
        'notes': _notes.text.trim().isEmpty ? null : _notes.text.trim(),
        'next_follow_up_at': _followUp?.toUtc().toIso8601String(),
      }).eq('id', widget.leadId);
      _snack('Saved');
      await _load();
    } on PostgrestException catch (e) {
      _snack(e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _logActivity(String type, String text) async {
    if (text.trim().isEmpty) return;
    try {
      await _db.from('lead_activities').insert({
        'lead_id': widget.leadId,
        'actor_id': _db.auth.currentUser!.id,
        'type': type,
        'detail': {'text': text.trim()},
      });
      _activityText.clear();
      await _load();
    } on PostgrestException catch (e) {
      _snack(e.message);
    }
  }

  Future<void> _call() async {
    final phone = _lead?.phone;
    if (phone == null) return;
    await launchUrl(Uri(scheme: 'tel', path: phone));
    if (!mounted) return;
    final outcome = await showDialog<String>(
      context: context,
      builder: (c) {
        final ctrl = TextEditingController();
        return AlertDialog(
          title: const Text('Log this call'),
          content: TextField(controller: ctrl, decoration: const InputDecoration(hintText: 'Outcome')),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c), child: const Text('Skip')),
            FilledButton(onPressed: () => Navigator.pop(c, ctrl.text), child: const Text('Save')),
          ],
        );
      },
    );
    if (outcome != null && outcome.trim().isNotEmpty) await _logActivity('call', outcome);
  }

  Future<void> _whatsapp() async {
    final digits = _lead?.phone?.replaceAll(RegExp(r'\D'), '');
    if (digits == null || digits.isEmpty) return;
    await launchUrl(Uri.parse('https://wa.me/$digits'), mode: LaunchMode.externalApplication);
  }

  Future<void> _pickFollowUp() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      firstDate: now.subtract(const Duration(days: 1)),
      lastDate: now.add(const Duration(days: 365)),
      initialDate: _followUp ?? now,
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(_followUp ?? now));
    if (time == null) return;
    setState(() => _followUp = DateTime(date.year, date.month, date.day, time.hour, time.minute));
  }

  void _snack(String msg) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  @override
  void dispose() {
    _notes.dispose();
    _activityText.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final lead = _lead;
    if (lead == null) {
      return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
    }
    return Scaffold(
      appBar: AppBar(title: Text(lead.displayName)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Row(children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: lead.phone == null ? null : _call,
                  icon: const Icon(Icons.call),
                  label: const Text('Call'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: lead.phone == null ? null : _whatsapp,
                  icon: const Icon(Icons.chat),
                  label: const Text('WhatsApp'),
                ),
              ),
            ]),
            const SizedBox(height: 16),
            _info('Phone', lead.phone),
            _info('Email', lead.email),
            _info('Received', _fmt.format(lead.leadCreatedAt)),
            _info('Campaign', lead.campaign ?? lead.source),
            for (final e in lead.customFields.entries) _info(e.key.replaceAll('_', ' '), '${e.value}'),
            const Divider(height: 32),
            DropdownButtonFormField<String>(
              initialValue: _status,
              decoration: const InputDecoration(labelText: 'Status', border: OutlineInputBorder()),
              items: [
                for (final s in leadStatuses) DropdownMenuItem(value: s, child: Text(statusLabels[s]!)),
              ],
              onChanged: (v) => setState(() => _status = v ?? _status),
            ),
            const SizedBox(height: 12),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.event),
              title: Text(_followUp == null ? 'No follow-up set' : 'Follow-up ${_fmt.format(_followUp!)}'),
              trailing: _followUp == null
                  ? null
                  : IconButton(icon: const Icon(Icons.clear), onPressed: () => setState(() => _followUp = null)),
              onTap: _pickFollowUp,
            ),
            TextField(
              controller: _notes,
              maxLines: 3,
              decoration: const InputDecoration(labelText: 'Notes', border: OutlineInputBorder()),
            ),
            const SizedBox(height: 12),
            FilledButton(onPressed: _saving ? null : _save, child: Text(_saving ? 'Saving…' : 'Save')),
            const Divider(height: 32),
            Text('Activity', style: Theme.of(context).textTheme.titleMedium),
            Row(children: [
              Expanded(
                child: TextField(
                  controller: _activityText,
                  decoration: const InputDecoration(hintText: 'Add a note'),
                ),
              ),
              IconButton(
                icon: const Icon(Icons.send),
                onPressed: () => _logActivity('note', _activityText.text),
              ),
            ]),
            for (final a in _activities)
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: Text(_describe(a)),
                subtitle: Text(_fmt.format(DateTime.parse(a['created_at'] as String).toLocal())),
              ),
          ],
        ),
      ),
    );
  }

  Widget _info(String label, String? value) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 110, child: Text(label, style: const TextStyle(color: Colors.black54))),
          Expanded(child: SelectableText(value ?? '—')),
        ]),
      );

  String _describe(Map<String, dynamic> a) {
    final d = (a['detail'] as Map?) ?? {};
    switch (a['type']) {
      case 'created':
        return 'Lead created (${d['source']})';
      case 'assigned':
        return d['to'] == _db.auth.currentUser?.id ? 'Assigned to you' : 'Reassigned';
      case 'status_change':
        return 'Status: ${statusLabels[d['from']] ?? d['from']} → ${statusLabels[d['to']] ?? d['to']}';
      case 'call':
        return 'Call: ${d['text']}';
      default:
        return '${d['text']}';
    }
  }
}
