import { z } from "zod";
import type { PlatformStyle } from "@/lib/types";

export const FEEDBACK_TOPICS = [
  { id: "standings", label: "Standings" },
  { id: "live-scores", label: "Live scores" },
  { id: "tie-breakers", label: "Tie-breakers" },
  { id: "schedule", label: "Schedule" },
  { id: "offline-speed", label: "Speed / offline" },
] as const;

export type FeedbackTopic = (typeof FEEDBACK_TOPICS)[number]["id"];

export const FEEDBACK_TOPIC_IDS: readonly FeedbackTopic[] = FEEDBACK_TOPICS.map(
  (t) => t.id
);

export type FeedbackSurface = "inline" | "settings";

export const MAX_FEEDBACK_COMMENT_LENGTH = 500;
export const MAX_TOURNAMENT_TITLE_LENGTH = 120;
export const MAX_CLIENT_SUBMISSION_ID_LENGTH = 64;
export const FEEDBACK_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface PublicFeedbackEntry {
  id: string;
  rating: 1 | 2 | 3 | 4 | 5;
  topics: FeedbackTopic[];
  comment: string | null;
  scheduleId: string | null;
  tournamentTitle: string | null;
  platform: PlatformStyle;
  surface: FeedbackSurface;
  createdAt: string;
  updatedAt: string;
}

export interface StoredFeedbackEntry extends PublicFeedbackEntry {
  editTokenHash: string;
  clientSubmissionId?: string | null;
}

export interface FeedbackSummary {
  totalCount: number;
  averageRating: number | null;
  withCommentCount: number;
  distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
  topicCounts: Record<FeedbackTopic, number>;
}

const feedbackTopicEnum = z.enum([
  "standings",
  "live-scores",
  "tie-breakers",
  "schedule",
  "offline-speed",
]);

const feedbackRatingSchema = z
  .number()
  .int()
  .min(1)
  .max(5) as z.ZodType<1 | 2 | 3 | 4 | 5>;

const normalizedTopicsSchema = z
  .array(feedbackTopicEnum)
  .max(FEEDBACK_TOPICS.length)
  .transform((items) => Array.from(new Set(items)));

const normalizedCommentSchema = z
  .string()
  .max(MAX_FEEDBACK_COMMENT_LENGTH)
  .transform((val) => {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

export const createFeedbackSchema = z.object({
  rating: feedbackRatingSchema,
  topics: normalizedTopicsSchema.optional().default([]),
  comment: normalizedCommentSchema.nullable().optional().default(null),
  scheduleId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,32}$/)
    .nullable()
    .optional()
    .default(null),
  tournamentTitle: z
    .string()
    .trim()
    .max(MAX_TOURNAMENT_TITLE_LENGTH)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  platform: z.enum(["ios", "material3", "web"]).optional().default("web"),
  surface: z.enum(["inline", "settings"]).optional().default("inline"),
  clientSubmissionId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{8,64}$/)
    .nullable()
    .optional()
    .default(null),
  website: z.string().max(200).optional().default(""),
});

export type CreateFeedbackInput = z.infer<typeof createFeedbackSchema>;

export const updateFeedbackSchema = z
  .object({
    id: z
      .string()
      .trim()
      .regex(/^fb_[a-zA-Z0-9_-]{8,64}$/),
    editToken: z
      .string()
      .trim()
      .min(16)
      .max(128),
    rating: feedbackRatingSchema.optional(),
    topics: normalizedTopicsSchema.optional(),
    comment: normalizedCommentSchema.nullable().optional(),
  })
  .refine(
    (data) =>
      data.rating !== undefined ||
      data.topics !== undefined ||
      data.comment !== undefined,
    {
      message: "At least one of rating, topics, or comment must be provided.",
    }
  );

export type UpdateFeedbackInput = z.infer<typeof updateFeedbackSchema>;

export function stripPrivateFeedbackFields(
  entry: StoredFeedbackEntry
): PublicFeedbackEntry {
  return {
    id: entry.id,
    rating: entry.rating,
    topics: [...entry.topics],
    comment: entry.comment,
    scheduleId: entry.scheduleId,
    tournamentTitle: entry.tournamentTitle,
    platform: entry.platform,
    surface: entry.surface,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

export function summarizeFeedbackEntries(
  entries: PublicFeedbackEntry[]
): FeedbackSummary {
  const distribution: Record<"1" | "2" | "3" | "4" | "5", number> = {
    "1": 0,
    "2": 0,
    "3": 0,
    "4": 0,
    "5": 0,
  };
  const topicCounts: Record<FeedbackTopic, number> = {
    standings: 0,
    "live-scores": 0,
    "tie-breakers": 0,
    schedule: 0,
    "offline-speed": 0,
  };

  let ratingSum = 0;
  let withCommentCount = 0;

  for (const entry of entries) {
    ratingSum += entry.rating;
    const key = String(entry.rating) as "1" | "2" | "3" | "4" | "5";
    distribution[key] += 1;
    if (entry.comment && entry.comment.trim().length > 0) {
      withCommentCount += 1;
    }
    for (const topic of entry.topics) {
      if (topic in topicCounts) {
        topicCounts[topic] += 1;
      }
    }
  }

  const totalCount = entries.length;
  const averageRating =
    totalCount > 0 ? Math.round((ratingSum / totalCount) * 100) / 100 : null;

  return {
    totalCount,
    averageRating,
    withCommentCount,
    distribution,
    topicCounts,
  };
}
