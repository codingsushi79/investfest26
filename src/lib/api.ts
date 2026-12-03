import { NextResponse } from "next/server";
import { z } from "zod";
import { MarketError } from "./market";

/** Turn anything a route throws into the right JSON response. */
export function apiError(error: unknown, context: string) {
  if (error instanceof MarketError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof z.ZodError) {
    return NextResponse.json(
      { error: error.issues[0]?.message ?? "Invalid input", details: error.issues },
      { status: 400 }
    );
  }
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith("Feature disabled")) {
    return NextResponse.json({ error: message }, { status: 404 });
  }
  console.error(`${context}:`, error);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}
