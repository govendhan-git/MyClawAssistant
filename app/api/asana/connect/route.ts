import { type NextRequest } from "next/server";
import { saveAsanaToken } from "@/lib/asana";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get("token");

  if (!token) {
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Connect Asana - myClaw</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 480px; margin: 80px auto; padding: 0 24px; }
    h1 { font-size: 1.5rem; font-weight: 600; }
    label { display: block; margin-top: 20px; font-size: 0.875rem; font-weight: 500; }
    input { width: 100%; padding: 10px 12px; border: 1px solid #d1d5db; border-radius: 8px; margin-top: 6px; font-size: 0.875rem; box-sizing: border-box; }
    button { margin-top: 20px; padding: 10px 20px; background: #18181b; color: #fff; border: none; border-radius: 8px; font-size: 0.875rem; cursor: pointer; width: 100%; }
    button:hover { background: #3f3f46; }
    p.hint { font-size: 0.75rem; color: #6b7280; margin-top: 8px; }
  </style>
</head>
<body>
  <h1>Connect Asana</h1>
  <p>Enter your Asana personal access token to connect myClaw to your tasks.</p>
  <form method="GET" action="/api/asana/connect">
    <label for="token">Asana API Token</label>
    <input id="token" name="token" type="text" placeholder="0/1234...:token" required />
    <p class="hint">Create this in Asana Developer Console under Personal Access Tokens.</p>
    <button type="submit">Save &amp; Connect</button>
  </form>
</body>
</html>`;
    return new Response(html, { headers: { "Content-Type": "text/html" } });
  }

  try {
    await saveAsanaToken(token);
    return Response.redirect(new URL("/?connected=asana", request.url));
  } catch {
    return Response.redirect(new URL("/?error=asana_save_failed", request.url));
  }
}
