'use server';

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";

export async function updateUsername(username: string) {
  const user = await getCurrentUser();
  if (!user?.id) {
    throw new Error("Not authenticated");
  }

  const cleaned = username.trim();
  if (!cleaned) {
    throw new Error("Username is required");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { username: cleaned },
  });

  revalidatePath("/");
  revalidatePath("/leaderboard");
  revalidatePath("/portfolios");
}
