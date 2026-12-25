import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RETRY_SAFELY } from "../../lib/retry";
import { fetchDemo, startDemo } from "./demo.api";

const DEMO_KEY = ["demo"];

/** The latest run. Someone else may have started it, and then everyone watches the same one. */
export function useDemo() {
  return useQuery({
    queryKey: DEMO_KEY,
    queryFn: ({ signal }) => fetchDemo(signal),
    staleTime: 0,
    refetchInterval: (query) => (query.state.data?.run?.isRunning ? 1_000 : 10_000),
  });
}

export function useStartDemo() {
  const queryClient = useQueryClient();
  return useMutation({
    // Starting twice only shows the run that is already going on
    ...RETRY_SAFELY,
    mutationFn: startDemo,
    onMutate: () => queryClient.cancelQueries({ queryKey: DEMO_KEY }),
    onSuccess: (demo) => queryClient.setQueryData(DEMO_KEY, demo),
    onError: () => queryClient.invalidateQueries({ queryKey: DEMO_KEY }),
  });
}
