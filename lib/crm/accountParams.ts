// Pure list-parameter helpers with no database access, so client components can import them.

export const ACCOUNT_PAGE_SIZES = [5, 10, 25, 50, 100] as const;
export const ACCOUNT_VIEWS = ["all", "mine", "active", "inactive", "archived"] as const;
export type AccountView = (typeof ACCOUNT_VIEWS)[number];

export const ACCOUNT_SORTS = ["name", "accountNumber", "industry", "createdAt"] as const;
export type AccountSort = (typeof ACCOUNT_SORTS)[number];

export type AccountListParams = {
  q: string;
  view: AccountView;
  page: number;
  pageSize: number;
  sort: AccountSort;
  dir: "asc" | "desc";
  ownerId: string | null;
  industry: string | null;
};

/** Reads list parameters from a URL's query string, falling back to safe defaults for anything invalid. */
export function parseAccountListParams(sp: URLSearchParams | Record<string, string | string[] | undefined>): AccountListParams {
  const get = (k: string) => {
    const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const view = (ACCOUNT_VIEWS as readonly string[]).includes(get("view")) ? (get("view") as AccountView) : "all";
  const sort = (ACCOUNT_SORTS as readonly string[]).includes(get("sort")) ? (get("sort") as AccountSort) : "name";
  const pageSizeRaw = Number(get("pageSize"));
  const pageSize = (ACCOUNT_PAGE_SIZES as readonly number[]).includes(pageSizeRaw) ? pageSizeRaw : 10;
  const page = Math.max(1, Math.floor(Number(get("page"))) || 1);
  return {
    q: get("q").trim().slice(0, 100),
    view,
    page,
    pageSize,
    sort,
    dir: get("dir") === "desc" ? "desc" : "asc",
    ownerId: get("ownerId") || null,
    industry: get("industry") || null,
  };
}

