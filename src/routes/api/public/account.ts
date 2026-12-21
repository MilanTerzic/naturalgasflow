import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiGet, apiHandlers } from "@/lib/api-route";

export const Route = createFileRoute("/api/public/account")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "getAccount",
        output: z.object({
          email: z.string(),
          status: z.enum(["pending", "approved", "rejected", "disabled"]),
          role: z.enum(["admin", "user"]),
        }),
        handler: async ({ userId }) => {
          const { phoneAccess } = await import("@/lib/app-access.server");
          const access = await phoneAccess(userId);
          return { email: access.email, status: access.status, role: access.role };
        },
      }),
    ),
  },
});
