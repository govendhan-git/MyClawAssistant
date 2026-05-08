import { type NextRequest } from "next/server";
import { createOAuth2Client, saveToken } from "@/lib/gmail";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error");

  if (error) {
    return Response.redirect(new URL("/?error=gmail_denied", request.url));
  }

  if (!code) {
    return Response.redirect(new URL("/?error=gmail_no_code", request.url));
  }

  try {
    const client = createOAuth2Client();
    const { tokens } = await client.getToken(code);
    await saveToken(tokens);
    return Response.redirect(new URL("/?connected=gmail", request.url));
  } catch {
    return Response.redirect(new URL("/?error=gmail_token_exchange", request.url));
  }
}
