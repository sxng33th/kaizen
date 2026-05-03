"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  {
    section: "Modules",
    items: [
      { href: "/diet", label: "Diet", icon: "🥗" },
      { href: "/work", label: "Work", icon: "💼", soon: true },
      { href: "/activity", label: "Activity", icon: "🏃", soon: true },
      { href: "/ideas", label: "Ideas", icon: "💡", soon: true },
    ],
  },
  {
    section: "Diet",
    items: [
      { href: "/diet", label: "This Week", icon: "📅" },
      { href: "/diet/grocery", label: "Grocery List", icon: "🛒" },
      { href: "/diet/log", label: "Food Log", icon: "📝" },
      { href: "/diet/insights", label: "AI Insights", icon: "✨" },
    ],
  },
  {
    section: "System",
    items: [
      { href: "/diet/setup", label: "Profile", icon: "👤" },
    ],
  },
];

export default function Sidebar() {
  const pathname = usePathname();

  const isActive = (href: string) => {
    if (href === "/diet") return pathname === "/diet";
    return pathname.startsWith(href);
  };

  return (
    <aside className="os-sidebar">
      <div className="sidebar-logo">
        <div className="sidebar-logo-mark">K</div>
        <div>
          <div className="sidebar-logo-text">Kaizen OS</div>
          <div className="sidebar-logo-tagline">Personal System</div>
        </div>
      </div>

      <nav className="sidebar-nav">
        {NAV.map((group) => (
          <div key={group.section}>
            <div className="sidebar-section-label">{group.section}</div>
            {group.items.map((item) => (
              <Link
                key={item.href}
                href={"soon" in item && item.soon ? "#" : item.href}
                className={`sidebar-nav-item${isActive(item.href) ? " active" : ""}${"soon" in item && item.soon ? " soon" : ""}`}
                style={("soon" in item && item.soon) ? { opacity: 0.4, pointerEvents: "none" } : {}}
              >
                <span style={{ fontSize: 16 }}>{item.icon}</span>
                <span>{item.label}</span>
                {"soon" in item && item.soon && (
                  <span style={{ marginLeft: "auto", fontSize: 10, background: "var(--bg-elevated)", padding: "1px 6px", borderRadius: 99, color: "var(--text-muted)" }}>
                    Soon
                  </span>
                )}
              </Link>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-footer" style={{ fontSize: 11, color: "var(--text-muted)" }}>
        <div>Kaizen v0.1.0</div>
        <div style={{ marginTop: 2, opacity: 0.6 }}>Data-first · AI-native</div>
      </div>
    </aside>
  );
}
