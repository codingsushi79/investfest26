import { NextResponse } from "next/server";
import { getCurrentUser, type User } from "./auth-utils";
import { isOperator } from "./corp-server";

/** The signed-in operator, or a response to send back instead. */
export async function requireOperator(): Promise<
  { user: User; response?: never } | { user?: never; response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return { response: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) };
  }
  if (!isOperator(user)) {
    return { response: NextResponse.json({ error: "Operator only" }, { status: 403 }) };
  }
  return { user };
}
