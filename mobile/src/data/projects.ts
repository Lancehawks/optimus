import { useQuery } from "@tanstack/react-query";
import { api, withQuery } from "@/lib/api";
import type { Project } from "@/lib/types";

// Projects the member belongs to, for pickers and filters.
export function useProjects() {
  return useQuery({
    queryKey: ["projects", "list"],
    staleTime: 5 * 60_000,
    queryFn: async () =>
      (await api<{ projects: Project[] }>(withQuery("/projects", { include_archived: "false", limit: 100 }))).projects,
  });
}
