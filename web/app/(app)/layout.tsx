import Link from "next/link";
import { requireProfile } from "@/lib/auth";
import { signOut } from "@/app/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requireProfile();
  const isAdmin = profile.role === "admin";

  return (
    <div className="shell">
      <nav className="sidebar">
        <div className="brand">XL Properties</div>
        {isAdmin && <Link href="/dashboard">Dashboard</Link>}
        <Link href="/leads">{isAdmin ? "Leads" : "My leads"}</Link>
        {isAdmin && <Link href="/live-map">Live map</Link>}
        {isAdmin && <Link href="/reports">Reports</Link>}
        {isAdmin && <Link href="/team">Team</Link>}
        <div className="spacer" />
        <div className="me">{profile.full_name} · {profile.role}</div>
        <form action={signOut}>
          <button className="secondary" style={{ width: "100%" }}>Sign out</button>
        </form>
      </nav>
      <main>{children}</main>
    </div>
  );
}
