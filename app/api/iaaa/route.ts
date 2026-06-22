import { NextRequest } from "next/server";

// TODO: 临时禁用 SSL 证书验证，测试完成后删除
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const MOD_ID = "myScore";
const PORTAL_LOGIN_URL = "https://portal.pku.edu.cn/publicQuery/ssoLogin.do";
const REDIR_URL = `${PORTAL_LOGIN_URL}?moduleID=${MOD_ID}`;
const SCORE_URL = "https://portal.pku.edu.cn/publicQuery/ctrl/topic/myScore/retrScores.do";

function parseCookies(response: Response) {
  const raw = response.headers.get("set-cookie");
  if (raw === null) {
    return "";
  }

  return raw
    .split(", ")
    .map((entry) => {
      const parts = entry.split(";");
      return parts[0];
    })
    .join("; ");
}

function buildPortalTokenUrl(token: string) {
  const url = new URL(PORTAL_LOGIN_URL);
  url.searchParams.set("moduleID", MOD_ID);
  url.searchParams.set("token", token);
  return url.toString();
}

function extractPortalError(html: string) {
  const messageMatch = html.match(/信息：\s*([^<]+)/);
  if (messageMatch?.[1]) {
    return messageMatch[1].trim();
  }
  if (html.includes("错误信息_E99")) {
    return "Portal SSO 返回 E99";
  }
  return null;
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const username = url.searchParams.get("username");
  const password = url.searchParams.get("password");

  if (!username || !password) {
    return new Response(null, { status: 400 });
  }

  const iaaaParams = new URLSearchParams();
  iaaaParams.set("appid", "portalPublicQuery");
  iaaaParams.set("userName", username);
  iaaaParams.set("password", password);
  iaaaParams.set("redirUrl", REDIR_URL);

  const loginResponse = await fetch(
    "https://iaaa.pku.edu.cn/iaaa/oauthlogin.do",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: iaaaParams.toString(),
    },
  );

  const loginJson = await loginResponse.json().catch(() => null);

  if (!loginJson || typeof loginJson !== "object") {
    return Response.json(
      {
        success: false,
        errMsg: `IAAA 返回了无法解析的内容（${loginResponse.status}）`,
      },
      { status: 502 },
    );
  }

  if (!loginJson.success) {
    return Response.json(
      {
        success: false,
        errMsg: loginJson.errors?.msg ?? "IAAA 登录失败",
      },
      { status: 403 },
    );
  }

  if (typeof loginJson.token !== "string" || !loginJson.token) {
    return Response.json(
      {
        success: false,
        errMsg: "IAAA 登录成功但未返回 token",
      },
      { status: 502 },
    );
  }

  const portalResponse = await fetch(
    buildPortalTokenUrl(loginJson.token),
    {
      redirect: "manual",
    },
  );
  const cookie = parseCookies(portalResponse);
  const portalText = await portalResponse.text();
  const portalError = extractPortalError(portalText);

  if (portalError) {
    return Response.json(
      {
        success: false,
        errMsg: `Portal SSO 登录失败：${portalError}`,
      },
      { status: 502 },
    );
  }

  if (!cookie) {
    return Response.json(
      {
        success: false,
        errMsg: "Portal login 未返回 cookie",
      },
      { status: 503 },
    );
  }

  const scoresResponse = await fetch(
    SCORE_URL,
    {
      headers: {
        cookie,
      },
    },
  );

  const rawText = await scoresResponse.text();

  try {
    const result = JSON.parse(rawText);
    if (
      result?.cjxx &&
      Array.isArray(result.cjxx) &&
      result.cjxx.every((item: unknown) => typeof item === "object" && item)
    ) {
      if (result.cjxx.some((item: { list?: unknown }) => Array.isArray(item.list))) {
        result.cjxx = result.cjxx.flatMap((item: { list?: unknown[] }) =>
          Array.isArray(item.list) ? item.list : [],
        );
      }
    }

    return Response.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json(
        {
          success: false,
          errMsg: `Portal respond with non-JSON content: ${rawText}`,
        },
        { status: 502 },
      );
    }
    return Response.json(
      {
        success: false,
        errMsg: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}
