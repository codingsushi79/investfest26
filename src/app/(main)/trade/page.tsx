import { redirect } from "next/navigation";

/** Trading moved to the live market. */
export default function TradePage() {
  redirect("/markets");
}
