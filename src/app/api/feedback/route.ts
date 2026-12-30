import { NextResponse } from "next/server";
import {
  FEEDBACK_MAX_INDEX_ENTRIES,
  getFeedbackStorageAdapter,
  hashFeedbackSecret,
  safeEqualHex,
} from "@/lib/feedback/feedback-store";
import {
  createFeedbackSchema,
  summarizeFeedbackEntries,
  updateFeedbackSchema,
} from "@/lib/feedback/feedback-types";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
};

function extractClientIpHash(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const rawIp =
    forwardedFor?.split(",")[0]?.trim() || realIp?.trim() || "unknown";
  return hashFeedbackSecret(`hts-fb-ip:${rawIp}`);
}

function authorizeAdminRequest(
  request: Request
): { ok: true } | { ok: false; status: 401 | 503; error: string } {
  const configuredToken = (process.env.FEEDBACK_ADMIN_TOKEN ?? "").trim();

  if (!configuredToken) {
    if (process.env.NODE_ENV === "production") {
      return {
        ok: false,
        status: 503,
        error: "Feedback admin access is not configured.",
      };
    }
    return { ok: true };
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const providedToken = match?.[1]?.trim() ?? "";

  if (
    !providedToken ||
    !safeEqualHex(
      hashFeedbackSecret(providedToken),
      hashFeedbackSecret(configuredToken)
    )
  ) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  return { ok: true };
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = createFeedbackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid feedback payload.",
        issues: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const data = parsed.data;

  // Honeypot field filled by automated bots: silently succeed without persisting
  if (data.website && data.website.trim().length > 0) {
    const nowIso = new Date().toISOString();
    return NextResponse.json(
      {
        id: "fb_ignored_bot_submission",
        editToken: null,
        entry: {
          id: "fb_ignored_bot_submission",
          rating: data.rating,
          topics: [],
          comment: null,
          scheduleId: data.scheduleId,
          tournamentTitle: data.tournamentTitle,
          platform: data.platform,
          surface: data.surface,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  }

  const adapter = getFeedbackStorageAdapter();
  const ipHash = extractClientIpHash(request);
  const rate = await adapter.checkRateLimit(ipHash);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many feedback submissions. Please try again later." },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(rate.retryAfterSeconds),
        },
      }
    );
  }

  try {
    const result = await adapter.createEntry(data);
    console.log(
      JSON.stringify({
        event: "user_feedback_submitted",
        id: result.id,
        rating: result.entry.rating,
        topics: result.entry.topics,
        hasComment: Boolean(result.entry.comment),
        scheduleId: result.entry.scheduleId,
        platform: result.entry.platform,
        surface: result.entry.surface,
        deduplicated: result.deduplicated,
      })
    );

    return NextResponse.json(
      {
        id: result.id,
        editToken: result.editToken,
        entry: result.entry,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: "Failed to save feedback.",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = updateFeedbackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid feedback update payload.",
        issues: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const adapter = getFeedbackStorageAdapter();
  try {
    const result = await adapter.updateEntry(parsed.data);
    if (!result.ok) {
      if (result.reason === "not_found") {
        return NextResponse.json(
          { error: "Feedback entry not found." },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        {
          error:
            result.reason === "expired"
              ? "Feedback edit window has expired."
              : "Invalid edit token.",
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    console.log(
      JSON.stringify({
        event: "user_feedback_updated",
        id: result.entry.id,
        rating: result.entry.rating,
        topics: result.entry.topics,
        hasComment: Boolean(result.entry.comment),
        scheduleId: result.entry.scheduleId,
      })
    );

    return NextResponse.json(
      { entry: result.entry },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: "Failed to update feedback.",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function GET(request: Request) {
  const auth = authorizeAdminRequest(request);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  const url = new URL(request.url);
  const rawLimit = Number.parseInt(url.searchParams.get("limit") ?? "50", 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(200, rawLimit))
    : 50;
  const scheduleId = url.searchParams.get("scheduleId")?.trim() || null;

  const adapter = getFeedbackStorageAdapter();
  try {
    const allMatching = await adapter.listEntries({
      limit: FEEDBACK_MAX_INDEX_ENTRIES,
      scheduleId,
    });
    const summary = summarizeFeedbackEntries(allMatching);
    const items = allMatching.slice(0, limit);

    return NextResponse.json(
      { summary, items },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: "Failed to load feedback.",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
