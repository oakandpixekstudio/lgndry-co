import type { Metadata } from "next";
import { getStaffContext } from "@/features/auth/staff";
import { SettingsDashboard } from "@/features/settings/components/settings-dashboard";
import { loadSettingsFacts } from "@/features/settings/facts";

export const metadata: Metadata = { title: "Settings" };

/** The designed Settings screen. Signed in: the same design, showing only real facts. Otherwise the sample screen. */
export default async function SettingsPage() {
  const context = await getStaffContext();
  if (context.status !== "ok") return <SettingsDashboard />;
  return <SettingsDashboard live={await loadSettingsFacts(context.staff)} />;
}
