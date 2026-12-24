import { useEffect } from "react";

const SITE_TITLE = "FairSeat: fair tickets for high demand events";

/** Sets the text of the browser tab. Without a title, it shows the name of the site. */
export function usePageTitle(title?: string): void {
  useEffect(() => {
    document.title = title ? `${title} · FairSeat` : SITE_TITLE;
  }, [title]);
}
