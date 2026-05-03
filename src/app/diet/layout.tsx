import Sidebar from "@/components/Sidebar";

export default function DietLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="os-shell">
      <Sidebar />
      <main className="os-main">{children}</main>
    </div>
  );
}
