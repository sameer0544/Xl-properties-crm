const leadStatuses = [
  'new', 'contacted', 'qualified', 'site_visit', 'negotiation', 'won', 'lost',
];

const statusLabels = {
  'new': 'New',
  'contacted': 'Contacted',
  'qualified': 'Qualified',
  'site_visit': 'Site visit',
  'negotiation': 'Negotiation',
  'won': 'Won',
  'lost': 'Lost',
};

class Lead {
  Lead({
    required this.id,
    required this.status,
    required this.leadCreatedAt,
    this.fullName,
    this.phone,
    this.email,
    this.source = 'facebook',
    this.campaign,
    this.notes,
    this.nextFollowUpAt,
    this.customFields = const {},
  });

  final String id;
  final String status;
  final DateTime leadCreatedAt;
  final String? fullName;
  final String? phone;
  final String? email;
  final String source;
  final String? campaign;
  final String? notes;
  final DateTime? nextFollowUpAt;
  final Map<String, dynamic> customFields;

  String get displayName => (fullName == null || fullName!.isEmpty) ? '(no name)' : fullName!;

  factory Lead.fromMap(Map<String, dynamic> m) => Lead(
        id: m['id'] as String,
        status: m['status'] as String,
        leadCreatedAt: DateTime.parse(m['lead_created_at'] as String).toLocal(),
        fullName: m['full_name'] as String?,
        phone: m['phone'] as String?,
        email: m['email'] as String?,
        source: (m['source'] as String?) ?? 'facebook',
        campaign: m['meta_campaign_name'] as String?,
        notes: m['notes'] as String?,
        nextFollowUpAt: m['next_follow_up_at'] == null
            ? null
            : DateTime.parse(m['next_follow_up_at'] as String).toLocal(),
        customFields: (m['custom_fields'] as Map?)?.cast<String, dynamic>() ?? const {},
      );
}
