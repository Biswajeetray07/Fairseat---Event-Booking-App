import { useQuery } from "@tanstack/react-query";
import { fetchEvent } from "./events.api";

export function useEvent(id: string) {
  return useQuery({
    queryKey: ["events", id],
    queryFn: ({ signal }) => fetchEvent(id, signal),
  });
}
