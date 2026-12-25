import { noticeEmailBody } from "./notice.template.js";

/** Tells the owner of the account, in case it was someone else who did it. */
export function passwordChangedEmail(name: string, resetUrl: string) {
  return {
    subject: "Your FairSeat password was changed",
    ...noticeEmailBody({
      name,
      intro: "The password of your FairSeat account was just changed.",
      highlight: "Was this you? Then there is nothing to do.",
      details:
        "If it was not you, choose a new password right away. That signs out every device. Also change the password of your email account, because someone may be reading your emails.",
      link: { url: resetUrl, label: "Choose a new password" },
    }),
  };
}
