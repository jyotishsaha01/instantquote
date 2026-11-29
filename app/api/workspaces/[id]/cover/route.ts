import { workspaceImageHandlers } from "../../../../../src/server/workspace-brand-image";

export const runtime = "nodejs";
export const { GET, POST, DELETE } = workspaceImageHandlers("cover");
