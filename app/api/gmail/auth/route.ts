import { getAuthUrl } from "@/lib/gmail";

export function GET() {
  const url = getAuthUrl();
  return Response.redirect(url);
}
