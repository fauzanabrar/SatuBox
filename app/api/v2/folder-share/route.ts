import { NextRequest } from "next/server";
import userServices from "@/services/userServices";
import { protectedRoute } from "@/lib/api/middleware";
import {
  successResponse,
  badRequestResponse,
  notFoundResponse,
} from "@/lib/api/response-helpers";
import {
  parseAndValidateBody,
  validationErrorResponse,
} from "@/lib/api/validation";

export const GET = protectedRoute(async (request, context) => {
  const userProfile = await userServices.ensureProfile(
    context.session!.username,
  );

  return successResponse({
    sharedWithUsernames: userProfile.shared_with_usernames ?? [],
  });
});

export const POST = protectedRoute(async (request, context) => {
  const validation = await parseAndValidateBody<{ username: string }>(request, [
    "username",
  ]);

  if (!validation.success) {
    return validationErrorResponse(validation.error, validation.field);
  }

  const { username } = validation.data;

  if (username === context.session!.username) {
    return badRequestResponse("Cannot share with yourself");
  }

  const targetUser = await userServices.getByUsername(username);
  if (!targetUser) {
    return notFoundResponse("User not found");
  }

  const rootFolderId = await userServices.ensureRootFolder(
    context.session!.username,
  );

  await userServices.addSharedRootFolder(username, rootFolderId);
  await userServices.addSharedWithUsername(context.session!.username, username);

  return successResponse(undefined, "success", 200);
});

export const DELETE = protectedRoute(async (request, context) => {
  const validation = await parseAndValidateBody<{ username: string }>(request, [
    "username",
  ]);

  if (!validation.success) {
    return validationErrorResponse(validation.error, validation.field);
  }

  const { username } = validation.data;

  const rootFolderId = await userServices.ensureRootFolder(
    context.session!.username,
  );

  await userServices.removeSharedRootFolder(username, rootFolderId);
  await userServices.removeSharedWithUsername(
    context.session!.username,
    username,
  );

  return successResponse(undefined, "success", 200);
});
