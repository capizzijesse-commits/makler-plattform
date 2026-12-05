import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser } from "@/lib/session";

export async function POST(request: NextRequest) {
  const reply = (status: number, error?: string) => NextResponse.json(
    { success: status === 200, ...(error ? { error } : {}) },
    { status, headers: { "Cache-Control": "no-store" } },
  );
  if (request.headers.get("origin") !== request.nextUrl.origin) return reply(403, "INVALID_ORIGIN");
  const user = await getAuthenticatedUser(request);
  if (!user) return reply(401, "UNAUTHORIZED");
  const body = await request.json().catch(() => null);
  if (typeof body?.connectionId !== "string" || !body.connectionId.trim()) {
    return reply(400, "CONNECTION_ID_REQUIRED");
  }

  try {
    const outcome = await prisma.$transaction(async tx => {
      const connection = await tx.socialConnection.findFirst({
        where: { id: body.connectionId, userId: user.id, provider: "meta",
          channel: { in: ["facebook_page", "instagram_business"] } },
      });
      if (!connection) return "not_found";
      const target = { connectionId: connection.id, userId: user.id };
      if (await tx.socialPublishJob.count({ where: { ...target, status: "processing" } })) return "busy";
      await tx.socialPublishJob.updateMany({
        where: { ...target, status: { in: ["draft", "scheduled", "queued"] } },
        data: { status: "cancelled" },
      });
      await tx.socialConnection.update({ where: { id: connection.id }, data: { status: "revoked" } });

      const subject = connection.channel === "facebook_page" ? connection.externalAccountId : connection.externalParentId;
      const owner = { userId: user.id, provider: "meta", environment: connection.environment };
      if (subject && !(await tx.socialConnection.count({
        where: { ...owner, status: { not: "revoked" }, OR: [
          { channel: "facebook_page", externalAccountId: subject },
          { channel: "instagram_business", externalParentId: subject },
        ] },
      }))) {
        await tx.socialCredential.deleteMany({ where: { ...owner, externalSubjectId: subject } });
      }
      return "done";
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (outcome === "not_found") return reply(404, "CONNECTION_NOT_FOUND");
    if (outcome === "busy") return reply(409, "PUBLISH_IN_PROGRESS");
    return reply(200);
  } catch {
    return reply(409, "DISCONNECT_RETRY_REQUIRED");
  }
}
