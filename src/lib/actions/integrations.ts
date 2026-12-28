"use server";

import { revalidatePath } from "next/cache";
import { requireUser, guard, type ActionResult } from "./helpers";
import { runConnector, isConnectorLive } from "@/lib/integrations/orchestrator";
import { getGoogleAccessToken } from "@/lib/integrations/google/client";
import { getDriveFolder } from "@/lib/integrations/google/drive";
import { parseFolderId } from "@/lib/integrations/normalize/drive";
import type { SyncConnector } from "@/lib/types/database";

/** Disconnect Google: remove the stored grant for the current user. */
export async function disconnectGoogle() {
  return guard(async () => {
    const { supabase, user } = await requireUser();
    const { error } = await supabase
      .from("integration_accounts")
      .delete()
      .eq("user_id", user.id)
      .eq("provider", "google");
    if (error) throw new Error(error.message);
    revalidatePath("/settings");
  });
}

/** Run a connector sync now for the signed-in user (same code n8n calls). */
export async function syncNow(
  connector: SyncConnector,
): Promise<ActionResult & { remaining?: number }> {
  let remaining: number | undefined;
  const result = await guard(async () => {
    const { user } = await requireUser();
    if (!isConnectorLive(connector)) {
      throw new Error("This connector isn't live yet.");
    }
    ({ remaining } = await runConnector(connector, user.id));
    revalidatePath("/settings");
    revalidatePath("/meetings");
    revalidatePath("/documents");
    revalidatePath("/dashboard");
  });
  return { ...result, remaining };
}

/** Choose the one Drive folder that gets synced. */
export async function saveDriveFolder(link: string): Promise<ActionResult> {
  return guard(async () => {
    const { supabase, user } = await requireUser();
    const folderId = parseFolderId(link);
    if (!folderId) throw new Error("Paste a link to a Google Drive folder.");
    const token = await getGoogleAccessToken(user.id);
    const folder = await getDriveFolder(token, folderId);
    const { error } = await supabase.from("sync_state").upsert(
      {
        user_id: user.id,
        connector: "gdrive",
        config: { folderId: folder.id, folderName: folder.name },
      },
      { onConflict: "user_id,connector" },
    );
    if (error) throw new Error(error.message);
    revalidatePath("/settings");
  });
}
