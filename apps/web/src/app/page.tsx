import { AppHeader } from "@/components/app-header";
import { Dashboard } from "@/components/dashboard";

export default function Home() {
  return (
    <div className="min-h-screen">
      <AppHeader />
      <Dashboard />
    </div>
  );
}
