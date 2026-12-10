import "@/lib/zod-csp";
import { z } from "zod";
import { teachingPreset } from "./teaching-rules";

// The rules for an invitation's fields with NO database in them, so the single form, the route and the bulk entry (task 0084) run the same ones.

export const inviteEmail = z
  .string({ error: "Enter an email address." })
  .trim()
  .max(254, "That email address is too long.")
  .email("Enter a valid email address.")
  .toLowerCase();

/// The database's `Role` values (a unit test pins that they are the same list).
export const ROLE_VALUES = ["ADMIN", "TEACHING_STAFF", "NON_TEACHING_STAFF", "STUDENT", "PARENT"] as const;
export const inviteRole = z.enum(ROLE_VALUES, { error: "Choose a role." });

/// One person, one role, SEVERAL branches in one request (task 0092): the most a request may name. The route's schema and the invite dialog use the same number.
export const MAX_INVITATION_BRANCHES = 10;

/// A branch id as the API takes it (the same bounds as `branchIdField` in `lib/members/http`).
export const inviteBranchId = z.string().min(1).max(64);

/// How often one invitation may be resent in five minutes, by the single Resend and by resending several (task 0156).
export const RESENDS_PER_INVITATION = 3;
/// The most invitations one resend request takes; the screen sends a longer selection in batches of this size.
export const RESEND_BATCH = 20;

/// The body of `POST /api/v1/invitations/resend`.
export const resendBody = z.strictObject({
  ids: z
    .array(z.string().min(1).max(64), { error: "Choose the invitations." })
    .min(1, "Choose at least one invitation.")
    .max(RESEND_BATCH, `Resend at most ${RESEND_BATCH} invitations at a time.`),
});

/// The body of `POST /api/v1/invitations`: `{ email, role, branchId }` (one branch, the original contract) OR `{ email, role, branchIds }` (one to ten distinct branches, task 0092), never both and
/// never neither. Strict: a key that is not named is refused. Here, with no database and no server in it, so the rules are one unit test away.
export const invitationBody = z
  .strictObject({
    email: inviteEmail,
    role: inviteRole,
    branchId: inviteBranchId.optional(),
    /// Save as a DRAFT (task 0101 D2): nothing is sent and no link exists until the draft is sent. Absent or false sends as before.
    draft: z.boolean().optional(),
    branchIds: z
      .array(inviteBranchId, { error: "Choose the branches." })
      .min(1, "Choose at least one branch.")
      .max(MAX_INVITATION_BRANCHES, `Choose at most ${MAX_INVITATION_BRANCHES} branches at a time.`)
      .optional(),
    /// The classes and subjects the person is given when they accept (task 0172): teaching staff, ONE branch (classes belong to a branch). The database checks the rest.
    teaching: teachingPreset.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.teaching !== undefined && value.branchIds !== undefined) {
      ctx.addIssue({ code: "custom", path: ["teaching"], message: "Classes and subjects can be preset for one branch only." });
    }
    if (value.branchId !== undefined && value.branchIds !== undefined) {
      ctx.addIssue({ code: "custom", path: ["branchIds"], message: "Send one branch or a list of branches, not both." });
    } else if (value.branchId === undefined && value.branchIds === undefined) {
      ctx.addIssue({ code: "custom", path: ["branchId"], message: "Choose a branch." });
    } else if (value.branchIds && new Set(value.branchIds).size !== value.branchIds.length) {
      ctx.addIssue({ code: "custom", path: ["branchIds"], message: "Choose each branch once." });
    }
  });
