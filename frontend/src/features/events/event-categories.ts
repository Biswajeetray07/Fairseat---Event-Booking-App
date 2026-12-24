import {
  ConfettiIcon,
  MaskHappyIcon,
  MicrophoneStageIcon,
  SoccerBallIcon,
  type Icon,
} from "@phosphor-icons/react";
import type { EventCategory } from "./events.types";

export const EVENT_CATEGORIES: Record<EventCategory, { label: string; icon: Icon }> = {
  CONCERT: { label: "Concert", icon: MicrophoneStageIcon },
  COMEDY: { label: "Comedy", icon: MaskHappyIcon },
  SPORTS: { label: "Sports", icon: SoccerBallIcon },
  FEST: { label: "Festival", icon: ConfettiIcon },
};
