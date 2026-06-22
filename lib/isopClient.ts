import type { ApiResult } from "@/lib/api";

type MainCampusCredentials = {
  username: string;
  password: string;
};

export async function fetchMainCampusScores(credentials: MainCampusCredentials): Promise<ApiResult> {
  const { username, password } = credentials;
  const url = `/api/iaaa?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
    cache: "no-store",
  });

  const json = (await response.json().catch(() => null)) as ApiResult | null;

  if (!response.ok) {
    return {
      success: false,
      errMsg: json?.success === false && json.errMsg ? json.errMsg : `本部成绩接口返回异常（${response.status}）`,
    };
  }

  if (!json) {
    return {
      success: false,
      errMsg: "本部成绩接口返回了无法解析的内容",
    };
  }

  return json;
}
