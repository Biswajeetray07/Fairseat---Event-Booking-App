import { codeEmailBody } from "./code.template.js";

/**
 * Does not contain the name from the form. Anyone can type in any email address, and could use the
 * name to send a message of their own to a stranger.
 */
export function verificationEmail(otp: string) {
  return {
    subject: "Your FairSeat sign-up code",
    ...codeEmailBody({
      name: "there",
      otp,
      intro: "Enter this code to finish creating your FairSeat account:",
      ignoreNote: "If you did not sign up for FairSeat, you can ignore this email.",
    }),
  };
}
