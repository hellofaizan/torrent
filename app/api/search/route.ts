import type { NextRequest } from "next/server";
import { searchAll } from "@/lib/sources";
import type { Category } from "@/lib/types";

const CATS: Category[] = ["all", "movies", "tv", "books", "audio", "apps", "games"];

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const catParam = req.nextUrl.searchParams.get("cat") as Category;
  const cat = CATS.includes(catParam) ? catParam : "all";
  if (q.length < 2) return Response.json({ results: [], errors: [] });
  const out = await searchAll(q.slice(0, 120), cat);
  return Response.json(out);
}
