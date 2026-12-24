import { codeEmailBody } from "./code.template.js";

export function verificationEmail(name: string, otp: string) {
  return {
    subject: "Your FairSeat sign-up code",
    ...codeEmailBody({
      name,
      otp,
      intro: "Enter this code to finish creating your FairSeat account:",
      ignoreNote: "If you did not sign up for FairSeat, you can ignore this email.",
    }),
  };
}
