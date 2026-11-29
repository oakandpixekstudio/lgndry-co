import "server-only";

import { ROLE_LABEL, type StaffMember, type StaffRole } from "@/features/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * The real facts the designed Settings screen shows once signed in. Anything the studio has not decided yet is left
 * empty (the screen says "Not set"), never filled with an example. No key or secret is ever read into this object:
 * connections are judged only by whether their setting exists on the server.
 */
export interface SettingsFacts {
  me: { name: string; email: string; roleLabel: string; role: StaffRole };
  workspace: { name: string; legalName: string | null; timezone: string; currency: string; vatSet: boolean } | null;
  /** The team, read with the server key. Only the owner gets it; `note` explains when it is missing. */
  team: { members: Array<{ email: string; role: string; active: boolean; joined: string }> } | { note: string };
  connections: Array<{ name: string; kind: string; state: "Connected" | "Not set up" | "Waiting"; detail: string }>;
  /** The website's address for instant refresh, host only (never the secret). Null when not set up. */
  refreshHost: string | null;
}

const has = (name: string) => Boolean(process.env[name] && !process.env[name]!.startsWith("your-"));

export async function loadSettingsFacts(staff: StaffMember): Promise<SettingsFacts> {
  const manager = staff.role === "owner" || staff.role === "studio_manager";
  const supabase = await createSupabaseServerClient();

  let workspace: SettingsFacts["workspace"] = null;
  if (supabase && manager) {
    const { data } = await supabase.from("workspaces").select("name, legal_name, timezone, currency, tax_config_json").eq("id", staff.workspaceId).maybeSingle();
    if (data) workspace = { name: data.name, legalName: data.legal_name, timezone: data.timezone, currency: data.currency, vatSet: data.tax_config_json !== null };
  }

  let team: SettingsFacts["team"] = { note: "Only the studio owner can see the full team." };
  if (staff.role === "owner") {
    const admin = createSupabaseAdminClient();
    if (!admin) team = { note: "Listing the team needs the server key (SUPABASE_SERVICE_ROLE_KEY) on this project." };
    else {
      const [memberships, users] = await Promise.all([
        admin.from("workspace_memberships").select("user_id, role, active, joined_at").eq("workspace_id", staff.workspaceId).order("joined_at"),
        admin.auth.admin.listUsers({ page: 1, perPage: 200 }),
      ]);
      if (memberships.error || users.error) team = { note: "The team could not be loaded right now." };
      else {
        const emails = new Map(users.data.users.map((user) => [user.id, user.email ?? "No email"]));
        team = {
          members: (memberships.data ?? []).map((row) => ({
            email: emails.get(row.user_id as string) ?? "Unknown user", role: ROLE_LABEL[row.role as StaffRole] ?? String(row.role), active: Boolean(row.active), joined: row.joined_at as string,
          })),
        };
      }
    }
  }

  let refreshHost: string | null = null;
  if (has("STOREFRONT_REVALIDATE_URL") && has("REVALIDATE_SECRET")) {
    try {
      refreshHost = new URL(process.env.STOREFRONT_REVALIDATE_URL!).host;
    } catch {
      refreshHost = null;
    }
  }

  return {
    me: { name: staff.name, email: staff.email, roleLabel: staff.roleLabel, role: staff.role },
    workspace,
    team,
    connections: [
      { name: "Supabase", kind: "Database and sign-in", state: has("NEXT_PUBLIC_SUPABASE_URL") ? "Connected" : "Not set up", detail: "Records, staff sign-in and files" },
      { name: "Image processing", kind: "Uploads and file tidy-up", state: has("SUPABASE_SERVICE_ROLE_KEY") ? "Connected" : "Not set up", detail: "Turns uploads into web-sized copies" },
      { name: "Website refresh", kind: "Catalogue to website", state: refreshHost ? "Connected" : "Not set up", detail: refreshHost ? `Refreshes ${refreshHost}` : "The website catches up within minutes" },
      { name: "Resend", kind: "Email sending", state: "Waiting", detail: "Waiting for the client's account and a verified sender" },
      { name: "Payments", kind: "Online payment", state: "Waiting", detail: "No provider chosen yet" },
    ],
    refreshHost,
  };
}
