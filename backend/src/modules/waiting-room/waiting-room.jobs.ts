import { Lease } from "../../lib/lease.js";
import { logger } from "../../lib/logger.js";
import { repeat } from "../../lib/repeat.js";
import { CHECK_INTERVAL_MS, LEADER_JOB, LEADER_SECONDS } from "./waiting-room.constants.js";
import { waitingRoomRepository } from "./waiting-room.repository.js";
import { waitingRoomService } from "./waiting-room.service.js";

/**
 * Lets people into every event that has room, if this server leads or can become the leader.
 * Two leaders would do no harm, because the database refuses the older one. Having one saves work.
 */
export async function runWaitingRooms(lease: Lease): Promise<void> {
  const eventIds = await waitingRoomRepository.findOpenRooms();
  // Nobody needs to lead while there is nothing to do
  if (eventIds.length === 0) return;

  const token = await lease.acquire();
  if (token === null) return;

  for (const eventId of eventIds) {
    if (await waitingRoomService.letPeopleIn(eventId, token)) continue;
    logger.warn({ token }, "Another server took over the waiting rooms in the meantime");
    return;
  }
}

/** Returns a function that stops the job and lets another server take over. */
export function startWaitingRooms(): () => Promise<void> {
  const lease = new Lease(LEADER_JOB, LEADER_SECONDS);
  const stop = repeat("waiting rooms", CHECK_INTERVAL_MS, () => runWaitingRooms(lease));

  return async () => {
    await stop();
    await lease.release().catch((err: unknown) => {
      logger.warn({ err }, "Could not hand over the waiting rooms. Others take over soon.");
    });
  };
}
