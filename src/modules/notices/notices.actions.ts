"use server";

import { revalidatePath } from "next/cache";
import { formString, runAction, type ActionState } from "@/web/server/action";
import { getServices } from "@/web/server/container";
import { requireActor } from "@/web/server/session";

/** Pins (`pin=1`) or unpins a notice for the whole organization. */
export async function togglePinAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { actor } = await requireActor();
  const noticeId = formString(form, "noticeId");
  const pin = formString(form, "pin") === "1";
  return runAction(
    async () => {
      const notices = getServices().notices;
      if (pin) await notices.pinNotice(actor, noticeId);
      else await notices.unpinNotice(actor, noticeId);
      revalidatePath("/radar");
      revalidatePath(`/radar/${noticeId}`);
    },
    pin ? "Licitação fixada para a organização." : "Licitação desafixada.",
  );
}
