import { Badge } from "../../components/ui/Badge";
import type { EventStatus } from "./organizer.types";

export function EventStatusBadge({ status }: { status: EventStatus }) {
  return status === "PUBLISHED" ? (
    <Badge tone="success">Published</Badge>
  ) : (
    <Badge tone="warning">Draft</Badge>
  );
}
