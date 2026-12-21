import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth";
import { executeMcpTool, MCP_TOOLS } from "@/lib/mcp-tools";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const SERVER_INFO = {
  name: "twiggy-genie-mcp",
  version: "1.0.0",
};

const PROTOCOL_VERSION = "2025-03-26";

/**
 * Remote Streamable HTTP MCP endpoint at /mcp.
 * Authenticated per user via Authorization: Bearer <token>.
 */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32001,
          message: "Unauthorized. Provide a valid Authorization: Bearer <token> header.",
        },
      },
      { status: 401 }
    );
  }

  let body: JsonRpcRequest;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON body." },
      },
      { status: 400 }
    );
  }

  const id = body.id ?? null;
  const method = body.method;

  if (!method) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: { code: -32600, message: "Invalid Request: missing method." },
      },
      { status: 400 }
    );
  }

  // Notifications don't require a response body
  if (method === "notifications/initialized" || method.startsWith("notifications/")) {
    return new NextResponse(null, { status: 202 });
  }

  if (method === "initialize") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: SERVER_INFO,
      },
    });
  }

  if (method === "ping") {
    return NextResponse.json({ jsonrpc: "2.0", id, result: {} });
  }

  if (method === "tools/list") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (method === "tools/call") {
    const toolName = String(body.params?.name ?? "");
    const toolArgs = body.params?.arguments ?? {};
    const { result, isError } = await executeMcpTool(user, toolName, toolArgs);

    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
        structuredContent: result,
        isError: Boolean(isError),
      },
    });
  }

  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    },
    { status: 404 }
  );
}

/**
 * Simple GET health/info response for MCP discovery checks.
 */
export async function GET() {
  return NextResponse.json({
    server: SERVER_INFO,
    protocolVersion: PROTOCOL_VERSION,
    transport: "streamable-http",
    auth: "Authorization: Bearer <token>",
    tools: MCP_TOOLS.map((t) => t.name),
  });
}
