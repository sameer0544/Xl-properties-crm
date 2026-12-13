import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'config.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  if (AppConfig.isConfigured) {
    await Supabase.initialize(url: AppConfig.supabaseUrl, publishableKey: AppConfig.supabasePublishableKey);
  }
  runApp(const XlCrmApp());
}

class XlCrmApp extends StatelessWidget {
  const XlCrmApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'XL Properties CRM',
      theme: ThemeData(colorSchemeSeed: const Color(0xFF0F4C81), useMaterial3: true),
      home: AppConfig.isConfigured
          ? const AuthGate()
          : const Scaffold(
              body: Center(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: Text('Missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY.\n'
                      'Build with --dart-define (see mobile/README.md).'),
                ),
              ),
            ),
    );
  }
}

/// Shows the login screen or the app depending on the auth session.
class AuthGate extends StatelessWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = Supabase.instance.client.auth;
    return StreamBuilder<AuthState>(
      stream: auth.onAuthStateChange,
      builder: (context, _) {
        final session = auth.currentSession;
        return session == null ? const LoginScreen() : HomeScreen(key: ValueKey(session.user.id));
      },
    );
  }
}
